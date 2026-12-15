import { setTimeout as sleep } from "node:timers/promises";
import { config } from "../config.ts";
import { db } from "../db/database.ts";
import { emitToAll } from "../sse.ts";
import { evolutionConfigured, getState, type WhatsAppState } from "../whatsapp/evolution.ts";
import { importHistory } from "./store.ts";

/**
 * Ponerse al día con lo que pasó mientras el servidor estaba apagado o
 * WhatsApp desconectado: el webhook sólo entrega lo que llega en vivo, así que
 * se trae lo que Evolution guardó de los grupos que se cuantifican. Lo que ya
 * estaba se salta, así que repetirlo no duplica nada.
 */

let running: Promise<void> | null = null;
let lastDone = 0;
/** WhatsApp puede avisar "conectado" varias veces seguidas: con una vuelta cada tanto basta. */
const MIN_GAP_MS = 5 * 60_000;
/** Esperas antes de cada vuelta: a los 20 s, a los ~2 min y a los ~6 min de conectarse. */
const PASSES_MS = config.demo ? [] : [20_000, 90_000, 240_000];

/**
 * En Cloudflare no hay un proceso que espere minutos con un temporizador: el
 * Durable Object programa sus vueltas con alarmas y se registra aquí.
 */
let scheduler: ((reason: string) => void) | null = null;
export function useCatchUpScheduler(fn: (reason: string) => void) {
    scheduler = fn;
}

/** Una vuelta: trae lo que falte de cada grupo que se cuantifica. Devuelve cuántos mensajes llegaron por grupo. */
export async function catchUpPass(): Promise<Map<string, number>> {
    const chats = db.all<{ id: number; name: string }>("SELECT id, name FROM chats WHERE quantify = 1 AND jid IS NOT NULL");
    const added = new Map<string, number>();
    for (const chat of chats) {
        const result = await importHistory(chat.id, 100, true);
        if (result.added) emitToAll("solicitudes");
        added.set(chat.name, result.added);
    }
    return added;
}

export function catchUpHistory(reason: string): Promise<void> {
    if (config.demo || !evolutionConfigured()) return Promise.resolve();
    if (scheduler) {
        scheduler(reason);
        return Promise.resolve();
    }
    if (!running && Date.now() - lastDone < MIN_GAP_MS) return Promise.resolve();
    // Si ya hay una en curso (arranque y reconexión al mismo tiempo), basta con esa.
    running ??= (async () => {
        try {
            // Al arrancar, Evolution puede seguir levantándose: se le da hasta un minuto.
            let state: WhatsAppState = "unknown";
            for (let attempt = 0; attempt < 6; attempt++) {
                state = await getState().catch((): WhatsAppState => "unknown");
                if (state === "open") break;
                await sleep(10_000);
            }
            if (state !== "open") {
                console.warn(`[historial] WhatsApp no está conectado (${state}); no se pudo traer lo pendiente (${reason}).`);
                return;
            }
            // Al reconectarse, WhatsApp entrega lo pendiente poco a poco y Evolution
            // tarda en guardarlo: una sola vuelta inmediata no encuentra nada.
            // Se revisa varias veces mientras termina de llegar.
            const total = new Map<string, number>();
            for (const wait of PASSES_MS) {
                await sleep(wait);
                for (const [name, added] of await catchUpPass()) total.set(name, (total.get(name) ?? 0) + added);
            }
            for (const [name, added] of total) console.log(`[historial] ${name}: ${added} mensajes pendientes traídos (${reason}).`);
            lastDone = Date.now();
        } catch (error) {
            console.warn(`[historial] no se pudo traer lo pendiente (${reason}):`, (error as Error).message);
        } finally {
            running = null;
        }
    })();
    return running;
}

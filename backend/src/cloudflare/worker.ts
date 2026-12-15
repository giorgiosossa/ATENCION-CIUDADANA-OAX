/**
 * Entrada para Cloudflare Workers (plan gratuito).
 *
 * - El frontend compilado lo sirve Cloudflare como archivos estáticos.
 * - Todo /api/* pasa a un único Durable Object ("app"), que guarda la base en
 *   su SQLite y corre la misma app de Express que en un servidor normal.
 * - Las vueltas para ponerse al día con el grupo se programan con alarmas:
 *   aquí no hay un proceso que espere minutos con un temporizador.
 */
import { handleAsNodeRequest } from "cloudflare:node";
import { DurableObject } from "cloudflare:workers";
import { createServer } from "node:http";
import { createApp } from "../app.ts";
import { hashPassword } from "../auth.ts";
import { config } from "../config.ts";
import { db, openDb } from "../db/database.ts";
import { catchUpPass, useCatchUpScheduler } from "../solicitudes/catchUp.ts";
import { nowIso } from "../time.ts";
import { evolutionConfigured, getState } from "../whatsapp/evolution.ts";
import { durableEngine } from "./engine.ts";

interface Env {
    APP: DurableObjectNamespace<App>;
    ADMIN_USERNAME?: string;
    ADMIN_PASSWORD?: string;
}

/** Número interno con el que Cloudflare enruta al servidor de Express; no es un puerto de red. */
const PORT = 8080;
/** Revisión de rutina del grupo, por si algún aviso del webhook se perdió. */
const ROUTINE_MS = 30 * 60_000;
/** Después de reconectarse WhatsApp: a los 20 s, ~2 min y ~6 min. */
const AFTER_CONNECT_MS = [20_000, 90_000, 240_000];

/**
 * El servidor de Express vive en el proceso, no en el objeto: Cloudflare puede
 * volver a construir el Durable Object en el mismo proceso, y abrirlo dos veces
 * en el mismo número fallaría con EADDRINUSE.
 */
let serverStarted = false;
function ensureServer() {
    if (serverStarted) return;
    createServer(createApp()).listen(PORT);
    serverStarted = true;
}

export class App extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        openDb(durableEngine(ctx.storage));
        ensureAdmin(env);
        ensureServer();
        useCatchUpScheduler((reason) => void this.scheduleCatchUp(reason));
        ctx.blockConcurrencyWhile(async () => {
            if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 60_000);
        });
    }

    override async fetch(request: Request): Promise<Response> {
        // Sin WEBHOOK_BASE_URL, Evolution debe avisar a la misma dirección por la que se abre la app.
        const origin = request.headers.get("x-app-origin");
        if (origin && !process.env.WEBHOOK_BASE_URL) config.webhookBaseUrl = origin;
        return handleAsNodeRequest(PORT, request);
    }

    private async scheduleCatchUp(reason: string) {
        console.log(`[historial] se revisará el grupo (${reason}).`);
        await this.ctx.storage.put("pendientes", AFTER_CONNECT_MS.slice(1));
        await this.ctx.storage.setAlarm(Date.now() + AFTER_CONNECT_MS[0]!);
    }

    override async alarm() {
        const pending = (await this.ctx.storage.get<number[]>("pendientes")) ?? [];
        const next = pending.shift();
        await this.ctx.storage.put("pendientes", pending);
        await this.ctx.storage.setAlarm(Date.now() + (next ?? ROUTINE_MS));
        if (config.demo || !evolutionConfigured()) return;
        if ((await getState()) !== "open") return;
        try {
            for (const [name, added] of await catchUpPass()) if (added) console.log(`[historial] ${name}: ${added} mensajes pendientes traídos.`);
        } catch (error) {
            console.warn("[historial] no se pudo revisar el grupo:", (error as Error).message);
        }
    }
}

/** El primer súper administrador sale de los secretos ADMIN_USERNAME y ADMIN_PASSWORD. */
function ensureAdmin(env: Env) {
    const admins = db.get<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE is_super_admin = 1 AND active = 1")!.total;
    if (admins > 0) return;
    const username = env.ADMIN_USERNAME?.trim() || "admin";
    const password = env.ADMIN_PASSWORD ?? "";
    if (password.length < 6) {
        console.warn("⚠ No hay administrador: define el secreto ADMIN_PASSWORD (6 caracteres o más) y vuelve a desplegar.");
        return;
    }
    db.tx(() => {
        const id = db.run(
            "INSERT INTO users (name, username, password_hash, role, title, is_super_admin, created_at) VALUES (?, ?, ?, 'admin', 'Administrador', 1, ?)",
            "Administrador", username, hashPassword(password), nowIso(),
        ).id;
        db.run("INSERT OR IGNORE INTO user_areas (user_id, area_id) SELECT ?, id FROM areas WHERE active = 1", id);
    });
    console.log(`Súper administrador "${username}" creado.`);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const headers = new Headers(request.headers);
        headers.set("x-app-origin", new URL(request.url).origin);
        const stub = env.APP.get(env.APP.idFromName("app"));
        return stub.fetch(new Request(request, { headers }));
    },
} satisfies ExportedHandler<Env>;

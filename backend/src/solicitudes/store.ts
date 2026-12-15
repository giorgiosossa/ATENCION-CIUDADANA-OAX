import { db } from "../db/database.ts";
import { plain } from "../text.ts";
import { fetchGroupMessages } from "../whatsapp/evolution.ts";
import { parseEvolutionEvent, type IncomingMessage } from "../whatsapp/parse.ts";
import { config } from "../config.ts";
import { localToIso, nowIso } from "../time.ts";
import { faltantesAnterior, parseSolicitudAnterior } from "./anterior.ts";
import { missingFields, parseSolicitud } from "./parse.ts";

/**
 * Guarda los mensajes de los grupos que se cuantifican y lee de ellos las
 * solicitudes. Es independiente de la bandeja de incidencias: un grupo puede
 * cuantificarse sin estar monitoreado ni tener área.
 */

/** Forma de agrupar: "Oaxaca de Juárez." y "oaxaca de juarez" son el mismo municipio. */
export const groupKey = (text: string | null) =>
    text ? plain(text).replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim() || null : null;

/**
 * Si el mensaje responde (citándolo) a una solicitud o a una actualización de
 * ella, el mensaje de la solicitud original; si no, nulo.
 */
function solicitudRespondida(quotedWaId: string | null): number | null {
    if (!quotedWaId) return null;
    const quoted = db.get<{ id: number; update_of: number | null }>("SELECT id, update_of FROM group_messages WHERE wa_id = ?", quotedWaId);
    if (!quoted) return null;
    if (quoted.update_of) return quoted.update_of;
    return db.get("SELECT 1 FROM solicitudes WHERE message_id = ?", quoted.id) ? quoted.id : null;
}

export type RefreshResult = "registrada" | "actualización" | "sin estructura";

/**
 * Lee (o vuelve a leer) un mensaje guardado: una respuesta a una solicitud es
 * una actualización de ella, nunca una solicitud nueva; si no, se registra como
 * solicitud cuando tiene la forma.
 */
export function refreshSolicitud(messageId: number): RefreshResult {
    const message = db.get<{ id: number; chat_id: number; text: string; sent_at: string; sender_name: string; quoted_wa_id: string | null }>(
        "SELECT id, chat_id, text, sent_at, sender_name, quoted_wa_id FROM group_messages WHERE id = ?",
        messageId,
    );
    if (!message) return "sin estructura";
    const root = solicitudRespondida(message.quoted_wa_id);
    // Sólo se escribe lo que cambia: en Cloudflare cada fila escrita cuenta contra un límite diario.
    db.run("UPDATE group_messages SET update_of = ? WHERE id = ? AND update_of IS NOT ?", root, message.id, root);
    if (root) {
        db.run("DELETE FROM solicitudes WHERE message_id = ?", messageId);
        return "actualización";
    }
    // Lo de antes de exigir la estructura se sigue contando con las reglas de entonces.
    const estricta = message.sent_at >= localToIso(config.solicitudesEstrictasDesde);
    const parsed = estricta ? parseSolicitud(message.text) : parseSolicitudAnterior(message.text);
    if (!parsed) {
        db.run("DELETE FROM solicitudes WHERE message_id = ?", messageId);
        return "sin estructura";
    }
    db.run(
        `INSERT INTO solicitudes (message_id, chat_id, sent_at, sender_name, atencion, semaforo, nombre, nombre_key, cargo, cargo_key,
                                  municipio, municipio_key, telefonos, telefono_texto, tema, tema_key, entregado_por, estatus, respuesta, faltantes, estatus_texto)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (message_id) DO UPDATE SET
            chat_id = excluded.chat_id, sent_at = excluded.sent_at, sender_name = excluded.sender_name, atencion = excluded.atencion,
            semaforo = excluded.semaforo, nombre = excluded.nombre, nombre_key = excluded.nombre_key, cargo = excluded.cargo,
            cargo_key = excluded.cargo_key, municipio = excluded.municipio, municipio_key = excluded.municipio_key,
            telefonos = excluded.telefonos, telefono_texto = excluded.telefono_texto, tema = excluded.tema, tema_key = excluded.tema_key,
            entregado_por = excluded.entregado_por, estatus = excluded.estatus, respuesta = excluded.respuesta, faltantes = excluded.faltantes,
            estatus_texto = excluded.estatus_texto
         WHERE solicitudes.estatus_texto IS NOT excluded.estatus_texto OR solicitudes.chat_id IS NOT excluded.chat_id OR solicitudes.sent_at IS NOT excluded.sent_at OR solicitudes.sender_name IS NOT excluded.sender_name OR solicitudes.atencion IS NOT excluded.atencion OR solicitudes.semaforo IS NOT excluded.semaforo OR solicitudes.nombre IS NOT excluded.nombre OR solicitudes.nombre_key IS NOT excluded.nombre_key OR solicitudes.cargo IS NOT excluded.cargo OR solicitudes.cargo_key IS NOT excluded.cargo_key OR solicitudes.municipio IS NOT excluded.municipio OR solicitudes.municipio_key IS NOT excluded.municipio_key OR solicitudes.telefonos IS NOT excluded.telefonos OR solicitudes.telefono_texto IS NOT excluded.telefono_texto OR solicitudes.tema IS NOT excluded.tema OR solicitudes.tema_key IS NOT excluded.tema_key OR solicitudes.entregado_por IS NOT excluded.entregado_por OR solicitudes.estatus IS NOT excluded.estatus OR solicitudes.respuesta IS NOT excluded.respuesta OR solicitudes.faltantes IS NOT excluded.faltantes`,
        message.id,
        message.chat_id,
        message.sent_at,
        message.sender_name,
        parsed.atencion,
        parsed.semaforo,
        parsed.nombre,
        groupKey(parsed.nombre),
        parsed.cargo,
        groupKey(parsed.cargo),
        parsed.municipio,
        groupKey(parsed.municipio),
        parsed.telefonos.length ? `,${parsed.telefonos.join(",")},` : "",
        parsed.telefonoTexto,
        parsed.tema,
        parsed.tema ? plain(parsed.tema) : null,
        parsed.entregadoPor,
        parsed.estatus,
        parsed.respuesta,
        (estricta ? missingFields(parsed) : faltantesAnterior(parsed)).join(","),
        // El lector anterior no separa el texto del estatus.
        "estatusTexto" in parsed ? (parsed.estatusTexto as string | null) : null,
    );
    return "registrada";
}

export type RecordResult = RefreshResult | "sin texto" | "repetido" | "no se cuantifica";

/** Un mensaje que llega por el webhook o del historial. */
export function recordGroupMessage(
    message: Pick<IncomingMessage, "waId" | "chatJid" | "senderJid" | "senderName" | "senderPhone" | "text" | "sentAt"> & { quotedWaId?: string | null },
): RecordResult {
    // Fotos sin pie, audios y stickers no se guardan: no hay nada que leer.
    if (!message.text) return "sin texto";
    const chat = db.get<{ id: number; quantify: number }>("SELECT id, quantify FROM chats WHERE jid = ?", message.chatJid);
    if (!chat || !chat.quantify) return "no se cuantifica";
    return db.tx(() => {
        const known = db.get<{ id: number; quoted_wa_id: string | null }>("SELECT id, quoted_wa_id FROM group_messages WHERE wa_id = ?", message.waId);
        if (known) {
            // Guardado antes de que se registraran las respuestas: se completa con lo que trae ahora.
            if (message.quotedWaId && !known.quoted_wa_id) {
                db.run("UPDATE group_messages SET quoted_wa_id = ? WHERE id = ?", message.quotedWaId, known.id);
                return refreshSolicitud(known.id);
            }
            return "repetido";
        }
        const id = db.run(
            `INSERT INTO group_messages (wa_id, chat_id, sender_jid, sender_name, sender_phone, text, sent_at, created_at, quoted_wa_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            message.waId,
            chat.id,
            message.senderJid,
            message.senderName,
            message.senderPhone,
            message.text,
            message.sentAt,
            nowIso(),
            message.quotedWaId ?? null,
        ).id;
        return refreshSolicitud(id);
    });
}

/** Quien corrige su mensaje en WhatsApp corrige también la solicitud (o la quita, si ya no tiene la forma). */
export function applyGroupEdit(waId: string, text: string): boolean {
    const message = db.get<{ id: number }>("SELECT id FROM group_messages WHERE wa_id = ?", waId);
    if (!message) return false;
    // Al releer el historial vuelven a llegar ediciones ya aplicadas: ésas no cambian nada.
    if (db.get("SELECT 1 FROM group_messages WHERE id = ? AND text = ?", message.id, text)) return false;
    db.tx(() => {
        db.run("UPDATE group_messages SET text = ?, edited_at = ? WHERE id = ?", text, nowIso(), message.id);
        refreshSolicitud(message.id);
    });
    return true;
}

/** Vuelve a leer todos los mensajes de un grupo, por ejemplo después de mejorar el lector. */
export function reparseChat(chatId: number): { messages: number; solicitudes: number } {
    // En orden: una respuesta se lee después del mensaje al que responde.
    const ids = db.all<{ id: number }>("SELECT id FROM group_messages WHERE chat_id = ? ORDER BY sent_at, id", chatId);
    let solicitudes = 0;
    db.tx(() => {
        for (const { id } of ids) if (refreshSolicitud(id) === "registrada") solicitudes++;
    });
    return { messages: ids.length, solicitudes };
}

/**
 * Trae lo que Evolution ya tiene guardado del grupo: el historial que WhatsApp
 * mandó al enlazar el teléfono y lo que llegó desde entonces. Se puede repetir:
 * lo que ya estaba se salta.
 */
/**
 * Trae del historial de Evolution lo que falte. `incremental`: Evolution entrega
 * primero lo más reciente, así que basta con llegar a una página donde ya se
 * tenía todo (en Cloudflare cada página es una petición y hay un tope por vez).
 */
export async function importHistory(chatId: number, maxPages = 100, incremental = false): Promise<{ read: number; added: number; solicitudes: number }> {
    const chat = db.get<{ jid: string | null }>("SELECT jid FROM chats WHERE id = ?", chatId);
    if (!chat?.jid) throw new Error("El grupo no está enlazado con WhatsApp");
    let read = 0;
    let added = 0;
    let solicitudes = 0;
    // Las correcciones se aplican al final: Evolution no garantiza que lleguen después del original.
    const edits: { waId: string; text: string }[] = [];
    for (let page = 1; page <= maxPages; page++) {
        const { records, pages } = await fetchGroupMessages(chat.jid, page);
        let fresh = 0;
        for (const record of records) {
            read++;
            const event = parseEvolutionEvent({ event: "messages.upsert", data: record });
            if (event.type === "edit") edits.push(event);
            if (event.type !== "message") continue;
            const result = recordGroupMessage(event.message);
            if (result === "registrada" || result === "actualización" || result === "sin estructura") fresh++;
            if (result === "registrada" || result === "actualización" || result === "sin estructura") added++;
            if (result === "registrada") solicitudes++;
        }
        if (page >= pages || records.length === 0 || (incremental && fresh === 0)) break;
    }
    let edited = 0;
    for (const edit of edits) if (applyGroupEdit(edit.waId, edit.text)) edited++;
    // El historial no llega en orden: una respuesta pudo guardarse antes que su original.
    if (added || edited) solicitudes = reparseChat(chatId).solicitudes;
    return { read, added, solicitudes };
}

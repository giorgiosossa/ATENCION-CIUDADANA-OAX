import { Router, type Request } from "express";
import { z } from "zod";
import { requireSuperAdmin } from "../auth.ts";
import { config } from "../config.ts";
import { db } from "../db/database.ts";
import { HttpError, notFound } from "../errors.ts";
import { simulateSolicitud } from "../demo/solicitudes.ts";
import { importHistory, reparseChat } from "../solicitudes/store.ts";
import { filterOptions, listSolicitudes, solicitudStats, type Filters } from "../solicitudes/stats.ts";
import { emitToAll } from "../sse.ts";
import { isDate, TIME_ZONE } from "../time.ts";
import { idParam, queryNumber, queryString } from "./helpers.ts";

/**
 * Atención ciudadana: las solicitudes que se escriben en el grupo de WhatsApp
 * que se cuantifica. Es de toda la app (no depende del área elegida).
 */
export const solicitudesRouter = Router();

/** Lo que la pantalla necesita saber de la app (sin pasar por áreas ni catálogos de incidencias). */
solicitudesRouter.get("/info", (_req, res) => {
    res.json({ demo: config.demo });
});

function readFilters(req: Request): Filters {
    const q = req.query;
    return {
        chatId: queryNumber(q.chatId),
        from: isDate(q.from) ? q.from : undefined,
        to: isDate(q.to) ? q.to : undefined,
        atencion: queryString(q.atencion),
        semaforo: queryString(q.semaforo),
        estatus: queryString(q.estatus),
        municipio: queryString(q.municipio),
        cargo: queryString(q.cargo),
        tema: queryString(q.tema),
        persona: queryString(q.persona),
        telefono: queryString(q.telefono),
        entregado: queryString(q.entregado),
        capturista: queryString(q.capturista),
        incompletas: q.incompletas === "1",
        q: queryString(q.q),
    };
}

solicitudesRouter.get("/stats", (req, res) => {
    res.json(solicitudStats(readFilters(req)));
});

solicitudesRouter.get("/options", (req, res) => {
    res.json(filterOptions(queryNumber(req.query.chatId)));
});

solicitudesRouter.get("/", (req, res) => {
    const rows = listSolicitudes(readFilters(req));
    const limit = Math.min(queryNumber(req.query.limit) ?? 50, 500);
    const offset = Math.max(queryNumber(req.query.offset) ?? 0, 0);
    res.json({ total: rows.length, items: rows.slice(offset, offset + limit) });
});

/** Descarga en CSV de lo filtrado, para abrirlo en Excel. */
solicitudesRouter.get("/export.csv", (req, res) => {
    const rows = listSolicitudes(readFilters(req));
    const NR = "(no se registró)";
    const cell = (value: string | null | undefined) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const header = ["Fecha", "Atención", "Semáforo", "Nombre", "Cargo", "Municipio", "Teléfono", "Tema", "Entregado por", "Estatus", "Atención brindada", "Actualizaciones", "Registró", "Grupo", "Tema (clasificación)"];
    const lines = rows.map((row) =>
        [
            new Date(row.sentAt).toLocaleString("es-MX", { timeZone: TIME_ZONE }),
            row.atencion,
            row.semaforo ?? NR,
            row.nombre ?? NR,
            row.cargo ?? NR,
            row.municipio ?? NR,
            row.telefonos.length ? row.telefonos.join(" / ") : NR,
            row.tema ?? NR,
            row.entregadoPor ?? "",
            row.estatus ?? NR,
            row.respuesta ?? "",
            row.actualizaciones.map((update) => `${new Date(update.sentAt).toLocaleString("es-MX", { timeZone: TIME_ZONE })} (${update.senderName}): ${update.text}`).join("\n"),
            row.senderName,
            row.chatName,
            row.temaTipo,
        ]
            .map(cell)
            .join(","),
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="solicitudes.csv"');
    // BOM: sin él, Excel abre los acentos rotos.
    res.send(`﻿${[header.map(cell).join(","), ...lines].join("\r\n")}`);
});

// --- Qué grupo se cuantifica ---

solicitudesRouter.get("/groups", (_req, res) => {
    res.json(
        db
            .all<{ id: number; name: string; quantify: number; messages: number; solicitudes: number; lastAt: string | null }>(
                `SELECT c.id, c.name, c.quantify,
                        (SELECT COUNT(*) FROM group_messages m WHERE m.chat_id = c.id) AS messages,
                        (SELECT COUNT(*) FROM solicitudes s WHERE s.chat_id = c.id) AS solicitudes,
                        (SELECT MAX(sent_at) FROM group_messages m WHERE m.chat_id = c.id) AS lastAt
                 FROM chats c WHERE c.jid IS NOT NULL ORDER BY c.quantify DESC, c.name`,
            )
            .map((row) => ({ ...row, quantify: Boolean(row.quantify) })),
    );
});

solicitudesRouter.patch("/groups/:id", requireSuperAdmin, (req, res) => {
    const id = idParam(req);
    const { quantify, only } = z.object({ quantify: z.boolean(), only: z.boolean().default(false) }).parse(req.body);
    if (!db.get("SELECT 1 FROM chats WHERE id = ? AND jid IS NOT NULL", id)) throw notFound("Grupo");
    db.tx(() => {
        // "Sólo este grupo": por ahora se cuantifica uno a la vez.
        if (quantify && only) db.run("UPDATE chats SET quantify = 0 WHERE id != ?", id);
        db.run("UPDATE chats SET quantify = ? WHERE id = ?", quantify, id);
    });
    emitToAll("solicitudes");
    res.json({ ok: true });
});

solicitudesRouter.post("/groups/:id/import", requireSuperAdmin, async (req, res) => {
    const id = idParam(req);
    if (config.demo) throw new HttpError(409, "En modo demostración WhatsApp está simulado: no hay historial que importar.");
    const chat = db.get<{ quantify: number }>("SELECT quantify FROM chats WHERE id = ?", id);
    if (!chat) throw notFound("Grupo");
    if (!chat.quantify) throw new HttpError(400, "Activa primero la cuantificación de este grupo");
    try {
        // "Actualizar" sólo busca lo reciente; "Importar historial" recorre todo.
        const result = await importHistory(id, 100, req.query.reciente === "1");
        emitToAll("solicitudes");
        res.json(result);
    } catch (error) {
        throw new HttpError(502, `No se pudo traer el historial de Evolution API: ${(error as Error).message}`);
    }
});

/** Vuelve a leer los mensajes guardados con el lector actual. */
solicitudesRouter.post("/groups/:id/reparse", requireSuperAdmin, (req, res) => {
    const id = idParam(req);
    if (!db.get("SELECT 1 FROM chats WHERE id = ?", id)) throw notFound("Grupo");
    const result = reparseChat(id);
    emitToAll("solicitudes");
    res.json(result);
});

/** Demostración: hace llegar al grupo un mensaje de ejemplo, con estructura o sin ella. */
solicitudesRouter.post("/demo/simulate", requireSuperAdmin, async (_req, res) => {
    if (!config.demo) throw new HttpError(404, "Ruta no encontrada");
    const result = await simulateSolicitud();
    res.json(result);
});

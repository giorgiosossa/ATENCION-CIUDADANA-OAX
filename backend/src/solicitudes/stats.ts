import { db } from "../db/database.ts";
import { plain, tokens } from "../text.ts";
import { addDays, addMonths, localDate, localParts, localToIso } from "../time.ts";

/**
 * Indicadores de atención ciudadana. Un grupo genera a lo sumo unos miles de
 * solicitudes al año: se leen las del periodo y se cuentan aquí, lo que permite
 * combinar cualquier filtro sin escribir una consulta para cada uno.
 */

export const NONE = "__none__";
export const NOT_RECORDED = "(no se registró)";

export interface Actualizacion {
    sentAt: string;
    senderName: string;
    text: string;
}

export interface SolicitudRow {
    id: number;
    chatId: number;
    chatName: string;
    sentAt: string;
    senderName: string;
    atencion: string;
    semaforo: string | null;
    nombre: string | null;
    cargo: string | null;
    municipio: string | null;
    telefonos: string[];
    telefonoTexto: string | null;
    tema: string | null;
    entregadoPor: string | null;
    estatus: string | null;
    /** El estatus como lo escribieron; en el historial anterior no existe. */
    estatusTexto: string | null;
    respuesta: string | null;
    faltantes: string[];
    text: string;
    /** Respuestas en el grupo a esta solicitud, de la más antigua a la más reciente. */
    actualizaciones: Actualizacion[];
    // Derivados para agrupar.
    persona: string;
    cargoTipo: string | null;
    temaTipo: string;
    municipioKey: string | null;
}

export interface Filters {
    chatId?: number;
    from?: string;
    to?: string;
    atencion?: string;
    semaforo?: string;
    estatus?: string;
    municipio?: string;
    cargo?: string;
    tema?: string;
    persona?: string;
    telefono?: string;
    entregado?: string;
    capturista?: string;
    incompletas?: boolean;
    q?: string;
}

// ---------- Clasificaciones ----------

/** "Director de la Escuela Telesecundaria con clave 20DTV0000A" → "Director". */
export function cargoTipo(cargo: string | null): string | null {
    if (!cargo) return null;
    const key = plain(cargo);
    if (/^ciudadan/.test(key)) return "Ciudadano(a)";
    if (/president[ea] municipal/.test(key)) return "Presidente(a) municipal";
    if (/agente municipal/.test(key)) return "Agente municipal";
    if (/regidor/.test(key)) return "Regidor(a)";
    if (/sindic/.test(key)) return "Síndico(a)";
    if (/maestr|docente|profesor/.test(key)) return "Maestro(a)";
    if (/director/.test(key)) return "Director(a)";
    if (/comisariad|comisario/.test(key)) return "Comisariado";
    if (/enlace/.test(key)) return "Enlace";
    if (/diputad/.test(key)) return "Diputado(a)";
    const head = cargo.split(/\s+(?:de|del|de la|con|en)\s+/i)[0]!.trim();
    return head ? head.charAt(0).toUpperCase() + head.slice(1).toLowerCase() : null;
}

/** Temas por palabras clave, en orden: el primero que coincide. */
const TEMAS: [string, RegExp][] = [
    ["Registro civil y actas", /\bacta|registro civil|curp|nacimiento|defuncion/],
    ["Programas sociales", /tarjeta|tanda|mercadito|margarita|beca|programa|pension|bienestar/],
    ["Apoyo económico", /apoyo econom|economic|recurso|dinero|prestamo|pago/],
    ["Educación y escuelas", /escuela|plantel|bachiller|telesecundaria|educaci|mobiliario|computo|maestr|ieepo|aula/],
    ["Salud", /salud|medic|hospital|tratamiento|cirug|enferm|cardia|clinica|medicamento/],
    ["Agua y servicios", /\bagua|pozo|drenaje|luz electrica|alumbrado|basura/],
    ["Obras e infraestructura", /obra|techado|camino|carretera|pavimenta|cancha|puente|construcci/],
    ["Seguridad y justicia", /fiscal|denuncia|seguridad|fraude|robo|violencia|detenid/],
    ["Citas y reuniones", /\bcita|reunion|audiencia|gobernador|secretario|agend/],
    ["Información y trámites", /informaci|tramite|requisit|donde puede|orientaci/],
];

export function temaTipo(tema: string | null): string {
    if (!tema) return NOT_RECORDED;
    const key = plain(tema);
    return TEMAS.find(([, pattern]) => pattern.test(key))?.[0] ?? "Otros";
}

const keyOf = (text: string | null) => (text ? plain(text).replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim() : "");

// ---------- Lectura ----------

interface DbRow {
    id: number;
    message_id: number;
    chat_id: number;
    chat_name: string;
    sent_at: string;
    sender_name: string;
    atencion: string;
    semaforo: string | null;
    nombre: string | null;
    cargo: string | null;
    municipio: string | null;
    municipio_key: string | null;
    telefonos: string;
    telefono_texto: string | null;
    tema: string | null;
    entregado_por: string | null;
    estatus: string | null;
    estatus_texto: string | null;
    respuesta: string | null;
    faltantes: string;
    text: string;
}

/** Fin del día local `to`, como límite exclusivo. */
const rangeEnd = (to: string) => localToIso(addDays(to, 1));

function loadRows(chatId: number | undefined, from: string | undefined, to: string | undefined): SolicitudRow[] {
    const where = ["c.quantify = 1"];
    const params: (string | number)[] = [];
    if (chatId) {
        where.push("s.chat_id = ?");
        params.push(chatId);
    }
    if (from) {
        where.push("s.sent_at >= ?");
        params.push(localToIso(from));
    }
    if (to) {
        where.push("s.sent_at < ?");
        params.push(rangeEnd(to));
    }
    const rows = db.all<DbRow>(
        `SELECT s.id, s.message_id, s.chat_id, c.name AS chat_name, s.sent_at, s.sender_name, s.atencion, s.semaforo, s.nombre, s.cargo, s.municipio,
                s.municipio_key, s.telefonos, s.telefono_texto, s.tema, s.entregado_por, s.estatus, s.estatus_texto, s.respuesta, s.faltantes, m.text
         FROM solicitudes s JOIN chats c ON c.id = s.chat_id JOIN group_messages m ON m.id = s.message_id
         WHERE ${where.join(" AND ")} ORDER BY s.sent_at DESC`,
        ...params,
    );
    const updates = new Map<number, Actualizacion[]>();
    for (const update of db.all<{ update_of: number; sent_at: string; sender_name: string; text: string }>(
        `SELECT m.update_of, m.sent_at, m.sender_name, m.text FROM group_messages m JOIN chats c ON c.id = m.chat_id
         WHERE m.update_of IS NOT NULL AND c.quantify = 1 ORDER BY m.sent_at, m.id`,
    )) {
        if (!updates.has(update.update_of)) updates.set(update.update_of, []);
        updates.get(update.update_of)!.push({ sentAt: update.sent_at, senderName: update.sender_name, text: update.text });
    }
    return rows.map((row) => {
        const telefonos = row.telefonos.split(",").filter(Boolean);
        return {
            id: row.id,
            chatId: row.chat_id,
            chatName: row.chat_name,
            sentAt: row.sent_at,
            senderName: row.sender_name,
            atencion: row.atencion,
            semaforo: row.semaforo,
            nombre: row.nombre,
            cargo: row.cargo,
            municipio: row.municipio,
            telefonos,
            telefonoTexto: row.telefono_texto,
            tema: row.tema,
            entregadoPor: row.entregado_por,
            estatus: row.estatus,
            estatusTexto: row.estatus_texto,
            respuesta: row.respuesta,
            faltantes: row.faltantes.split(",").filter(Boolean),
            text: row.text,
            actualizaciones: updates.get(row.message_id) ?? [],
            // Una persona es su teléfono; si no lo dejó, su nombre.
            persona: telefonos[0] ?? (keyOf(row.nombre) || `#${row.id}`),
            cargoTipo: cargoTipo(row.cargo),
            temaTipo: temaTipo(row.tema),
            municipioKey: row.municipio_key,
        };
    });
}

/** Valor de un filtro: `__none__` pide los que no lo registraron. */
const matches = (value: string | null, wanted: string | undefined, normalize = (text: string) => text) =>
    wanted === undefined || (wanted === NONE ? value === null : value !== null && normalize(value) === normalize(wanted));

export function applyFilters(rows: SolicitudRow[], filters: Filters): SolicitudRow[] {
    const q = filters.q ? plain(filters.q) : null;
    const phone = filters.telefono?.replace(/\D/g, "");
    return rows.filter(
        (row) =>
            matches(row.atencion, filters.atencion) &&
            matches(row.semaforo, filters.semaforo) &&
            matches(row.estatus, filters.estatus) &&
            matches(row.municipioKey, filters.municipio === undefined || filters.municipio === NONE ? filters.municipio : keyOf(filters.municipio)) &&
            matches(row.cargoTipo, filters.cargo) &&
            (filters.tema === undefined || row.temaTipo === filters.tema) &&
            (filters.persona === undefined || row.persona === filters.persona) &&
            (!phone || row.telefonos.some((number) => number.includes(phone))) &&
            matches(row.entregadoPor, filters.entregado, keyOf) &&
            (filters.capturista === undefined || row.senderName === filters.capturista) &&
            (!filters.incompletas || row.faltantes.length > 0) &&
            (!q || [row.tema, row.nombre, row.municipio, row.cargo, row.respuesta, row.estatusTexto, row.entregadoPor, ...row.actualizaciones.map((update) => update.text)].some((field) => field && plain(field).includes(q))),
    );
}

export function listSolicitudes(filters: Filters): SolicitudRow[] {
    return applyFilters(loadRows(filters.chatId, filters.from, filters.to), filters);
}

// ---------- Conteos ----------

export interface Count {
    name: string;
    value: string;
    total: number;
}

/** Cuenta por un campo; lo no registrado va al final con su propio renglón. */
function countBy(rows: SolicitudRow[], pick: (row: SolicitudRow) => { key: string; name: string } | null, limit = 50): Count[] {
    const map = new Map<string, Count>();
    let missing = 0;
    for (const row of rows) {
        const item = pick(row);
        if (!item) {
            missing++;
            continue;
        }
        const entry = map.get(item.key) ?? { name: item.name, value: item.key, total: 0 };
        entry.total++;
        map.set(item.key, entry);
    }
    const list = [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "es")).slice(0, limit);
    if (missing) list.push({ name: NOT_RECORDED, value: NONE, total: missing });
    return list;
}

const simple = (value: string | null) => (value ? { key: value, name: value } : null);

const TEMA_STOPWORDS = new Set(
    "solicita solicitan solicito solicitud solicitudes seguimiento menciona comenta tiene puede pueda ella sus para ser hacer quien donde dónde informacion información apoyo ciudadano ciudadana persona asunto parte esta".split(" ").map(plain),
);

/** Las palabras que más se repiten en los temas: dice de qué se habla sin leer cada mensaje. */
function topWords(rows: SolicitudRow[], limit = 24): { word: string; total: number }[] {
    const counts = new Map<string, number>();
    // Se cuenta sin acentos ("educacion" = "educación") pero se muestra como se escribió.
    const spelled = new Map<string, string>();
    for (const row of rows) {
        if (!row.tema) continue;
        for (const original of row.tema.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (original && !spelled.has(plain(original))) spelled.set(plain(original), original);
        for (const word of tokens(row.tema)) if (word.length >= 4 && !TEMA_STOPWORDS.has(word) && !/^\d+$/.test(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    return [...counts.entries()]
        .filter(([, total]) => total >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([word, total]) => ({ word: spelled.get(word) ?? word, total }));
}

export interface PersonCount {
    persona: string;
    nombre: string;
    telefonos: string[];
    municipio: string | null;
    total: number;
    seguimientos: number;
    ultima: string;
}

function people(rows: SolicitudRow[]): PersonCount[] {
    const map = new Map<string, PersonCount>();
    // rows vienen de la más reciente a la más antigua: el primer nombre visto es el más actual.
    for (const row of rows) {
        const entry = map.get(row.persona) ?? {
            persona: row.persona,
            nombre: row.nombre ?? NOT_RECORDED,
            telefonos: [],
            municipio: row.municipio,
            total: 0,
            seguimientos: 0,
            ultima: row.sentAt,
        };
        entry.total++;
        if (row.estatus === "Seguimiento") entry.seguimientos++;
        for (const phone of row.telefonos) if (!entry.telefonos.includes(phone)) entry.telefonos.push(phone);
        map.set(row.persona, entry);
    }
    return [...map.values()].sort((a, b) => b.total - a.total || b.ultima.localeCompare(a.ultima));
}

function monthly(rows: SolicitudRow[], months: string[]) {
    const byMonth = new Map(months.map((month) => [month, { month, total: 0, nuevas: 0, seguimientos: 0, urgentes: 0 }]));
    for (const row of rows) {
        const entry = byMonth.get(localDate(new Date(row.sentAt)).slice(0, 7));
        if (!entry) continue;
        entry.total++;
        if (row.estatus === "Nueva solicitud") entry.nuevas++;
        if (row.estatus === "Seguimiento") entry.seguimientos++;
        if (row.semaforo === "Urgente") entry.urgentes++;
    }
    return [...byMonth.values()];
}

/** Meses de `from` a `to`; sin rango, los doce últimos. Nunca más de 36. */
function monthKeys(from: string | undefined, to: string | undefined, rows: SolicitudRow[]): string[] {
    const last = (to ?? localDate()).slice(0, 7);
    const oldest = rows.at(-1) ? localDate(new Date(rows.at(-1)!.sentAt)).slice(0, 7) : last;
    let first = from ? from.slice(0, 7) : oldest;
    const floor = addMonths(last, -36);
    if (first < floor) first = floor;
    const keys: string[] = [];
    for (let index = 0; ; index++) {
        const key = addMonths(first, index);
        if (key > last) break;
        keys.push(key);
    }
    // Con pocos meses de datos, la gráfica muestra al menos seis para dar contexto.
    while (keys.length < 6) {
        keys.unshift(addMonths(keys[0]!, -1));
    }
    return keys;
}

const weekdays = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export function solicitudStats(filters: Filters) {
    const all = loadRows(filters.chatId, filters.from, filters.to);
    const rows = applyFilters(all, filters);
    const persons = people(rows);
    const messages = db.get<{ total: number }>(
        `SELECT COUNT(*) AS total FROM group_messages m JOIN chats c ON c.id = m.chat_id
         WHERE c.quantify = 1 ${filters.chatId ? "AND m.chat_id = ?" : ""} ${filters.from ? "AND m.sent_at >= ?" : ""} ${filters.to ? "AND m.sent_at < ?" : ""}`,
        ...([filters.chatId, filters.from && localToIso(filters.from), filters.to && rangeEnd(filters.to)].filter(Boolean) as (string | number)[]),
    )!.total;

    const byWeekday = weekdays.map((name, index) => ({ name, value: String(index), total: rows.filter((row) => localParts(new Date(row.sentAt)).weekday === index).length }));
    // Lunes primero, como se lee una semana de trabajo.
    byWeekday.push(byWeekday.shift()!);

    return {
        totals: {
            solicitudes: rows.length,
            nuevas: rows.filter((row) => row.estatus === "Nueva solicitud").length,
            seguimientos: rows.filter((row) => row.estatus === "Seguimiento").length,
            sinEstatus: rows.filter((row) => row.estatus === null).length,
            urgentes: rows.filter((row) => row.semaforo === "Urgente").length,
            incompletas: rows.filter((row) => row.faltantes.length > 0).length,
            conActualizaciones: rows.filter((row) => row.actualizaciones.length > 0).length,
            personas: persons.length,
            recurrentes: persons.filter((person) => person.total > 1).length,
            municipios: new Set(rows.map((row) => row.municipioKey).filter(Boolean)).size,
            mensajes: messages,
        },
        byMonth: monthly(rows, monthKeys(filters.from, filters.to, rows)),
        byWeekday,
        byAtencion: countBy(rows, (row) => simple(row.atencion)),
        bySemaforo: countBy(rows, (row) => simple(row.semaforo)),
        byEstatus: countBy(rows, (row) => simple(row.estatus)),
        byTema: countBy(rows, (row) => (row.tema ? { key: row.temaTipo, name: row.temaTipo } : null)),
        byMunicipio: countBy(rows, (row) => (row.municipio && row.municipioKey ? { key: row.municipioKey, name: row.municipio } : null), 200),
        byCargo: countBy(rows, (row) => simple(row.cargoTipo)),
        byEntregado: countBy(rows, (row) => (row.entregadoPor ? { key: keyOf(row.entregadoPor), name: row.entregadoPor } : null)).filter((row) => row.value !== NONE),
        byCapturista: countBy(rows, (row) => simple(row.senderName || null)),
        byFaltante: ["Semáforo", "Nombre", "Cargo", "Municipio", "Teléfono", "Tema", "Estatus"]
            .map((name) => ({ name, value: name, total: rows.filter((row) => row.faltantes.includes(name)).length }))
            .filter((row) => row.total > 0)
            .sort((a, b) => b.total - a.total),
        people: persons.slice(0, 100),
        words: topWords(rows),
    };
}

/** Lo que se puede elegir en los filtros, de todas las solicitudes del grupo (sin el periodo). */
export function filterOptions(chatId: number | undefined) {
    const rows = loadRows(chatId, undefined, undefined);
    const distinct = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "es"));
    return {
        atenciones: distinct(rows.map((row) => row.atencion)),
        semaforos: distinct(rows.map((row) => row.semaforo)),
        estatus: distinct(rows.map((row) => row.estatus)),
        cargos: distinct(rows.map((row) => row.cargoTipo)),
        temas: [...TEMAS.map(([name]) => name), "Otros"].filter((name) => rows.some((row) => row.temaTipo === name)),
        capturistas: distinct(rows.map((row) => row.senderName || null)),
        oldest: rows.at(-1)?.sentAt ?? null,
    };
}

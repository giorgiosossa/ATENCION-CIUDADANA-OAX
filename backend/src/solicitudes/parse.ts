import { plain, readable } from "../text.ts";

/**
 * Lee una solicitud de atención ciudadana del grupo. Sólo cuenta si trae esta
 * estructura (los datos con etiqueta pueden ir en cualquier orden):
 *
 *   Atención en puerta 🚪      (o "Atención en: puerta")
 *   Semáforo:
 *   Nombre:
 *   Cargo:
 *   Municipio:
 *   Teléfono:
 *   Tema:
 *   Estatus:
 *   Notas (opcional):
 *
 * Se perdonan la forma: negritas o cursivas de WhatsApp, viñetas, emojis,
 * acentos y mayúsculas, y que dos datos vengan en el mismo renglón. No se
 * perdonan las etiquetas: falta una, o se escribe otra ("Contacto" en lugar de
 * "Teléfono"), y el mensaje no cuenta. Un dato puede venir vacío: la solicitud
 * cuenta y aparece como incompleta. El tipo de atención no puede ir vacío.
 *
 * Los mensajes de antes de que se exigiera esta estructura se leen con el
 * lector anterior (anterior.ts), para no perder el historial.
 *
 * Las respuestas (citando el mensaje) a una solicitud no pasan por aquí: se
 * guardan como actualizaciones de ella.
 */

export interface ParsedSolicitud {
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
    respuesta: string | null;
}

type Field = "atencion" | "semaforo" | "nombre" | "cargo" | "municipio" | "telefono" | "tema" | "estatus" | "notas";

/** Las etiquetas exactas (en forma `plain`: sin acentos ni mayúsculas). */
const LABELS: [string, Field][] = [
    ["atencion en", "atencion"],
    ["semaforo", "semaforo"],
    ["nombre", "nombre"],
    ["cargo", "cargo"],
    ["municipio", "municipio"],
    ["telefono", "telefono"],
    ["tema", "tema"],
    ["estatus", "estatus"],
    ["notas", "notas"],
    ["notas opcional", "notas"],
    ["nota", "notas"],
];

/** Las que tienen que venir todas para que el mensaje cuente. */
const REQUIRED: Field[] = ["atencion", "semaforo", "nombre", "cargo", "municipio", "telefono", "tema", "estatus"];

/** Viñetas, negritas de WhatsApp (*texto*), cursivas (_texto_) y espacios raros. */
function cleanLine(line: string): string {
    return readable(line)
        .replace(/[​-‏⁠﻿]/g, "")
        .replace(/^\s*(?:[•·▪◦●○\-–—*>]|\d+[.)])\s+/, "")
        .replace(/(^|\s)[*_~]+|[*_~]+(?=\s|$|[:：])/g, "$1")
        .trim();
}

/** Quita emojis y adornos de los extremos: "Urgente🔴" → "Urgente". */
function trimDecor(text: string): string {
    return text
        .replace(/^[^\p{L}\p{N}(¿¡"“]+/u, "")
        .replace(/[^\p{L}\p{N}).?!"”]+$/u, "")
        .trim();
}

const capital = (text: string) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

function labelOf(line: string): { field: Field; value: string } | null {
    const match = /^([^:：]{2,28})[:：]\s*(.*)$/.exec(line);
    if (!match) return null;
    const key = plain(trimDecor(match[1]!)).replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
    const hit = LABELS.find(([label]) => key === label);
    return hit ? { field: hit[1], value: match[2]!.trim() } : null;
}

const ATENCION_TYPES: [RegExp, string][] = [
    [/puerta/, "En puerta"],
    [/telef|llamada/, "Telefónica"],
    [/gira/, "Gira"],
    [/evento/, "Evento"],
    [/correo|mail/, "Correo"],
    [/whats/, "WhatsApp"],
    [/oficio|escrito|documento/, "Oficio"],
    [/redes|facebook|instagram|twitter|tiktok/, "Redes sociales"],
    [/oficina|ventanilla|audiencia/, "Oficina"],
];

/** El tipo de atención en su forma de catálogo; si no se conoce, el texto tal cual. */
export function normalizeAtencion(raw: string): string {
    const key = plain(raw);
    for (const [pattern, name] of ATENCION_TYPES) if (pattern.test(key)) return name;
    return capital(trimDecor(raw).replace(/^(en|por|via|de)\s+/i, ""));
}

export function normalizeSemaforo(raw: string): string | null {
    const key = plain(raw);
    if (/urg|🔴|rojo|alta/.test(key) || raw.includes("🔴")) return "Urgente";
    if (/normal|🟢|verde|baja/.test(key) || raw.includes("🟢")) return "Normal";
    if (/medi|🟡|amarill/.test(key) || raw.includes("🟡")) return "Media";
    const text = trimDecor(raw);
    return text ? capital(text.toLowerCase()) : null;
}

export function normalizeEstatus(raw: string): string {
    const key = plain(raw);
    if (/seguim/.test(key)) return "Seguimiento";
    if (/nuev/.test(key)) return "Nueva solicitud";
    if (/atendid|conclu|resuelt/.test(key)) return "Atendida";
    return capital(trimDecor(raw));
}

/** Teléfonos de 10 dígitos (sin el 52 del país) en el orden en que aparecen. */
export function extractPhones(text: string): string[] {
    const found: string[] = [];
    for (const match of text.matchAll(/\+?\d[\d\s().-]{6,}\d/g)) {
        let digits = match[0].replace(/\D/g, "");
        if (digits.length === 12 && digits.startsWith("52")) digits = digits.slice(2);
        if (digits.length === 13 && digits.startsWith("521")) digits = digits.slice(3);
        if (digits.length < 7 || digits.length > 13) continue;
        if (!found.includes(digits)) found.push(digits);
    }
    return found;
}

/**
 * Etiquetas que, escritas con mayúscula a media línea, abren otro dato:
 * "Nombre: Juan Pérez   Teléfono: 951…   Cargo: Ciudadano Municipio: Tlaxiaco".
 */
const INLINE_LABEL = /(?:Atenci[oó]n en|Sem[aá]foro|Nombre|Cargo|Municipio|Tel[eé]fono|Tema|Estatus|Notas?(?: \(opcional\))?)\s*[:：]/;
const INLINE_SPLIT = new RegExp(`\\s+(?=${INLINE_LABEL.source})`, "g");

/** Separa los datos que vienen en un mismo renglón. Sólo en renglones que ya empiezan con etiqueta. */
function splitInline(line: string): string[] {
    const colon = line.search(/[:：]/);
    if (colon < 0 || !labelOf(line)) return [line];
    const head = line.slice(0, colon + 1);
    const value = line.slice(colon + 1).trimStart();
    const [first = "", ...rest] = value.split(INLINE_SPLIT);
    return [`${head} ${first}`.trim(), ...rest.map((part) => cleanLine(part))].filter(Boolean);
}

const join = (parts: string[]) => parts.join(" ").replace(/\s+/g, " ").trim();

export function parseSolicitud(raw: string): ParsedSolicitud | null {
    if (!raw) return null;
    const lines = raw.split(/\r?\n|[\u2028\u2029]/).map(cleanLine).flatMap(splitInline);

    const values = new Map<Field, string[]>();
    let current: Field | null = null;
    for (const line of lines) {
        if (!line) continue;
        // "Atención en puerta 🚪": el encabezado, sin dos puntos.
        const header = /^atencion en\s+([^:：].*)$/.exec(plain(trimDecor(line)));
        const label = labelOf(line) ?? (header ? { field: "atencion" as Field, value: trimDecor(line).replace(/^\S+\s+\S+\s+/, "") } : null);
        if (label) {
            if (!values.has(label.field)) values.set(label.field, []);
            if (label.value) values.get(label.field)!.push(label.value);
            current = label.field;
            continue;
        }
        // Sin etiqueta: sigue el dato anterior (notas o un tema de varios renglones).
        // Lo que viene antes de la primera etiqueta, como un título, no se toma.
        if (current) values.get(current)!.push(line);
    }

    if (REQUIRED.some((field) => !values.has(field))) return null;
    const get = (field: Field): string | null => {
        const text = join(values.get(field) ?? []);
        return text ? text.replace(/[.\s]+$/, "") : null;
    };
    const atencionTexto = get("atencion");
    if (!atencionTexto || !trimDecor(atencionTexto)) return null;

    const telefono = get("telefono");
    const semaforo = get("semaforo");
    const estatus = get("estatus");
    const notas = (values.get("notas") ?? []).join("\n").trim();
    return {
        atencion: normalizeAtencion(atencionTexto),
        semaforo: semaforo ? normalizeSemaforo(semaforo) : null,
        nombre: get("nombre"),
        cargo: get("cargo"),
        municipio: get("municipio"),
        telefonos: telefono ? extractPhones(telefono) : [],
        telefonoTexto: telefono,
        tema: get("tema"),
        entregadoPor: null,
        estatus: estatus ? normalizeEstatus(estatus) : null,
        // Las notas se guardan donde antes iba la respuesta.
        respuesta: notas || null,
    };
}

/** Datos obligatorios que no vinieron en el mensaje. */
export function missingFields(s: Pick<ParsedSolicitud, "semaforo" | "nombre" | "cargo" | "municipio" | "telefonoTexto" | "tema" | "estatus">): string[] {
    const missing: string[] = [];
    if (!s.semaforo) missing.push("Semáforo");
    if (!s.nombre) missing.push("Nombre");
    if (!s.cargo) missing.push("Cargo");
    if (!s.municipio) missing.push("Municipio");
    if (!s.telefonoTexto) missing.push("Teléfono");
    if (!s.tema) missing.push("Tema");
    if (!s.estatus) missing.push("Estatus");
    return missing;
}

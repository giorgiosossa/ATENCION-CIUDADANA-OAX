import { plain, readable } from "../text.ts";

/**
 * Lector ANTERIOR, congelado: sólo para los mensajes de antes de que se
 * exigiera la estructura (ver `solicitudesEstrictasDesde` en config.ts). No se
 * modifica: el historial debe seguir contándose igual que siempre.
 *
 * Lee una solicitud de atención ciudadana escrita a mano en el grupo.
 *
 * Nadie la escribe igual: con viñetas o sin ellas, "Teléfono" o "Contacto",
 * el tipo de atención como encabezado ("Atención en Puerta 🚪") o con
 * etiqueta, el semáforo con emoji antes o después, la respuesta como último
 * párrafo sin etiqueta y el estatus en una línea suelta ("Nueva solicitud").
 * Por eso aquí se reconoce la forma, no un formato exacto.
 *
 * Un mensaje cuenta como solicitud si empieza con el encabezado de atención
 * ("Atención en puerta 🚪", "Atención telefónica ☎️"…) y trae algo más debajo,
 * aunque no use etiquetas; si trae el tipo de atención en otra parte y al
 * menos dos datos con etiqueta; o si empieza con otro encabezado ("Recepción
 * en SEGO 🕊️", "Recibido por correo") y trae Nombre, Municipio y Tema con
 * etiqueta. "En puerta se encuentra…" nunca cuenta como encabezado. Así los reportes de puerta de un renglón
 * ("Atención en puerta principal, sin novedades"), los avisos y las respuestas
 * sueltas no entran.
 */

interface ParsedSolicitud {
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

type Field = "atencion" | "semaforo" | "nombre" | "cargo" | "municipio" | "estado" | "telefono" | "tema" | "entregado" | "estatus" | "respuesta";

/** Etiquetas como las escriben (ya en forma `plain`), de la más larga a la más corta. */
const LABELS: [string, Field][] = (
    [
        ["entregado por", "entregado"], ["entregada por", "entregado"], ["entrego", "entregado"], ["entrega", "entregado"], ["recibido de", "entregado"],
        ["tipo de atencion", "atencion"], ["atencion", "atencion"],
        ["semaforo", "semaforo"], ["prioridad", "semaforo"],
        ["nombre completo", "nombre"], ["nombre", "nombre"], ["solicitante", "nombre"],
        ["cargo", "cargo"], ["puesto", "cargo"], ["ocupacion", "cargo"],
        ["municipio", "municipio"], ["localidad", "municipio"], ["comunidad", "municipio"], ["estado", "estado"],
        ["telefonos", "telefono"], ["telefono", "telefono"], ["tel", "telefono"], ["celular", "telefono"], ["cel", "telefono"], ["contacto", "telefono"], ["whatsapp", "telefono"], ["numero", "telefono"],
        ["tema", "tema"], ["asunto", "tema"], ["peticion", "tema"], ["solicitud", "tema"],
        ["estatus", "estatus"], ["status", "estatus"],
        ["respuesta", "respuesta"], ["resolucion", "respuesta"], ["seguimiento dado", "respuesta"],
    ] as [string, Field][]
).sort((a, b) => b[0].length - a[0].length);

const DATA_FIELDS: Field[] = ["semaforo", "nombre", "cargo", "municipio", "estado", "telefono", "tema"];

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

/**
 * Un encabezado que no es "Atención en …": un renglón corto, sin etiqueta, que no
 * sea un reporte de puerta ni "En puerta se encuentra…" (esos no se cuentan).
 */
function otherHeader(line: string): boolean {
    if (line.includes(":") || line.includes("：")) return false;
    const text = plain(trimDecor(line));
    if (!text || text.length > 60 || text.split(/\s+/).length > 8) return false;
    return !/^(en (la )?(puerta|entrada)|reporte|buen[oa]?s? (dia|tarde|noche)|la puerta|puerta|entrada|todo tranquilo|sin novedad)/.test(text);
}

/** "Atención en Puerta 🚪", "Atencion Telefónica", "ATENCIÓN EN GIRA". */
function headerType(line: string): string | null {
    const match = /^atencion\s+(?:en\s+|por\s+|via\s+|de\s+)?(.+)$/.exec(plain(trimDecor(line)));
    if (!match || match[1]!.length > 40) return null;
    return normalizeAtencion(match[1]!);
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
function normalizeAtencion(raw: string): string {
    const key = plain(raw);
    for (const [pattern, name] of ATENCION_TYPES) if (pattern.test(key)) return name;
    return capital(trimDecor(raw).replace(/^(en|por|via|de)\s+/i, ""));
}

/** ¿El valor de "Atención:" es un tipo ("en puerta") o la respuesta ("se le dio el número…")? */
function looksLikeType(value: string): boolean {
    const words = trimDecor(value).split(/\s+/).filter(Boolean);
    return words.length > 0 && words.length <= 4 && ATENCION_TYPES.some(([pattern]) => pattern.test(plain(value)));
}

function normalizeSemaforo(raw: string): string | null {
    const key = plain(raw);
    if (/urg|🔴|rojo|alta/.test(key) || raw.includes("🔴")) return "Urgente";
    if (/normal|🟢|verde|baja/.test(key) || raw.includes("🟢")) return "Normal";
    if (/medi|🟡|amarill/.test(key) || raw.includes("🟡")) return "Media";
    const text = trimDecor(raw);
    return text ? capital(text.toLowerCase()) : null;
}

/** "Nueva solicitud / se le generó cita…" → estatus y lo que sigue. */
function statusOf(line: string): { estatus: string; rest: string } | null {
    const text = trimDecor(line);
    const match = /^(nueva\s+solicitud|nuevo|nueva|seguimiento|en\s+seguimiento|da\s+seguimiento|atendid[oa]|concluid[oa]|resuelt[oa])\b\s*[/,.;:–-]?\s*(.*)$/i.exec(
        plain(text),
    );
    if (!match) return null;
    const estatus = normalizeEstatus(match[1]!);
    // Se recorta del texto original para conservar acentos y mayúsculas.
    const rest = text.slice(text.length - match[2]!.length).trim();
    return { estatus, rest };
}

function normalizeEstatus(raw: string): string {
    const key = plain(raw);
    if (/seguim/.test(key)) return "Seguimiento";
    if (/nuev/.test(key)) return "Nueva solicitud";
    if (/atendid|conclu|resuelt/.test(key)) return "Atendida";
    return capital(trimDecor(raw));
}

/** Teléfonos de 10 dígitos (sin el 52 del país) en el orden en que aparecen. */
function extractPhones(text: string): string[] {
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

/** "Presidente Municipal de Miahuatlán de Porfirio Díaz" dice el municipio aunque no tenga etiqueta. */
function municipioFromCargo(cargo: string | null): string | null {
    if (!cargo) return null;
    const match = /\b(?:municipal|municipio)\s+de\s+(.+)$/i.exec(cargo);
    return match ? trimDecor(match[1]!) : null;
}

/**
 * Etiquetas que, escritas con mayúscula a media línea, abren otro dato:
 * "Nombre: Juan Pérez   Teléfono: 951…   Cargo: Ciudadano Municipio: Tlaxiaco".
 * Sólo las inequívocas: "estado:", "solicitud:" o "número:" sí aparecen en la redacción.
 */
const INLINE_LABEL = /(?:Nombre(?: completo)?|Cargo|Puesto|Municipio|Localidad|Comunidad|Tel[eé]fonos?|TEL[EÉ]FONOS?|Celular|Contacto|Tema|Asunto|Sem[aá]foro|Estatus|Status|Entregad[oa] por)\s*[:：]/;
const INLINE_SPLIT = new RegExp(`\\s+(?=${INLINE_LABEL.source})`, "g");

/** Separa los datos que vienen en un mismo renglón. Sólo en renglones que ya empiezan con etiqueta. */
function splitInline(line: string): string[] {
    const colon = line.search(/[:：]/);
    if (colon < 0 || !labelOf(line)) return [line];
    const head = line.slice(0, colon + 1);
    // "Entregado por: Nombre: Ana Díaz…": la segunda etiqueta sobra.
    const value = line.slice(colon + 1).trimStart().replace(new RegExp(`^${INLINE_LABEL.source}\\s*`), "");
    const [first = "", ...rest] = value.split(INLINE_SPLIT);
    return [`${head} ${first}`.trim(), ...rest.map((part) => cleanLine(part))].filter(Boolean);
}

const join = (parts: string[]) => parts.join(" ").replace(/\s+/g, " ").trim();

export function parseSolicitudAnterior(raw: string): ParsedSolicitud | null {
    if (!raw || raw.length < 20) return null;
    const lines = raw.split(/\r?\n|[\u2028\u2029]/).map(cleanLine).flatMap(splitInline);

    const values = new Map<Field, string[]>();
    const push = (field: Field, value: string) => {
        if (!values.has(field)) values.set(field, []);
        if (value) values.get(field)!.push(value);
    };
    let atencion: string | null = null;
    let estatus: string | null = null;
    let current: Field | null = null;
    const loose: string[][] = [];
    let labeled = 0;
    // ¿El primer renglón con texto es el encabezado "Atención en …"? ¿Y cuántos renglones le siguen?
    let headerFirst = false;
    let altHeader: string | null = null;
    let seenText = false;
    let bodyLines = 0;

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index]!;
        if (!line) {
            // Un renglón vacío cierra el dato: lo que venga sin etiqueta ya es otra cosa.
            current = null;
            continue;
        }

        const header: string | null = !atencion && !line.includes(":") ? headerType(line) : null;
        if (seenText && (headerFirst || altHeader)) bodyLines++;
        if (!seenText) {
            seenText = true;
            headerFirst = Boolean(header);
            if (!header && !statusOf(line) && otherHeader(line)) {
                // "Recepción en SEGO 🕊️", "Petición recibida por WhatsApp": cuenta sólo si luego trae los datos completos.
                altHeader = trimDecor(line);
                continue;
            }
        }
        if (header) {
            atencion = header;
            current = null;
            continue;
        }

        const status = statusOf(line);
        if (status && status.rest.length < 160 && !labelOf(line)) {
            estatus = status.estatus;
            if (status.rest) loose.push([status.rest]);
            current = null;
            continue;
        }

        const label = labelOf(line);
        if (label) {
            let field = label.field;
            if (field === "atencion") {
                if (!atencion && looksLikeType(label.value)) {
                    atencion = normalizeAtencion(label.value);
                    current = null;
                    continue;
                }
                field = "respuesta";
            }
            // "Contacto:" después de "Entrega:" es el teléfono de quien entrega, no del solicitante.
            if (field === "telefono" && values.has("telefono") && current === "entregado") field = "entregado";
            // "Semáforo: Seguimiento" trae el estatus en el renglón del semáforo.
            if (field === "semaforo" && statusOf(label.value)) {
                estatus ??= statusOf(label.value)!.estatus;
                // "seguimiento 🟢": el color sí es el semáforo.
                const color = /🔴|🟢|🟡/.exec(label.value) ?? /\b(urgente|normal)\b/i.exec(plain(label.value));
                if (color) push("semaforo", color[0]);
                labeled++;
                current = null;
                continue;
            }
            if (field === "estatus") {
                estatus = normalizeEstatus(label.value);
                current = null;
                continue;
            }
            if (DATA_FIELDS.includes(field)) labeled++;
            push(field, label.value);
            current = field;
            continue;
        }

        if (current) push(current, line);
        else if (atencion || altHeader) {
            // Párrafo suelto: lo que se le respondió a la persona.
            if (loose.length === 0 || lines[index - 1] === "") loose.push([line]);
            else loose.at(-1)!.push(line);
        }
    }

    if (!atencion && altHeader) {
        // Con otro encabezado se exigen nombre, municipio y tema con su etiqueta.
        const has = (field: Field) => (values.get(field) ?? []).some(Boolean);
        if (has("nombre") && has("municipio") && has("tema")) atencion = normalizeAtencion(altHeader);
    }
    if (!atencion) return null;
    if (labeled < 2) {
        if (!(headerFirst && bodyLines > 0)) return null;
        // "Atención en la puerta principal 🚪 / Tranquilo y despejado" es un reporte de puerta, no una atención.
        const body = plain([...values.values()].flat().concat(loose.flat()).join(" "));
        if (body.length < 120 && /tranquil|sin novedad|despejad|normalidad/.test(body)) return null;
    }

    const get = (field: Field): string | null => {
        const text = join(values.get(field) ?? []);
        return text ? text.replace(/[.\s]+$/, "") : null;
    };

    const telefonoTexto = get("telefono");
    const cargo = get("cargo");
    let municipio = get("municipio");
    const estado = get("estado");
    if (!municipio && estado) municipio = `${estado} (estado)`;
    if (!municipio) municipio = municipioFromCargo(cargo);

    // Sin "Tema:", el primer párrafo suelto es de qué se trata (invitaciones, avisos, mensajes sin etiquetas).
    const paragraphs = loose.map(join).filter(Boolean);
    const tema = get("tema") ?? (labeled < 2 && paragraphs.length && !values.has("respuesta") ? paragraphs.shift()! : null);
    const respuestaParts = [get("respuesta"), ...paragraphs].filter((part): part is string => Boolean(part));
    // Sin "Teléfono:", los números de 10 dígitos escritos sueltos (no folios ni oficios).
    // Sólo en mensajes sin etiquetas: si no, un número suelto suele ser de quien entrega o de la dependencia.
    const telefonos = telefonoTexto ? extractPhones(telefonoTexto) : labeled >= 2 ? [] : extractPhones(paragraphs.join("\n") + "\n" + (tema ?? "")).filter((phone) => phone.length === 10);
    const semaforo = get("semaforo");

    return {
        atencion,
        semaforo: semaforo ? normalizeSemaforo(semaforo) : null,
        nombre: get("nombre"),
        cargo,
        municipio,
        telefonos,
        telefonoTexto,
        tema,
        entregadoPor: get("entregado"),
        estatus,
        respuesta: respuestaParts.length ? respuestaParts.join("\n") : null,
    };
}

/** Datos obligatorios que no vinieron en el mensaje. */
export function faltantesAnterior(s: Pick<ParsedSolicitud, "semaforo" | "nombre" | "cargo" | "municipio" | "telefonos" | "tema" | "estatus">): string[] {
    const missing: string[] = [];
    if (!s.semaforo) missing.push("Semáforo");
    if (!s.nombre) missing.push("Nombre");
    if (!s.cargo) missing.push("Cargo");
    if (!s.municipio) missing.push("Municipio");
    if (s.telefonos.length === 0) missing.push("Teléfono");
    if (!s.tema) missing.push("Tema");
    if (!s.estatus) missing.push("Estatus");
    return missing;
}

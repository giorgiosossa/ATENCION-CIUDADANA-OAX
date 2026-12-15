/**
 * Utilidades de fecha. Todo lo "local" es la hora de la oficina (APP_TZ,
 * por omisión America/Mexico_City), calculada con Intl: no depende de la zona
 * del servidor. En Cloudflare el reloj del sistema siempre está en UTC.
 */

export const nowIso = (): string => new Date().toISOString();

export const TIME_ZONE = process.env.APP_TZ?.trim() || "America/Mexico_City";

const pad = (n: number) => String(n).padStart(2, "0");

const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
});

/** Año, mes, día, hora y día de la semana de un instante, en la zona de la oficina. */
export function localParts(d: Date = new Date()) {
    const get: Record<string, string> = {};
    for (const part of parts.formatToParts(d)) get[part.type] = part.value;
    return {
        year: Number(get.year),
        month: Number(get.month),
        day: Number(get.day),
        hour: Number(get.hour),
        minute: Number(get.minute),
        second: Number(get.second),
        /** 0 = domingo. */
        weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get.weekday!),
    };
}

/** Fecha local `YYYY-MM-DD`. */
export function localDate(d: Date = new Date()): string {
    const p = localParts(d);
    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutos que la zona de la oficina va adelante (o atrás, negativo) de UTC en ese instante. */
function offsetMinutes(instant: number): number {
    const p = localParts(new Date(instant));
    return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant / 1000) * 1000) / 60_000;
}

/** Convierte fecha y hora locales a ISO en UTC. */
export function localToIso(date: string, time = "00:00"): string {
    const [y, m, d] = date.split("-").map(Number);
    const [hh, mm] = time.split(":").map(Number);
    const wall = Date.UTC(y!, m! - 1, d!, hh || 0, mm || 0);
    // Dos vueltas: la primera estimación puede caer del otro lado de un cambio de horario.
    let instant = wall - offsetMinutes(wall) * 60_000;
    instant = wall - offsetMinutes(instant) * 60_000;
    return new Date(instant).toISOString();
}

/** Suma días a una fecha `YYYY-MM-DD` (calendario puro, sin zona). */
export function addDays(date: string, days: number): string {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/** Suma meses a un mes `YYYY-MM`. */
export function addMonths(month: string, months: number): string {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y!, m! - 1 + months, 1)).toISOString().slice(0, 7);
}

export const isDate = (s: unknown): s is string =>
    typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

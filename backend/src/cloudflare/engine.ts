import type { Engine, RawDb, Statement } from "../db/database.ts";

/**
 * SQLite de un Durable Object visto como node:sqlite, para que el resto de la
 * app no note la diferencia. Lo que cambia:
 * - Los parámetros con nombre (`:id`) se convierten a posicionales.
 * - Las transacciones van por `transactionSync`: BEGIN no está permitido.
 * - La versión del esquema vive en una tabla: PRAGMA user_version no está permitido.
 */
type SqlValue = string | number | null | ArrayBuffer;


function value(v: unknown): SqlValue {
    if (v === undefined || v === null) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "bigint") return Number(v);
    if (v instanceof Uint8Array) return v.slice().buffer as ArrayBuffer;
    return v as string | number;
}

function bind(sql: string, params: unknown[]): [string, SqlValue[]] {
    const first = params[0];
    const named = params.length === 1 && first !== null && typeof first === "object" && !(first instanceof Uint8Array);
    if (!named) return [sql, params.map(value)];
    const source = first as Record<string, unknown>;
    const values: SqlValue[] = [];
    // Fuera de las comillas: '00:00' o strftime('%H:%M') no son parámetros.
    const text = sql.replace(/('(?:[^']|'')*')|[:@$]([A-Za-z_][A-Za-z0-9_]*)/g, (match, quoted: string | undefined, name: string | undefined) => {
        if (quoted !== undefined) return quoted;
        values.push(value(source[name!]));
        return "?";
    });
    return [text, values];
}

export function durableEngine(storage: DurableObjectStorage): Engine {
    const sql = storage.sql;
    const exec = (text: string, params: unknown[]) => {
        const [query, values] = bind(text, params);
        return sql.exec(query, ...values);
    };
    const raw: RawDb = {
        exec(text) {
            sql.exec(text).toArray();
        },
        prepare(text): Statement {
            return {
                all: (...params) => exec(text, params).toArray(),
                get: (...params) => exec(text, params).toArray()[0],
                run: (...params) => {
                    exec(text, params).toArray();
                    const row = sql.exec("SELECT changes() AS changes, last_insert_rowid() AS id").one() as { changes: number; id: number };
                    return { changes: row.changes, lastInsertRowid: row.id };
                },
            };
        },
    };
    // Al arrancar no se escribe nada si no hace falta: si se agotó el límite diario
    // de escrituras, la app al menos abre y deja consultar.
    try {
        sql.exec("SELECT version FROM app_schema_version LIMIT 1").toArray();
    } catch (error) {
        if (!/no such table/i.test((error as Error).message)) throw error;
        sql.exec("CREATE TABLE app_schema_version (version INTEGER NOT NULL)");
    }
    return {
        raw,
        transaction: (fn) => storage.transactionSync(fn),
        getVersion: () => (sql.exec("SELECT version FROM app_schema_version").toArray()[0]?.version as number | undefined) ?? 0,
        setVersion: (version) => {
            sql.exec("DELETE FROM app_schema_version");
            sql.exec("INSERT INTO app_schema_version (version) VALUES (?)", version);
        },
    };
}

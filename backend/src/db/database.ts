import fs from "node:fs";
import path from "node:path";
import { MIGRATIONS } from "./migrations.ts";

/** Lo mínimo que la app usa de una conexión SQLite: node:sqlite lo cumple tal cual. */
export interface Statement {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}
export interface RawDb {
    exec(sql: string): void;
    prepare(sql: string): Statement;
    close?(): void;
}

/**
 * Otro motor (Durable Object de Cloudflare): no deja abrir transacciones con
 * BEGIN ni usar PRAGMA user_version, así que trae sus propias formas.
 */
export interface Engine {
    raw: RawDb;
    transaction<T>(fn: () => T): T;
    getVersion(): number;
    setVersion(version: number): void;
}

export type Param = string | number | bigint | boolean | null | undefined | Uint8Array;

/** node:sqlite no acepta `undefined` ni booleanos; se traducen aquí una sola vez. */
const clean = (params: Param[]) =>
    params.map((p) => (p === undefined ? null : typeof p === "boolean" ? (p ? 1 : 0) : p));

/**
 * SQLite embebido (node:sqlite, sin dependencias nativas).
 *
 * Es síncrono a propósito: una transacción no puede intercalarse con otra
 * petición, y eso es lo que garantiza que el folio consecutivo no se repita.
 */
export class Db {
    readonly raw: RawDb;
    private statements = new Map<string, Statement>();
    private depth = 0;
    private engine: Engine | null = null;

    constructor(source: string | Engine, DatabaseSync?: new (file: string) => RawDb) {
        if (typeof source !== "string") {
            this.engine = source;
            this.raw = source.raw;
            this.migrateEngine(source);
            return;
        }
        const file = source;
        if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
        this.raw = new DatabaseSync!(file);
        this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
        this.migrate(file);
    }

    /** Migraciones en el otro motor: cada paso en su transacción, con las llaves foráneas diferidas. */
    private migrateEngine(engine: Engine) {
        for (let v = engine.getVersion(); v < MIGRATIONS.length; v++) {
            engine.transaction(() => {
                engine.raw.exec("PRAGMA defer_foreign_keys = ON");
                const step = MIGRATIONS[v]!;
                if (typeof step === "string") engine.raw.exec(step);
                else step(engine.raw);
                engine.setVersion(v + 1);
            });
        }
    }

    /**
     * Aplica las migraciones pendientes. Reconstruir una tabla en SQLite implica
     * borrarla, y con las llaves foráneas activas eso dispararía los ON DELETE
     * en cascada; por eso van apagadas y se verifican antes de confirmar.
     */
    private migrate(file: string) {
        const current = (this.raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
        if (current >= MIGRATIONS.length) return;

        if (file !== ":memory:" && current > 0) {
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            this.raw.exec(`VACUUM INTO '${`${file}.antes-de-v${current + 1}-${stamp}`.replace(/'/g, "''")}'`);
        }

        this.raw.exec("PRAGMA foreign_keys = OFF");
        try {
            for (let v = current; v < MIGRATIONS.length; v++) {
                this.raw.exec("BEGIN");
                try {
                    const step = MIGRATIONS[v]!;
                    if (typeof step === "string") this.raw.exec(step);
                    else step(this.raw);
                    const broken = this.raw.prepare("PRAGMA foreign_key_check").all();
                    if (broken.length > 0) throw new Error(`La migración ${v + 1} dejó ${broken.length} referencias rotas`);
                    this.raw.exec(`PRAGMA user_version = ${v + 1}`);
                    this.raw.exec("COMMIT");
                } catch (error) {
                    this.raw.exec("ROLLBACK");
                    throw error;
                }
            }
        } finally {
            this.raw.exec("PRAGMA foreign_keys = ON");
        }
    }

    private prepare(sql: string): Statement {
        let statement = this.statements.get(sql);
        if (!statement) {
            statement = this.raw.prepare(sql);
            this.statements.set(sql, statement);
        }
        return statement;
    }

    all<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
        return this.prepare(sql).all(...clean(params)) as T[];
    }

    get<T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined {
        return this.prepare(sql).get(...clean(params)) as T | undefined;
    }

    run(sql: string, ...params: Param[]): { changes: number; id: number } {
        const result = this.prepare(sql).run(...clean(params));
        return { changes: Number(result.changes), id: Number(result.lastInsertRowid) };
    }

    /** Transacción. Anidada, se suma a la de afuera. */
    tx<T>(fn: () => T): T {
        if (this.depth > 0) return fn();
        if (this.engine) {
            this.depth++;
            try {
                return this.engine.transaction(fn);
            } finally {
                this.depth--;
            }
        }
        this.raw.exec("BEGIN IMMEDIATE");
        this.depth++;
        try {
            const result = fn();
            this.raw.exec("COMMIT");
            return result;
        } catch (error) {
            this.raw.exec("ROLLBACK");
            throw error;
        } finally {
            this.depth--;
        }
    }

    close() {
        this.statements.clear();
        this.raw.close?.();
    }
}

/** Conexión de la aplicación. Los tests la reemplazan con una base en memoria. */
export let db: Db;

export function openDb(source: string | Engine): Db {
    db = typeof source === "string" ? new Db(source, nodeSqlite()) : new Db(source);
    return db;
}

/** node:sqlite se carga sólo en Node: en Cloudflare no existe. */
function nodeSqlite(): new (file: string) => RawDb {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
    return DatabaseSync as unknown as new (file: string) => RawDb;
}

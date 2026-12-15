/**
 * Sube a Cloudflare las credenciales de .env.cloudflare como secretos del Worker.
 *   npm run cf:secrets
 * Sólo se suben las llaves de abajo; nada más del archivo sale de tu equipo.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const KEYS = ["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "EVOLUTION_INSTANCE", "ADMIN_USERNAME", "ADMIN_PASSWORD", "WEBHOOK_TOKEN", "WEBHOOK_BASE_URL", "OPENAI_API_KEY"];
const file = path.resolve(process.argv[2] ?? "../.env.cloudflare");
if (!fs.existsSync(file)) {
    console.error(`No existe ${file}. Copia .env.cloudflare.example como .env.cloudflare y llénalo.`);
    process.exit(1);
}

const values: Record<string, string> = {};
for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || !KEYS.includes(match[1]!)) continue;
    const value = match[2]!.replace(/^(["'])(.*)\1$/, "$2");
    if (value) values[match[1]!] = value;
}
for (const required of ["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "ADMIN_PASSWORD"]) {
    if (!values[required]) {
        console.error(`Falta ${required} en ${file}.`);
        process.exit(1);
    }
}
if (values.ADMIN_PASSWORD!.length < 8) {
    console.error("ADMIN_PASSWORD debe tener al menos 8 caracteres.");
    process.exit(1);
}

console.log(`Subiendo ${Object.keys(values).join(", ")}…`);
const result = spawnSync("npx", ["wrangler", "secret", "bulk"], { input: JSON.stringify(values), stdio: ["pipe", "inherit", "inherit"] });
process.exit(result.status ?? 1);

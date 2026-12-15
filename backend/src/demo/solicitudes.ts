import { db } from "../db/database.ts";
import { handleEvolutionEvent } from "../routes/whatsapp.ts";
import { config } from "../config.ts";
import { ESTRUCTURA_SAMPLES, OTHER_SAMPLES, SOLICITUD_SAMPLES, type SampleMessage } from "../solicitudes/samples.ts";
import { localToIso } from "../time.ts";
import { nowIso } from "../time.ts";

/**
 * Grupo de atención ciudadana para la demostración. Los mensajes de ejemplo
 * (samples.ts) van en los últimos días; para que las gráficas por mes tengan
 * qué mostrar, se agregan meses anteriores con solicitudes generadas con la
 * misma forma (datos inventados, sólo para la demo).
 */

export const DEMO_CHAT_JID = "120363999999999999@g.us";
const DEMO_CHAT_NAME = "Atención Ciudadana";

/** Números al azar pero siempre los mismos: la demo se ve igual cada vez. */
function random(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

const CAPTURISTAS = [
    { name: "Capturista Ana", phone: "5219511000001" },
    { name: "Capturista Sara", phone: "5219511000002" },
    { name: "Capturista Luis", phone: "5219511000003" },
    { name: "Capturista Iván", phone: "5219511000004" },
];

const NOMBRES = [
    "María Elena Cruz López", "José Luis Martínez Ruiz", "Guadalupe Hernández Santiago", "Juan Carlos Pérez Vásquez", "Rosa María García Jiménez",
    "Francisco Javier López Mendoza", "Ana Karen Ramírez Ortiz", "Pedro Antonio Santiago Cruz", "Leticia Morales Aquino", "Raúl Gómez Bautista",
    "Martha Patricia Díaz Reyes", "Fernando Vásquez Luna", "Silvia Sánchez Matías", "Hugo Alberto Mendoza Ríos", "Claudia Ivonne Ortiz Pacheco",
    "Rogelio Castillo Zárate", "Yolanda Reyes Martínez", "Eduardo Velasco Toledo", "Norma Angélica Luis Juárez", "Ignacio Matus Cortés",
    "Beatriz Aguilar Chávez", "Sergio Antonio Jarquín Cruz", "Gabriela Ramos Salinas", "Andrés Felipe León García", "Elvira Hernández Pérez",
];

const MUNICIPIOS = [
    "Oaxaca de Juárez", "Oaxaca de Juárez", "Oaxaca de Juárez", "Santa Cruz Xoxocotlán", "Santa Lucía del Camino", "San Antonio de la Cal",
    "Tlacolula de Matamoros", "Juchitán de Zaragoza", "Salina Cruz", "Huajuapan de León", "Miahuatlán de Porfirio Díaz", "Tuxtepec",
    "Puerto Escondido, San Pedro Mixtepec", "Ocotlán de Morelos", "Zimatlán de Álvarez", "Tlaxiaco", "Cuilapam de Guerrero", "Etla",
    "Santa María Huatulco", "Ixtlán de Juárez", "Pinotepa Nacional", "Teotitlán del Valle",
];

const CARGOS = [
    "Ciudadana", "Ciudadano", "Ciudadana", "Ciudadano", "Ciudadana", "Maestra de primaria", "Maestro de telesecundaria", "Director de la Escuela Primaria",
    "Presidente Municipal", "Agente Municipal", "Regidora de Salud", "Comisariado de Bienes Comunales", "Enlace distrital", "Directora de Preescolar",
];

const TEMAS = [
    "Solicita información de dónde recoger su tarjeta del programa de bienestar",
    "Solicita apoyo económico para gastos médicos de su esposo",
    "Solicita información sobre el trámite de su acta de nacimiento",
    "Solicita mobiliario y equipo de cómputo para la escuela",
    "Solicita la rehabilitación del camino a su comunidad",
    "Solicita audiencia con el gobernador para tratar asuntos de su municipio",
    "Solicita apoyo con láminas y material de construcción para su vivienda",
    "Solicita la intervención de la Fiscalía por un fraude",
    "Solicita información de las becas para estudiantes de bachillerato",
    "Solicita apoyo para la perforación de un pozo de agua",
    "Solicita medicamento para su hija que padece una enfermedad crónica",
    "Solicita cita con el Secretario de Gobierno",
    "Solicita techado para la cancha de usos múltiples de la escuela",
    "Solicita información sobre el registro de las tandas del bienestar",
    "Solicita la construcción de un aula para el preescolar",
    "Solicita apoyo para el traslado de un familiar a un hospital de tercer nivel",
];

const RESPUESTAS = [
    "Se otorgó el número de la Secretaría de bienestar tequio e inclusión",
    "Se canalizó a la Secretaría de Salud",
    "Se le generó cita con el área correspondiente",
    "Se informó al enlace de Registro civil, se pondrán en contacto",
    "Se recibió el oficio y se turnó a la Secretaría de Educación",
    "Se otorgó el número de la Secretaría de Infraestructuras",
    "Se le dio orientación sobre los requisitos del trámite",
];

const ATENCIONES: { header: string; weight: number }[] = [
    { header: "Atención en Puerta 🚪", weight: 5 },
    { header: "Atención en Teléfono ☎️", weight: 4 },
    { header: "Atención en Gira 🚐", weight: 1 },
    { header: "Atención en Evento 🎪", weight: 1 },
    { header: "Atención en Correo 📧", weight: 1 },
];

interface Person {
    nombre: string;
    telefono: string;
    cargo: string;
    municipio: string;
}

function generated(count: number, rand: () => number): { message: SampleMessage; daysAgo: number }[] {
    const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]!;
    const weighted = () => {
        const total = ATENCIONES.reduce((sum, item) => sum + item.weight, 0);
        let roll = rand() * total;
        return ATENCIONES.find((item) => (roll -= item.weight) < 0)!.header;
    };
    const people: Person[] = NOMBRES.map((nombre) => ({
        nombre,
        telefono: `951${String(Math.floor(rand() * 9_000_000) + 1_000_000)}`,
        cargo: pick(CARGOS),
        municipio: pick(MUNICIPIOS),
    }));
    const seen = new Map<string, number>();
    const out: { message: SampleMessage; daysAgo: number }[] = [];

    for (let index = 0; index < count; index++) {
        // Más movimiento en los meses recientes.
        const daysAgo = Math.floor(Math.pow(rand(), 1.35) * 175) + 6;
        const person = rand() < 0.35 ? pick(people.slice(0, 8)) : pick(people);
        const repeats = seen.get(person.telefono) ?? 0;
        seen.set(person.telefono, repeats + 1);
        const seguimiento = repeats > 0 && rand() < 0.7;
        const urgent = rand() < 0.22;
        // La estructura que se exige: todas las etiquetas; a veces un dato va vacío (incompleta).
        const value = (text: string, chance: number) => (rand() < chance ? text : "");
        const lines = [
            `*${weighted()}*`,
            `*Semáforo:* ${value(urgent ? "🔴 Urgente" : "🟢 Normal", 0.9)}`,
            `*Nombre:* ${person.nombre}`,
            `*Cargo:* ${value(person.cargo, 0.95)}`,
            `*Municipio:* ${value(person.municipio, 0.94)}`,
            `*Teléfono:* ${value(person.telefono, 0.93)}`,
            `*Tema:* ${seguimiento ? `Da seguimiento a su solicitud: ${pick(TEMAS).toLowerCase()}` : pick(TEMAS)}`,
        ];
        // El estatus: un párrafo sin etiqueta que dice qué pasa con el tema.
        if (rand() < 0.85) lines.push("", `*${seguimiento ? "Seguimiento" : "Nueva solicitud"}${rand() < 0.6 ? `, ${pick(RESPUESTAS).toLowerCase()}` : ""}*`);
        if (rand() < 0.3) lines.push("", `*Notas:* ${pick(RESPUESTAS)}`);
        out.push({ message: { sender: pick(CAPTURISTAS).name, text: lines.join("\n") }, daysAgo });
        // Entre las solicitudes también hay reportes de puerta y avisos.
        if (rand() < 0.45) out.push({ message: pick(OTHER_SAMPLES), daysAgo });
    }
    return out;
}

let sequence = 0;

/** Hace llegar un mensaje al grupo por el mismo camino que uno real (el webhook). */
export async function sendDemoGroupMessage(message: SampleMessage, at: Date): Promise<string> {
    const capturista = CAPTURISTAS.find((item) => item.name === message.sender) ?? { name: message.sender, phone: "5219511000009" };
    return handleEvolutionEvent({
        event: "messages.upsert",
        instance: "demo",
        data: {
            key: { remoteJid: DEMO_CHAT_JID, fromMe: false, id: `DEMO-SOL-${at.getTime().toString(36)}-${++sequence}`, participant: `${capturista.phone}@s.whatsapp.net` },
            pushName: capturista.name,
            message: { conversation: message.text },
            messageTimestamp: Math.floor(at.getTime() / 1000),
        },
    });
}

export async function seedSolicitudes(): Promise<{ messages: number; solicitudes: number }> {
    if (!db.get("SELECT 1 FROM chats WHERE jid = ?", DEMO_CHAT_JID)) {
        db.run("INSERT INTO chats (name, jid, monitored, quantify, created_at) VALUES (?, ?, 0, 1, ?)", DEMO_CHAT_NAME, DEMO_CHAT_JID, nowIso());
    }
    const rand = random(20261119);
    const day = 86_400_000;
    const now = Date.now();
    const at = (daysAgo: number) => {
        const date = new Date(now - daysAgo * day);
        date.setHours(8 + Math.floor(rand() * 10), Math.floor(rand() * 60), 0, 0);
        return date;
    };

    const queue = generated(150, rand).map((item) => ({ message: item.message, at: at(item.daysAgo) }));
    // Los de ejemplo con el formato anterior, en los cinco días antes de exigir la estructura.
    const real = [...SOLICITUD_SAMPLES, ...OTHER_SAMPLES];
    const corte = Math.min(Date.parse(localToIso(config.solicitudesEstrictasDesde)), now);
    real.forEach((message, index) => queue.push({ message, at: at((now - corte) / day + 5 - Math.floor((index * 5) / real.length)) }));
    // Y los de la estructura nueva, en los últimos días.
    ESTRUCTURA_SAMPLES.forEach((message, index) => queue.push({ message, at: at(index % 3) }));
    queue.sort((a, b) => a.at.getTime() - b.at.getTime());

    for (const item of queue) await sendDemoGroupMessage(item.message, item.at);
    return db.get<{ messages: number; solicitudes: number }>(
        "SELECT (SELECT COUNT(*) FROM group_messages) AS messages, (SELECT COUNT(*) FROM solicitudes) AS solicitudes",
    )!;
}

let live = 0;

/** "Simular mensaje": alterna una solicitud de ejemplo con un mensaje que no lo es. */
export async function simulateSolicitud(): Promise<{ registered: boolean; sender: string }> {
    const pool = [ESTRUCTURA_SAMPLES[0]!, OTHER_SAMPLES[0]!, ESTRUCTURA_SAMPLES[1]!, ESTRUCTURA_SAMPLES[2]!, OTHER_SAMPLES[2]!, SOLICITUD_SAMPLES[0]!];
    const message = pool[live++ % pool.length]!;
    await sendDemoGroupMessage(message, new Date());
    const lastMessage = db.get<{ id: number }>("SELECT id FROM group_messages ORDER BY id DESC LIMIT 1");
    return { registered: Boolean(lastMessage && db.get("SELECT 1 FROM solicitudes WHERE message_id = ?", lastMessage.id)), sender: message.sender };
}

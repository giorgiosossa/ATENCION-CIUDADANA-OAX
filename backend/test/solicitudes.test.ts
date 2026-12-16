/**
 * Atención ciudadana: el lector de solicitudes con mensajes reales del grupo y
 * el camino completo webhook → solicitud → indicadores y filtros.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bitacora-sol-"));
process.env.EVOLUTION_API_URL = "";
// Las pruebas de abajo son del historial (reglas anteriores); las de la estructura estricta mueven la fecha.
process.env.SOLICITUDES_ESTRICTAS_DESDE = "2100-01-01";

const { createApp } = await import("../src/app.ts");
const { openDb } = await import("../src/db/database.ts");
const { hashPassword } = await import("../src/auth.ts");
const { handleEvolutionEvent } = await import("../src/routes/whatsapp.ts");
// El lector anterior sigue leyendo el historial: sus pruebas se conservan tal cual.
const { parseSolicitudAnterior: parseSolicitud } = await import("../src/solicitudes/anterior.ts");
const { extractPhones, parseSolicitud: parseEstricta } = await import("../src/solicitudes/parse.ts");
const { config } = await import("../src/config.ts");
const { SOLICITUD_SAMPLES, OTHER_SAMPLES, ESTRUCTURA_SAMPLES } = await import("../src/solicitudes/samples.ts");
const { cargoTipo, temaTipo } = await import("../src/solicitudes/stats.ts");
const { nowIso } = await import("../src/time.ts");

const db = openDb(":memory:");
const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
after(() => server.close());

const GROUP = "120363000000000077@g.us";
const OTHER_GROUP = "120363000000000078@g.us";

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
    const response = await fetch(base + url, {
        method,
        headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0]!;
    const text = await response.text();
    return { status: response.status, body: (response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text) as any };
}

let seq = 0;
const send = (chat: string, text: string, at: Date, id = `SOL${++seq}`) =>
    handleEvolutionEvent({
        event: "messages.upsert",
        data: {
            key: { remoteJid: chat, fromMe: false, id, participant: "5219511000001@s.whatsapp.net" },
            pushName: "Capturista Ana",
            message: { conversation: text },
            messageTimestamp: Math.floor(at.getTime() / 1000),
        },
    });

test("el lector reconoce las solicitudes del grupo y descarta lo demás", () => {
    for (const sample of SOLICITUD_SAMPLES) assert.ok(parseSolicitud(sample.text), `debió reconocer: ${sample.text.slice(0, 60)}`);
    for (const sample of OTHER_SAMPLES) assert.equal(parseSolicitud(sample.text), null, `no es solicitud: ${sample.text.slice(0, 60)}`);
});

test("cada dato sale de su lugar, escriba como se escriba", () => {
    const telefonica = parseSolicitud(SOLICITUD_SAMPLES[0]!.text)!;
    assert.equal(telefonica.atencion, "Telefónica");
    assert.equal(telefonica.semaforo, "Normal");
    assert.equal(telefonica.nombre, "Lucía Ramírez Ortega");
    assert.equal(telefonica.municipio, "Cuilapam de Guerrero");
    assert.deepEqual(telefonica.telefonos, ["9515550101"]);
    assert.equal(telefonica.respuesta, "Se otorgó el número la Secretaría de bienestar, tequio e inclusión");
    assert.equal(telefonica.estatus, null);

    // Sin semáforo ni municipio con etiqueta: el municipio sale del cargo.
    const puerta = parseSolicitud(SOLICITUD_SAMPLES[1]!.text)!;
    assert.equal(puerta.atencion, "En puerta");
    assert.equal(puerta.semaforo, null);
    assert.equal(puerta.municipio, "Miahuatlán de Porfirio Díaz");
    assert.deepEqual(puerta.telefonos, ["9515550102"]);

    // Dos teléfonos con espacios, quién entrega y el estatus en una línea suelta.
    const escuela = parseSolicitud(SOLICITUD_SAMPLES[8]!.text)!;
    assert.deepEqual(escuela.telefonos, ["9535550109", "9535550110"]);
    assert.equal(escuela.entregadoPor, "Héctor Salas Vidal NOTIFICADOR");
    assert.equal(escuela.estatus, "Nueva solicitud");
    assert.equal(escuela.municipio, "San Bartolo Salinas, Santiago Tamazola");

    // "Nueva solicitud / se le generó cita…": estatus y respuesta en la misma línea.
    const fiscalia = parseSolicitud(SOLICITUD_SAMPLES[15]!.text)!;
    assert.equal(fiscalia.estatus, "Nueva solicitud");
    assert.match(fiscalia.respuesta!, /^se le generó cita con la Fiscalía/);

    // "Estado:" cuando no es de Oaxaca.
    assert.equal(parseSolicitud(SOLICITUD_SAMPLES[16]!.text)!.municipio, "Baja California (estado)");

    // Con etiquetas "Estatus:" y "Atención:" (la respuesta), como en la plantilla.
    const seguimiento = parseSolicitud(SOLICITUD_SAMPLES[17]!.text)!;
    assert.equal(seguimiento.estatus, "Seguimiento");
    assert.equal(seguimiento.respuesta, "Se le confirmó que el registro abre la próxima semana");
    assert.equal(seguimiento.atencion, "Telefónica");
});

test("plantilla con todas las etiquetas", () => {
    const parsed = parseSolicitud(`Atención: Gira
Semáforo: Urgente
Nombre: Pedro Cruz
Cargo: Agente municipal
Municipio: San Pablo Villa de Mitla
Teléfono: 951 123 4567, 951 765 4321
Tema: Solicita apoyo para reparar el techo de la agencia
Entregado por: Laura Díaz, enlace, 9510001122
Estatus: Nueva solicitud
Atención: Se turnó a Infraestructuras`)!;
    assert.equal(parsed.atencion, "Gira");
    assert.equal(parsed.semaforo, "Urgente");
    assert.deepEqual(parsed.telefonos, ["9511234567", "9517654321"]);
    assert.equal(parsed.entregadoPor, "Laura Díaz, enlace, 9510001122");
    assert.equal(parsed.estatus, "Nueva solicitud");
    assert.equal(parsed.respuesta, "Se turnó a Infraestructuras");
});

test("teléfonos, cargos y temas se normalizan para contar", () => {
    assert.deepEqual(extractPhones("+52 1 951 111 2222 / (953) 333-4444"), ["9511112222", "9533334444"]);
    assert.equal(cargoTipo("Director de la Escuela Telesecundaria con clave 20DTV0000A"), "Director(a)");
    assert.equal(cargoTipo("Presidente Municipal de Miahuatlán"), "Presidente(a) municipal");
    assert.equal(cargoTipo("ciudadano"), "Ciudadano(a)");
    assert.equal(temaTipo("Solicita el acta de nacimiento de su familiar"), "Registro civil y actas");
    assert.equal(temaTipo("Solicita mobiliario escolar y diez equipos de cómputo"), "Educación y escuelas");
});

test("webhook → solicitud → indicadores y filtros", async () => {
    const now = nowIso();
    db.run("INSERT INTO users (name, username, password_hash, role, title, is_super_admin, created_at) VALUES ('Admin', 'admin', ?, 'admin', '', 1, ?)", hashPassword("secreto1"), now);
    db.run("INSERT INTO chats (name, jid, monitored, created_at) VALUES ('Atención Ciudadana', ?, 0, ?)", GROUP, now);
    db.run("INSERT INTO chats (name, jid, monitored, created_at) VALUES ('Otro grupo', ?, 0, ?)", OTHER_GROUP, now);
    assert.equal((await call("POST", "/auth/login", { username: "admin", password: "secreto1" })).status, 200);

    // Antes de elegir el grupo, nada se registra.
    assert.equal(await send(GROUP, SOLICITUD_SAMPLES[0]!.text, new Date()), "grupo no monitoreado");
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM group_messages")!.n, 0);

    const groups = (await call("GET", "/solicitudes/groups")).body as { id: number; name: string }[];
    const palacio = groups.find((group) => group.name === "Atención Ciudadana")!;
    const otro = groups.find((group) => group.name === "Otro grupo")!;
    assert.equal((await call("PATCH", `/solicitudes/groups/${otro.id}`, { quantify: true })).status, 200);
    // "Sólo este grupo" apaga los demás.
    assert.equal((await call("PATCH", `/solicitudes/groups/${palacio.id}`, { quantify: true, only: true })).status, 200);
    assert.equal(db.get<{ quantify: number }>("SELECT quantify FROM chats WHERE id = ?", otro.id)!.quantify, 0);

    const october = new Date(2026, 9, 15, 10);
    const november = new Date(2026, 10, 19, 12);
    await send(GROUP, SOLICITUD_SAMPLES[0]!.text, october);
    await send(GROUP, SOLICITUD_SAMPLES[17]!.text, november); // misma persona: seguimiento
    await send(GROUP, SOLICITUD_SAMPLES[8]!.text, november);
    await send(GROUP, SOLICITUD_SAMPLES[3]!.text, november, "EDITABLE");
    await send(GROUP, OTHER_SAMPLES[0]!.text, november);
    await send(OTHER_GROUP, SOLICITUD_SAMPLES[2]!.text, november);

    const stats = (await call("GET", "/solicitudes/stats")).body;
    assert.equal(stats.totals.solicitudes, 4);
    assert.equal(stats.totals.mensajes, 5, "el mensaje sin estructura se guarda pero no cuenta");
    assert.equal(stats.totals.seguimientos, 1);
    assert.equal(stats.totals.nuevas, 2);
    assert.equal(stats.totals.urgentes, 1);
    assert.equal(stats.totals.recurrentes, 1);
    assert.equal(stats.byMonth.find((row: { month: string }) => row.month === "2026-10").total, 1);
    assert.equal(stats.byMonth.find((row: { month: string }) => row.month === "2026-11").total, 3);
    assert.equal(stats.people[0].nombre, "Lucía Ramírez Ortega");
    assert.equal(stats.people[0].total, 2);
    const sinEstatus = stats.byEstatus.find((row: { name: string }) => row.name === "(no se registró)");
    assert.equal(sinEstatus.total, 1);

    // Filtros: por mes, municipio, teléfono parcial, tema y lo no registrado.
    assert.equal((await call("GET", "/solicitudes?from=2026-11-01&to=2026-11-30")).body.total, 3);
    assert.equal((await call("GET", "/solicitudes?municipio=cuilapam%20de%20guerrero")).body.total, 2);
    assert.equal((await call("GET", "/solicitudes?telefono=5550109")).body.total, 1);
    assert.equal((await call("GET", "/solicitudes?q=tandas")).body.total, 2);
    assert.equal((await call("GET", "/solicitudes?estatus=__none__")).body.total, 1);
    assert.equal((await call("GET", "/solicitudes?tema=Educaci%C3%B3n%20y%20escuelas")).body.total, 1);

    // Si alguien corrige su mensaje en WhatsApp y le quita la forma, sale del tablero.
    await handleEvolutionEvent({
        event: "messages.upsert",
        data: {
            key: { remoteJid: GROUP, fromMe: false, id: "EDIT1", participant: "5219511000001@s.whatsapp.net" },
            message: { editedMessage: { message: { protocolMessage: { key: { id: "EDITABLE" }, editedMessage: { conversation: "Perdón, mensaje equivocado" } } } } },
            messageTimestamp: Math.floor(Date.now() / 1000),
        },
    });
    assert.equal((await call("GET", "/solicitudes/stats")).body.totals.solicitudes, 3);

    const csv = (await call("GET", "/solicitudes/export.csv")).body as string;
    assert.match(csv, /Lucía Ramírez Ortega/);
    assert.match(csv, /\(no se registró\)/);
});

test("una respuesta citando una solicitud es una actualización, no una solicitud nueva", async () => {
    const reply = (text: string, quoted: string, at: Date, id: string) =>
        handleEvolutionEvent({
            event: "messages.upsert",
            data: {
                key: { remoteJid: GROUP, fromMe: false, id, participant: "5219511000002@s.whatsapp.net" },
                pushName: "Capturista Luis",
                message: { extendedTextMessage: { text, contextInfo: { stanzaId: quoted } } },
                messageTimestamp: Math.floor(at.getTime() / 1000),
            },
        });
    const before = (await call("GET", "/solicitudes/stats")).body.totals.solicitudes as number;
    const original = SOLICITUD_SAMPLES[1]!.text;
    await send(GROUP, original, new Date(2026, 10, 3, 10), "ORIGINAL-RESP");
    assert.equal((await call("GET", "/solicitudes/stats")).body.totals.solicitudes, before + 1);

    await reply("Atendido por SEMOVI, ya se comunicaron con el ciudadano", "ORIGINAL-RESP", new Date(2026, 10, 9, 12), "RESP1");
    // Una respuesta a la respuesta sigue siendo de la misma solicitud.
    await reply("Quedó resuelto, ya tiene su licencia", "RESP1", new Date(2026, 10, 10, 9), "RESP2");
    // Aunque la respuesta traiga el formato completo, no cuenta como solicitud nueva.
    await reply(original.replace(/Nueva solicitud/i, "Seguimiento"), "ORIGINAL-RESP", new Date(2026, 10, 11, 9), "RESP3");
    // Una respuesta a un mensaje que no es solicitud no se toca.
    await reply("Buen día a todos", "MENSAJE-QUE-NO-EXISTE", new Date(2026, 10, 11, 10), "RESP4");

    const stats = (await call("GET", "/solicitudes/stats")).body;
    assert.equal(stats.totals.solicitudes, before + 1);
    const list = (await call("GET", "/solicitudes?q=licencia")).body;
    assert.equal(list.total, 1, "la búsqueda también mira las actualizaciones");
    const updates = list.items[0].actualizaciones as { text: string; senderName: string }[];
    assert.deepEqual(updates.map((update) => update.text.slice(0, 20)), ["Atendido por SEMOVI,", "Quedó resuelto, ya t", original.replace(/Nueva solicitud/i, "Seguimiento").slice(0, 20)]);
    assert.equal(updates[0]!.senderName, "Capturista Luis");
    assert.match((await call("GET", "/solicitudes/export.csv")).body as string, /Atendido por SEMOVI/);

    // Si el historial trae la respuesta antes que el original, al volver a leer el grupo queda igual.
    const chatId = db.get<{ id: number }>("SELECT id FROM chats WHERE jid = ?", GROUP)!.id;
    const { reparseChat } = await import("../src/solicitudes/store.ts");
    db.run("UPDATE group_messages SET update_of = NULL");
    reparseChat(chatId);
    assert.equal((await call("GET", "/solicitudes?q=licencia")).body.items[0].actualizaciones.length, 3);

    // Releer sin cambios no escribe nada: en Cloudflare cada fila escrita cuenta contra un límite diario.
    const changes = () => db.get<{ n: number }>("SELECT total_changes() AS n")!.n;
    const start = changes();
    reparseChat(chatId);
    assert.equal(changes() - start, 0, "releer el grupo sin cambios no debe escribir filas");
});

test("el lector separa datos escritos en un mismo renglón", () => {
    const enLinea = parseSolicitud(
        "*Atención en puerta* 🚪\nSemáforo: Normal 🟢\n" +
            "Nombre: Juan Ejemplo Ruiz                Teléfono: (9510000001: notificadora Ana Prueba)                Cargo: Presidente de la Asociación de Ejemplo Municipio: Bajos de Prueba, Mixtepec. Tema: Solicita apoyo para un evento\n\n*Nueva solicitud*",
    );
    assert.ok(enLinea);
    assert.equal(enLinea.nombre, "Juan Ejemplo Ruiz");
    assert.deepEqual(enLinea.telefonos, ["9510000001"]);
    assert.equal(enLinea.cargo, "Presidente de la Asociación de Ejemplo");
    assert.equal(enLinea.municipio, "Bajos de Prueba, Mixtepec");
    assert.equal(enLinea.tema, "Solicita apoyo para un evento");
    assert.equal(enLinea.estatus, "Nueva solicitud");

    const pegado = parseSolicitud("Atención Telefónica\nSemáforo: normal\n- Nombre: Rosa Prueba\n- Teléfono: 9510000002\n- Cargo:Ciudadano Municipio: Cuilapam de Guerrero\n- Tema: Pregunta por un trámite");
    assert.equal(pegado?.cargo, "Ciudadano");
    assert.equal(pegado?.municipio, "Cuilapam de Guerrero");

    const entrega = parseSolicitud("Atención en puerta\nSemáforo: Urgente\nNombre: Laura Prueba\nCargo: Directora\nMunicipio: Santa Lucía del Camino\nTeléfono: 9510000003\nTema: Revisión del inmueble\n\nEntregado por: Nombre: Ana Ejemplo, del comité de padres\nContacto: 9510000004\n\n*Nueva solicitud*");
    assert.equal(entrega?.nombre, "Laura Prueba");
    assert.equal(entrega?.entregadoPor, "Ana Ejemplo, del comité de padres 9510000004");
    assert.deepEqual(entrega?.telefonos, ["9510000003"]);

    // Lo que sólo menciona una palabra-etiqueta en la redacción no se parte.
    const prosa = parseSolicitud("Atención Telefónica\nSemáforo: normal\nNombre: Pedro Prueba\nTeléfono: 9510000005\nTema: Quiere saber el estado: de su trámite y el número: de folio");
    assert.equal(prosa?.tema, "Quiere saber el estado: de su trámite y el número: de folio");

    const semaforoEstatus = parseSolicitud("Atención en Teléfono\nSemáforo: Seguimiento\n- Nombre: Elena Prueba\n- Teléfono: 9510000006\n- Cargo: Regidora\n- Tema: Seguimiento de su solicitud");
    assert.equal(semaforoEstatus?.semaforo, null);
    assert.equal(semaforoEstatus?.estatus, "Seguimiento");

    const conColor = parseSolicitud("Atención Telefónica ☎️\nSemáforo: *seguimiento* 🟢\n* Nombre: Luis Prueba\n* Teléfono: 9510000007\n* Cargo: Director\n* Tema: Seguimiento a su oficio");
    assert.equal(conColor?.semaforo, "Normal");
    assert.equal(conColor?.estatus, "Seguimiento");
});

test("basta el encabezado de atención con algo debajo, aunque no haya etiquetas", () => {
    const sinEtiquetas = parseSolicitud("*Atención en teléfono* ☎️ \n\nMarta Prueba García \n9510000010 solo llamada \nAgencia El Ejemplo, Villa de Prueba \nEntregó una solicitud en agosto, pidieron juegos didácticos para una escuela \n\n*Solicita su seguimiento*");
    assert.ok(sinEtiquetas);
    assert.equal(sinEtiquetas.atencion, "Telefónica");
    assert.deepEqual(sinEtiquetas.telefonos, ["9510000010"]);
    assert.match(sinEtiquetas.tema ?? "", /juegos didácticos/);

    const aviso = parseSolicitud("*Atención en puerta* 🚪\n\n *Invitación dirigida a la Directora*\n\nLa Defensoría organiza la audiencia con el oficio GU/DAC/00076111-4/26 el 19 de noviembre\n\nEntregado por: \nNotificador Juan Prueba (Defensoría)");
    assert.ok(aviso);
    assert.equal(aviso.atencion, "En puerta");
    assert.equal(aviso.tema, "Invitación dirigida a la Directora");
    assert.deepEqual(aviso.telefonos, []);
    assert.equal(aviso.entregadoPor, "Notificador Juan Prueba (Defensoría)");

    // Un reporte de puerta de un solo renglón sigue fuera.
    assert.equal(parseSolicitud("Atención en puerta principal, sin novedades"), null);
    assert.equal(parseSolicitud("Atencion en puerta se mueve a Principal, despejado"), null);
    assert.equal(parseSolicitud("*Atención en la puerta principal* 🚪\nTranquilo y despejado"), null);
    assert.equal(parseSolicitud("Reporte de puerta 🚪\nLa puerta principal se mantiene tranquila"), null);
});

test("otros encabezados cuentan si traen nombre, municipio y tema", () => {
    const sego = parseSolicitud("*Recepcion en SEGO* 🕊️ \n\n- Nombre: Emilio Prueba\n- Teléfono: 9510000020 y 9510000021\n- Cargo: Presidente municipal de Santo Ejemplo\n- ⁠Municipio: Santo Ejemplo\n• Tema: Solicita infraestructura educativa\n\n*Nueva solicitud*");
    assert.ok(sego);
    assert.equal(sego.atencion, "Recepcion en SEGO");
    assert.equal(sego.municipio, "Santo Ejemplo");
    assert.deepEqual(sego.telefonos, ["9510000020", "9510000021"]);
    assert.equal(sego.estatus, "Nueva solicitud");

    const whats = parseSolicitud("*Petición recibida por Whatsapp*\n\nSemáforo: *Normal* 🟢\n\n•Nombre: Hugo Prueba\n•Telefono: 9510000022\n•Municipio: Santa Cruz Ejemplo\n•Tema: Apoyo para la escuela\n\nSe canalizó a la Secretaría");
    assert.equal(whats?.atencion, "WhatsApp");
    assert.equal(whats?.respuesta, "Se canalizó a la Secretaría");

    assert.equal(parseSolicitud("Recibido por correo\n\nNombre: Ana Prueba\nTema: Solicita un apoyo\nTeléfono: 9510000023")?.atencion, undefined, "sin municipio no cuenta");
    assert.equal(parseSolicitud("En puerta se encuentra el Ciudadano Rubén Prueba\nNombre: Rubén Prueba\nMunicipio: San Ejemplo\nTema: Tema personal"), null);
    assert.equal(parseSolicitud("Semáforo: Normal🟢\n\nNombre: Irma Prueba\nCargo: Directora\nMunicipio: Ayoquezco\nTeléfono: 9510000024\nTema: Cocina escolar"), null, "sin encabezado no cuenta");

    // Un mensaje que empieza con el estatus no pierde el estatus.
    assert.equal(parseSolicitud("*Nueva solicitud*\nAtención: en puerta\nNombre: Rosa Prueba\nTeléfono: 9510000025\nTema: Apoyo")?.estatus, "Nueva solicitud");
});

// ---------- Estructura estricta (desde SOLICITUDES_ESTRICTAS_DESDE) ----------

const ESTRICTA = `*Atención en puerta* 🚪
*Semáforo:* Urgente 🔴
*Nombre:* Ana Prueba López
*Cargo:* Agente municipal
*Municipio:* San Pedro Ejemplo
*Teléfono:* 951 555 0101
*Tema:* Solicita apoyo con láminas
para su comunidad
*Estatus:* Nueva solicitud
*Notas (opcional):* Se canalizó a SEDAPAO.
Regresa el lunes.`;

test("estructura estricta: cuenta sólo con todas las etiquetas", () => {
    const parsed = parseEstricta(ESTRICTA);
    assert.ok(parsed);
    assert.equal(parsed.atencion, "En puerta");
    assert.equal(parsed.semaforo, "Urgente");
    assert.equal(parsed.nombre, "Ana Prueba López");
    assert.equal(parsed.cargo, "Agente municipal");
    assert.equal(parsed.municipio, "San Pedro Ejemplo");
    assert.deepEqual(parsed.telefonos, ["9515550101"]);
    assert.equal(parsed.tema, "Solicita apoyo con láminas para su comunidad");
    assert.equal(parsed.estatus, "Nueva solicitud");
    assert.equal(parsed.respuesta, "Se canalizó a SEDAPAO.\nRegresa el lunes.", "las notas");

    assert.equal(parseEstricta(ESTRICTA.replace("*Atención en puerta* 🚪", "Atención en: Telefónica"))?.atencion, "Telefónica");
    assert.equal(parseEstricta(ESTRICTA.replace("*Atención en puerta* 🚪", "*Atención Telefónica* ☎️"))?.atencion, "Telefónica", "el encabezado sin \"en\"");
    assert.ok(parseEstricta(ESTRICTA.split("\n*Notas")[0]!), "Notas es opcional");
    assert.ok(parseEstricta(ESTRICTA.replace("Teléfono", "Telefono")), "sin acento también");
    assert.equal(parseEstricta(ESTRICTA.replace("*Cargo:* Agente municipal", "Cargo:"))?.cargo, null, "un dato vacío cuenta, como incompleto");
    assert.ok(parseEstricta("Atención en: Telefónica Semáforo: Normal Nombre: Luis Prueba Cargo: Ciudadano Municipio: Tlacolula Teléfono: 9515550102 Tema: Pide información Estatus: Seguimiento"), "todo en un renglón");

    assert.equal(parseEstricta(ESTRICTA.replace("Teléfono", "Contacto")), null, "otra etiqueta no cuenta");
    assert.equal(parseEstricta(ESTRICTA.replace("*Estatus:* Nueva solicitud", "Nueva solicitud"))?.estatus, "Nueva solicitud", "el estatus va sin etiqueta");
    assert.equal(parseEstricta(ESTRICTA.replace("*Estatus:* Nueva solicitud\n", ""))?.estatus, null, "sin estatus cuenta, como incompleta");
    assert.equal(parseEstricta(ESTRICTA.split("\n").slice(1).join("\n")), null, "sin el tipo de atención no cuenta");
    assert.equal(parseEstricta(ESTRICTA.replace("*Atención en puerta* 🚪", "Atención en:")), null, "el tipo de atención no puede ir vacío");
    assert.equal(parseEstricta("Atención en puerta principal, sin novedades"), null);
    // Los del grupo que ya traen todas las etiquetas cuentan; los que no, no (p. ej. sin Semáforo o sin Cargo).
    assert.ok(parseEstricta(SOLICITUD_SAMPLES[0]!.text), "el formato del grupo con todas las etiquetas cuenta");
    for (const index of [1, 13, 16]) assert.equal(parseEstricta(SOLICITUD_SAMPLES[index]!.text), null, `le falta una etiqueta: ${index}`);
    for (const sample of ESTRUCTURA_SAMPLES) assert.ok(parseEstricta(sample.text), `debió reconocer: ${sample.text.slice(0, 50)}`);
});

test("estructura estricta: el estatus es el párrafo sin etiqueta que explica qué pasa", () => {
    // Como lo escriben en el grupo: viñetas, línea vacía y el estatus en negritas al final.
    const mensaje = `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Felipe Ejemplo Ruiz
• Teléfono: 9515550131
• Cargo: Ciudadano
• Municipio: San Pablo Prueba
• Tema: Solicita comunicarse con el departamento de donativos
respecto a un oficio que le enviaron

*Se le informó a la institución y comentó que en un momento se comunican con el ciudadano*`;
    const parsed = parseEstricta(mensaje);
    assert.ok(parsed);
    assert.equal(parsed.atencion, "Telefónica");
    assert.equal(parsed.tema, "Solicita comunicarse con el departamento de donativos respecto a un oficio que le enviaron");
    assert.equal(parsed.estatusTexto, "Se le informó a la institución y comentó que en un momento se comunican con el ciudadano");
    assert.equal(parsed.estatus, "Otro");
    assert.equal(parseEstricta(mensaje.replace("*Se le informó", "*Seguimiento: se le informó"))?.estatus, "Seguimiento");
    // Pegado al tema, sólo si empieza como estatus.
    assert.equal(parseEstricta(mensaje.replace("\n\n*Se le informó", "\nNueva solicitud, se le informó"))?.estatus, "Nueva solicitud");
    assert.equal(parseEstricta(`${mensaje}\n\nNotas: Volver a llamar el lunes`)?.respuesta, "Volver a llamar el lunes");
});

test("el historial conserva sus reglas; desde la fecha de corte sólo cuenta la estructura", async () => {
    const previous = config.solicitudesEstrictasDesde;
    config.solicitudesEstrictasDesde = "2026-06-01";
    try {
        const before = (await call("GET", "/solicitudes/stats")).body.totals.solicitudes;
        // Cuenta con las reglas anteriores, pero le falta una etiqueta de la estructura.
        const anterior = SOLICITUD_SAMPLES[16]!.text;
        await send(GROUP, anterior, new Date("2026-05-20T17:00:00Z"), "CORTE-ANTES");
        await send(GROUP, anterior, new Date("2026-06-02T17:00:00Z"), "CORTE-DESPUES-VIEJO");
        await send(GROUP, ESTRICTA, new Date("2026-06-03T17:00:00Z"), "CORTE-DESPUES-NUEVO");
        assert.equal((await call("GET", "/solicitudes/stats")).body.totals.solicitudes, before + 2, "antes: reglas anteriores; después: sólo la estructura");
        const nueva = (await call("GET", "/solicitudes?q=láminas")).body.items[0];
        assert.equal(nueva.respuesta, "Se canalizó a SEDAPAO.\nRegresa el lunes.");
        assert.deepEqual(nueva.faltantes, []);
    } finally {
        config.solicitudesEstrictasDesde = previous;
    }
});

// Al final: borra los grupos de todas las pruebas anteriores.
test("cambiar de teléfono puede borrar los grupos anteriores con sus mensajes y solicitudes", async () => {
    const { forgetGroups } = await import("../src/routes/whatsapp.ts");
    const { db } = await import("../src/db/database.ts");
    assert.ok((await call("GET", "/solicitudes/stats")).body.totals.solicitudes > 0);
    const result = forgetGroups();
    assert.ok(result.grupos > 0 && result.mensajes > 0 && result.solicitudes > 0);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM chats WHERE jid IS NOT NULL")!.n, 0);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM group_messages")!.n, 0);
    assert.equal((await call("GET", "/solicitudes/stats")).body.totals.solicitudes, 0);
    // Sin Evolution configurado, el botón avisa en lugar de fallar en silencio.
    assert.equal((await call("POST", "/whatsapp/reset", { borrarDatos: true })).status, 502);
});

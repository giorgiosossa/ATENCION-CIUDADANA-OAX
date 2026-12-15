/**
 * Mensajes de ejemplo con la forma en que un equipo real los escribe en su
 * grupo (viñetas, emojis, campos pegados…), para las pruebas del lector y la
 * demostración. Nombres, teléfonos y personas mencionadas son inventados. Incluye los que NO son solicitudes
 * (reportes de puerta, avisos, respuestas) porque también deben quedar fuera.
 */

export interface SampleMessage {
    sender: string;
    text: string;
}

/** Con la estructura que se exige desde SOLICITUDES_ESTRICTAS_DESDE. */
export const ESTRUCTURA_SAMPLES: SampleMessage[] = [
    {
        sender: "Capturista Ana",
        text: `*Atención en puerta* 🚪
*Semáforo:* 🟢 Normal
*Nombre:* Rosa Méndez Prueba
*Cargo:* Ciudadana
*Municipio:* Santa Cruz Xoxocotlán
*Teléfono:* 9515550141
*Tema:* Solicita información del programa de becas

*Nueva solicitud, se le dio el teléfono de la Secretaría de Bienestar*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en teléfono* ☎️
*Semáforo:* 🔴 Urgente
*Nombre:* Mario Ejemplo Cruz
*Cargo:* Agente municipal
*Municipio:* San Juan Prueba
*Teléfono:* 9515550142
*Tema:* Se quedó sin agua la comunidad desde hace una semana

*Se reportó a la Comisión Estatal del Agua; queda en espera de la pipa*`,
    },
    {
        sender: "Capturista Sara",
        text: `*Atención en gira* 🚐
*Semáforo:* 🟡 Media
*Nombre:* Comité de Padres de Familia de Prueba
*Cargo:* Presidenta del comité
*Municipio:* Villa de Ejemplo
*Teléfono:*
*Tema:* Piden mobiliario para la escuela primaria

*Seguimiento: se turnó a la Secretaría de Educación*

*Notas (opcional):* Volverán con el oficio sellado.`,
    },
];

export const SOLICITUD_SAMPLES: SampleMessage[] = [
    {
        sender: "Capturista Ana",
        text: `Atención Telefónica ☎️
Semáforo: normal 🟢

• Nombre: Lucía Ramírez Ortega
• Teléfono: 9515550101
• Cargo: Ciudadana
• Municipio: Cuilapam de Guerrero
• Tema: Solicita información de las tandas primavera

*Se otorgó el número la Secretaría de bienestar, tequio e inclusión*`,
    },
    {
        sender: "Capturista Sara",
        text: `*Atención en puerta* 🚪

Nombre: Tomás Herrera
Cargo: Presidente Municipal de Miahuatlán de Porfirio Díaz
Contacto: 9515550102

Tema: Tiene reunión con el gobernador, su cita es a la 01:00 pm, en el evento del municipio el día sábado 4:00 pm se le agendó la reunión para el día de hoy, con el fin de tratar asuntos políticos (no me comentó más detalles)`,
    },
    {
        sender: "Capturista Ana",
        text: `Atención Telefónica ☎️
Semáforo: normal 🟢

• Nombre: Patricia Ibarra Solís
• Teléfono: 9515550103
• Cargo: Ciudadana
• Municipio: Oaxaca de Juárez
• Tema: Solicita información en donde puede recoger su tarjeta margarita maza

*Se otorgó el número y dirección de secretaría de bienestar tequio e inclusión*`,
    },
    {
        sender: "Número del sistema",
        text: `*Atención en puerta* 🚪

Semáforo: Urgente🔴

Nombre: Esteban Morales Cruz
Cargo: Ciudadana
Municipio: San Martín Itunyoso, Tlaxiaco
Teléfono: 9515550104
Tema: Solicita apoyo para que el Secretario de Gobierno pueda asistir al municipio a hacer el nombramiento del Consejo Municipal de San Martín Itunyoso

*Nueva solicitud*`,
    },
    {
        sender: "Capturista Sara",
        text: `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Daniela Ríos
• Teléfono: 9515550105
• Cargo: Ciudadana
• Municipio: Miahuatlán de Porfirio Díaz
• Tema: Solicita información sobre si se puede apresurar su trámite de acta de nacimiento que solicitó en línea

*Se otorgó el número de registro civil*`,
    },
    {
        sender: "Capturista Ana",
        text: `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Verónica Isabel Lara  Medina
• Teléfono: 2875550106
• Cargo: Ciudadana
• Municipio: San Juan Bautista, Valle Nacional
• Tema: Solicita información del apoyo para mujeres artesanas

*Se otorgó el número de la Secretaría de desarrollo económico*`,
    },
    {
        sender: "Capturista Ana",
        text: `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Carmen Soto Soto
• Teléfono: 9515550107
• Cargo: Ciudadana
• Municipio: San Martín Mexicapam
• Tema: Solicita información dónde puede recoger su tarjeta de mercadito primavera

*Se otorgó el número de la Secretaría de bienestar tequio e inclusión*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en Puerta* 🚪

Semáforo: 🔴Urgente

• Nombre: Arturo de la Luz Prado
• Teléfono: 9955550108
• Cargo: ciudadano
• Municipio: Heroica Villa San Blas Atempa
• Tema: solicita apoyo economico para el tratamiento para su papá quien sufre de complicaciones cardiacas

*Nueva Solicitud*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en Puerta* 🚪

Semáforo: 🟢 Normal

Nombre: Ricardo Ismael Fuentes Navarro
Teléfono: 953 555 0109 / 953 555 0110
Cargo: Director de la Escuela Telesecundaria con clave 20DTV0000A
Municipio: San Bartolo Salinas, Santiago Tamazola.
Tema: Solicita material de aseo, deportivo y de oficina, bocina, bandera, asta y pintura para la escuela

Entrega: Héctor Salas Vidal NOTIFICADOR

*Nueva solicitud*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en Puerta* 🚪

Semáforo: 🟢 Normal

Nombre: Julián Espino
Teléfono: 449 555 0111
Cargo: Presidente Municipal
Municipio: San Mateo Nejapam.
Tema: Solicita la creación de un plantel de Educación Media Superior (Bachillerato).

Entrega: Héctor Salas Vidal NOTIFICADOR

*Nueva solicitud*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en Puerta* 🚪

Semáforo: 🟢 Normal

Nombre: Mauricio Delgado Rosas
Teléfono: 953 555 0112
Cargo: Director de la Escuela Telesecundaria con clave 20DTV0001B
Municipio: Agencia de Rancho Jesús, Huajuapan de León
Tema: Solicita mobiliario escolar y diez equipos de cómputo.

Entrega: Héctor Salas Vidal NOTIFICADOR

*Nueva solicitud*`,
    },
    {
        sender: "Capturista Luis",
        text: `*Atención en Puerta* 🚪

Semáforo: 🟢 Normal

Nombre: Ricardo Ismael Fuentes Navarro
Teléfono: 953 555 0109 / 953 555 0110
Cargo: Director de la Escuela Telesecundaria con clave 20DTV0000A
Municipio: San Bartolo Salinas, Santiago Tamazola.
Tema: Solicita techado para la cancha de usos múltiples de la escuela.

Entrega: Héctor Salas Vidal NOTIFICADOR

*Nueva solicitud*`,
    },
    {
        sender: "Número del sistema",
        text: `*Atención en Puerta* 🚪

Semáforo: 🟢 Normal

Nombre: Octavio Rentería Paz
Teléfono: (9515550113: notificadora Irene Castañeda)
Cargo: Presidente de Asociación de Charros La Paz
Municipio: Bajos la Chila, Mixtepec.
Tema: Solicita apoyo económico para la reparación de su pozo de agua, reparación de corrales con el fin de estar preparados para la feria anual de Santo Patrón San Isidro Labrador

Entrega: Irene Castañeda (9515550113)

*Nueva solicitud*`,
    },
    {
        sender: "Capturista Sara",
        text: `*Atención en Puerta* 🚪

Nombre: Sofía Peña Aguirre
Cargo: Ciudadana
Municipio: Oaxaca de Juárez
Contacto: 9515550114
Tema: Menciona que tiene cita con el Lic. Domínguez por un asunto personal, se encuentra en puerta principal`,
    },
    {
        sender: "Capturista Sara",
        text: `*Atención en Puerta* 🚪

Semáforo: Normal 🟢

Nombre: Graciela Montes Rivas
Teléfono: 9515550115
Cargo:  Ciudadana
Municipio: Oaxaca de Juárez
Tema: Copia de conocimiento para el gobernador, solicitud dirigida al Lic. Mario Ugalde Ruiz, Dirección de la administración del Agua, en la que solicita intervención para que se cite al C. Florencio Ávila Torres, a fin de que explique y justifique los motivos por los cuales se encuentra realizando trabajos de nivelación de un terreno ubicado en un arroyo, invadiendo el paso y la salida natural del agua

Entrega: Graciela Montes Rivas

*copia de conocimiento*`,
    },
    {
        sender: "Número del sistema",
        text: `*Atención en Puerta* 🚪

Semáforo: Normal 🟢

Nombre: Teresa Galindo Pardo
Teléfono: 9515550116
Cargo:  Ciudadana
Municipio: Oaxaca de Juárez
Tema: Solicita una mesa de atención y trabajo para poder ayudarla a ella y a sus compañeros del personal administrativo de Educación Básica del IEEPO ya que fueron víctimas de un fraude por parte de una supuesta fundación

*Nueva solicitud / se le generó cita con la Fiscalía, (la persona se encuentra en camino)*`,
    },
    {
        sender: "Capturista Ana",
        text: `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Alberto Quiroz Lemus
• Teléfono: 6645550117
• Cargo: Ciudadano
• Estado: Baja California
• Tema: Solicita el acta de nacimiento del C. Raúl Quiroz Santos, es su familiar y quiere apoyarlo, comenta que se ha comunicado a registro civil pero no le contestan

*Se informó al enlace de Registro civil, se pondrán en contacto con el ciudadano*`,
    },
    {
        sender: "Capturista Ana",
        text: `*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Lucía Ramírez Ortega
• Teléfono: 9515550101
• Cargo: Ciudadana
• Municipio: Cuilapam de Guerrero
• Tema: Llama de nuevo para saber si ya abrieron el registro de las tandas primavera

Estatus: Seguimiento
Atención: Se le confirmó que el registro abre la próxima semana`,
    },
];

/** Lo que también se escribe en el grupo y no es una solicitud. */
export const OTHER_SAMPLES: SampleMessage[] = [
    { sender: "Capturista Iván", text: "Reporte de puerta flores\nSe mantiene tranquilo" },
    { sender: "Número del sistema", text: "Atencion en puerta se mueve a Principal, despejado" },
    { sender: "Número del sistema", text: "Llegando a puerta principal una marcha de varias organizaciones" },
    { sender: "Directora", text: "Ok" },
    { sender: "Capturista Sara", text: "La persona sigue esperando @Coordinación" },
    {
        sender: "Capturista Luis",
        text: "Gerardo Vela, enlace distrital\n9515550118\nComenta que está buscando a la coordinadora\nLe trae unos documentos que ya tiene conocimiento.",
    },
    { sender: "Capturista Iván", text: "Reporte de puerta 🚪\nSe mantiene tranquilo y despejado en puerta principal" },
];

# Atención ciudadana por WhatsApp

Cuantifica las solicitudes de atención ciudadana que un equipo registra en un grupo de WhatsApp. La app lee cada mensaje del grupo, reconoce los que tienen la forma de una solicitud (tipo de atención, semáforo, nombre, cargo, municipio, teléfono, tema, estatus…) y arma un tablero con filtros, cifras, la tabla de solicitudes y su evolución por mes. Los mensajes que no son solicitudes (reportes de puerta, avisos, saludos) no se cuentan.

Funciona con tu propio número: se enlaza escaneando un QR, como WhatsApp Web, mediante [Evolution API](https://github.com/EvolutionAPI/evolution-api) corriendo en Docker. Los datos se quedan en tu computadora o servidor (SQLite en `backend/data/`); no se suben a ningún lado.

## Puesta en marcha rápida (tu computadora)

Necesitas [Node.js 24](https://nodejs.org) y [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/giorgiosossa/ATENCION-CIUDADANA-OAX.git
cd ATENCION-CIUDADANA-OAX
npm run install:all
cp .env.example .env
```

En `.env`:

- Cambia `EVOLUTION_API_KEY` y `POSTGRES_PASSWORD` por valores largos inventados (`openssl rand -hex 24`).
- Pon `SERVER_IP=127.0.0.1`.
- Descomenta el bloque "Sólo para desarrollo sin Docker" (`EVOLUTION_API_URL`, `WEBHOOK_BASE_URL` y `DATA_DIR`).

Luego:

```bash
docker compose up -d evolution postgres redis    # WhatsApp (Evolution API) y sus bases
npm --prefix frontend run build                  # compila la interfaz
npm --prefix backend run create:admin -- admin "Tu nombre"   # crea el primer administrador
npm --prefix backend run dev                     # la app en http://localhost:3000
```

`create:admin` sin contraseña al final genera una y la guarda en `backend/data/primer-admin.txt`. Entra con usuario `admin` y esa contraseña, cámbiala en **Mi cuenta** y borra el archivo.

## Primeros pasos en la app

1. **Enlazar WhatsApp.** En **WhatsApp**, pulsa **Conectar** y escanea el QR desde tu teléfono (WhatsApp, Dispositivos vinculados).
2. **Elegir el grupo.** En **Tablero, Grupo**: trae tus grupos, elige el que quieres cuantificar (uno a la vez) y pulsa **Importar historial** para traer los mensajes anteriores. WhatsApp manda el historial poco a poco al enlazar: si ves pocos, espera unos minutos e importa otra vez; no se duplica nada.
3. **Listo.** Desde ese momento cada mensaje del grupo entra en tiempo real y el tablero se actualiza solo.

Para que los mensajes entren en vivo, deben estar encendidos la computadora, Docker y la app. Lo que llegue mientras algo esté apagado se trae solo al volver a encender la app o al reconectarse WhatsApp.

## Qué cuenta como solicitud

Desde el **15 de diciembre de 2026** (`SOLICITUDES_ESTRICTAS_DESDE`), un mensaje sólo cuenta si trae esta estructura:

```
*Atención Telefónica* ☎️
Semáforo: normal 🟢

• Nombre: Lucía Ramírez Ortega
• Teléfono: 951 555 0101
• Cargo: Ciudadana
• Municipio: Cuilapam de Guerrero
• Tema: Solicita información de un programa social

*Se le dio el número de la dependencia y queda en espera de su llamada*

Notas (opcional): Volver a llamar el lunes
```

- El primer renglón es el tipo de atención: "Atención en puerta", "Atención Telefónica", "Atención en gira"… (también vale "Atención en: puerta"). No puede ir vacío.
- Semáforo, Nombre, Cargo, Municipio, Teléfono y Tema tienen que venir **todos, con su etiqueta**, en cualquier orden. Si falta uno, o se usa otra etiqueta ("Contacto" en vez de "Teléfono"), el mensaje no cuenta.
- **El estatus va sin etiqueta**: es el párrafo, después de una línea vacía, que explica qué pasa con el tema en ese momento. También vale un renglón que empiece con "Nueva solicitud" o "Seguimiento", o con "Estatus:". Se guarda completo (se ve en el detalle y en el Excel, columna "Detalle del estatus") y se clasifica para el tablero: Nueva solicitud, Seguimiento, Atendida u Otro. Si no viene, la solicitud cuenta como incompleta.
- Un dato puede ir vacío ("Cargo:" sin nada): la solicitud cuenta y aparece como incompleta, con "(no se registró)".
- **Notas** es opcional, con su etiqueta, y puede ocupar varios renglones.
- Se perdonan la forma: negritas, viñetas, emojis, acentos, mayúsculas y varios datos en un mismo renglón.
- Las respuestas que citan una solicitud siguen siendo actualizaciones de ella.

Los mensajes **anteriores a esa fecha** se siguen contando con las reglas de antes (`backend/src/solicitudes/anterior.ts`, congelado), para conservar el historial: encabezado "Atención en …" con algo debajo, o el tipo de atención con etiqueta y dos datos más, u otro encabezado con Nombre, Municipio y Tema.

## Actualizaciones de una solicitud

Si alguien del grupo **responde** (citándolo) al mensaje de una solicitud, o a otra actualización de ella, esa respuesta se agrega a la solicitud como **actualización** y nunca cuenta como solicitud nueva. En la tabla se ve "↻ 2 actualizaciones" y, al abrir la solicitud, la lista con fecha, quién respondió y el texto. Sólo se detecta cuando se usa **Responder** en WhatsApp.

Si alguien **edita** su mensaje en WhatsApp, la solicitud se corrige; si deja de tener la forma, sale del tablero.

## Tablero

Filtros (periodo, búsqueda, atención, semáforo, estatus, tema, cargo, quién registró, teléfono), cifras (solicitudes, nuevas, seguimientos, urgentes, personas, municipios, con actualizaciones, datos incompletos), la tabla de solicitudes con su detalle, solicitudes por mes y desgloses por tipo de atención, semáforo, estatus, tema, municipio, cargo, día de la semana, quién registra y datos que faltan. Tocar un renglón de un desglose filtra todo; los filtros viven en la URL y lo filtrado se descarga en CSV para Excel.

## Demostración sin WhatsApp

```bash
npm run install:all
npm run demo:seed     # crea data-demo/ con un grupo y solicitudes inventadas
npm run demo          # http://localhost:3000, usuario admin, contraseña demo1234
```

Todos los nombres y teléfonos de la demo y de las pruebas son inventados. `DEMO_MODE` no debe usarse con datos reales.

## Publicar en Cloudflare (plan gratuito)

La app se puede publicar en Cloudflare Workers sin pagar y sin servidor propio. Evolution API **no** va en Cloudflare: necesitas un servidor de Evolution aparte (con HTTPS) y aquí sólo se ponen su dirección y su clave.

Cómo queda:

- El frontend lo sirve Cloudflare como archivos estáticos.
- `/api/*` lo atiende un Worker que pasa todo a un único **Durable Object** con SQLite: ahí vive la base (usuarios, mensajes y solicitudes). Es la misma app de Express que corre en una computadora (`backend/src/cloudflare/worker.ts`).
- Evolution avisa de cada mensaje al webhook `https://<tu-app>.workers.dev/api/webhook/evolution?token=…`, que la app configura sola al abrir la página de WhatsApp.
- Cada 30 minutos, y a los 20 s, ~2 min y ~6 min de reconectarse WhatsApp, la app revisa el grupo por si algún aviso se perdió. El botón **Actualizar** del tablero hace lo mismo a mano.
- En Cloudflare el webhook no pide fotos ni videos: sólo cuenta el texto.

Pasos (desde la carpeta del proyecto):

1. Crea una cuenta gratuita en [Cloudflare](https://dash.cloudflare.com/sign-up) e inicia sesión en la terminal:
   ```bash
   npm --prefix backend exec wrangler login
   ```
2. Copia `.env.cloudflare.example` como `.env.cloudflare` y llena la dirección y la clave de tu Evolution, el nombre de la instancia y la contraseña del primer administrador (6 caracteres o más). Ese archivo no se sube a GitHub.
3. Publica la app y sube las credenciales:
   ```bash
   npm --prefix backend run cf:deploy
   ```
   ```bash
   npm --prefix backend run cf:secrets
   ```
   La primera vez Cloudflare pide elegir un subdominio `workers.dev`. Al final muestra la dirección de la app.
4. Entra con el usuario y contraseña de `.env.cloudflare`, ve a **WhatsApp**, enlaza el teléfono con el QR y elige el grupo.

Para cambiar algo después: `cf:deploy` publica el código nuevo y `cf:secrets` vuelve a subir las credenciales. `npm --prefix backend run cf:logs` muestra el registro en vivo y `npm --prefix backend run cf:dev` corre la versión de Cloudflare en tu computadora.

Límites del plan gratuito que importan aquí: 100 000 peticiones al día, 100 000 filas escritas al día y 5 GB de datos. Un grupo con cientos de mensajes al día queda muy por debajo. La base vive en tu cuenta de Cloudflare: los datos de tu computadora no se copian solos.

## Instalación en un servidor

`docker compose up -d --build` levanta la app, Evolution API, Postgres, Redis y Caddy (HTTPS en la red local). El paso a paso, los respaldos y el certificado para instalarla como app en el teléfono están más abajo, en el anexo ([Instalación en el servidor](#instalación-en-el-servidor-ubuntu)). El primer administrador se crea con:

```bash
docker compose exec app node dist/scripts/createAdmin.js admin "Nombre de la persona"
```

## Desarrollo

```bash
npm test                     # pruebas del backend (lector, webhook, filtros, actualizaciones)
npm run dev:front            # interfaz con recarga en vivo en http://localhost:5173
```

El código de atención ciudadana vive en `backend/src/solicitudes/` (lector, guardado, cifras y recuperación del historial), `backend/src/routes/solicitudes.ts` y `frontend/src/pages/Solicitudes.tsx`.

---

# Anexo: plantilla original (bitácora de incidencias)

Esta app se construyó sobre una bitácora de incidencias por WhatsApp. Su interfaz se retiró, pero el backend conserva ese módulo (bandeja, incidencias, áreas, tareas, IA). Lo que sigue documenta esa base y la instalación en servidor.

## Cómo funciona

1. **Entrada.** Evolution API (self-hosted) mantiene la sesión de WhatsApp del número del sistema y manda cada mensaje de grupo al backend por webhook. Sólo se registran los grupos marcados como monitoreados.
2. **Reportes.** Lo que una persona manda de corrido al mismo grupo (fotos y luego el texto, o varias fotos con texto) se junta en un solo reporte. La ventana es de 3 minutos y se cambia en los ajustes del área.
3. **Bandeja.** El administrador ve cada reporte con sus fotos, videos y audios, y decide:
   - **Aprobar:** se crea la incidencia con el siguiente folio y, en el mismo paso, sus tareas.
   - **Rechazar:** no era una incidencia. Se puede recuperar durante 30 días; después se borra con sus archivos.
   - **Unir:** es el mismo reporte que ya llegó a otro grupo. Se agrega a la incidencia existente sin gastar otro folio.
   - **Separar:** eran dos incidencias en mensajes seguidos.
   - **Juntar:** lo contrario, varios reportes del mismo grupo que son una sola incidencia.
4. **Tareas.** Cada supervisora ve sólo las suyas y registra a quién atendió y en qué fecha, igual que las dos últimas columnas del Excel. Cuando todas las tareas de una incidencia están realizadas, la incidencia queda atendida.
   - **Personas atendidas:** a quién se capacitó o retroalimentó se escribe un nombre por ficha, con sugerencias de quienes ya se han atendido en el área. Así Indicadores y el asistente pueden decir a quién se le da seguimiento más seguido. Los equipos ("Personal de ruta") se cuentan aparte de las personas. En **Configuración, Catálogos, Personas atendidas** se corrigen nombres, se unen duplicados y se oculta lo que no es una persona. Lo capturado antes como texto libre se enlaza solo cuando se reconocen nombres; las frases se quedan como texto (`backend/src/subjects.ts`).
   - **Indicadores:** las supervisoras también los ven, con sólo sus tareas y las incidencias de ellas.
5. **Avisos.** Tarea nueva, tareas atrasadas (un aviso al día, a partir de las 8:00), reportes por revisar y WhatsApp desconectado. Aparecen en la campana y, si el dispositivo lo permite, como notificación push.

Sin IA configurada, el sistema todavía propone lo siguiente, y el administrador lo corrige antes de aprobar:

| Dato | De dónde sale |
|---|---|
| Descripción | Los textos del reporte, con las "letras bonitas" de WhatsApp convertidas a letras normales |
| Reportó | La firma del mensaje ("Atte Paulina"); si no hay, el nombre del WhatsApp sin emojis; si no, N/A |
| Cliente | Clientes del catálogo mencionados en el texto, con o sin "Hotel" |
| Posible duplicado | Misma foto (byte por byte) o texto muy parecido en las últimas 48 horas |

## Áreas

Un área funciona como un tenant, parecido a un global scope de Laravel: cada consulta pasa por `backend/src/scope.ts`, que valida contra la sesión a qué áreas tiene acceso el usuario.

| De toda la app | De cada área |
|---|---|
| Usuarios, conexión de WhatsApp, clientes | Categorías, acciones, departamentos, ajustes, grupos de WhatsApp, bandeja, incidencias, tareas, apelaciones, folios |

- Todo usuario tiene una o varias áreas. Con una entra directo; con varias elige al entrar y cambia desde el encabezado.
- **Supervisor:** ve sus tareas y las incidencias de esas tareas, dentro de sus áreas.
- **Administrador:** administra las áreas que tiene asignadas. Si las tiene todas de forma explícita, también ve "Todas las áreas", que es sólo de consulta.
- **Súper administrador** (`is_super_admin`): además administra personas, áreas, WhatsApp, clientes y a qué área pertenece cada grupo. Un grupo sin área no entra a ninguna bandeja.
- El folio corre por área y lleva su prefijo (`LAV-0301`, `TIN-0001`).

## Inteligencia artificial

Cuando un reporte deja de recibir mensajes, la IA llena la incidencia y recomienda sus tareas. El administrador aprueba o edita; la IA nunca crea, aprueba ni rechaza nada sola. Lo que devuelve se valida contra el catálogo del área.

```
backend/src/ai/
  ports.ts        IncidentGenerator, TaskGenerator, AssistantModel: lo único que conoce la app
  prompts.ts      Instrucciones y formatos de salida, iguales para cualquier proveedor
  drafts.ts       Cuándo y con qué datos se genera la propuesta
  assistant/      El chat y sus herramientas
  infra/          Proveedores
```

**Para agregar DeepSeek:** crear `ai/infra/deepseek.ts` con un `ChatCompletionsProvider` (su `baseURL`, llave, modelos, `structuredOutput` y `supportsImages`), agregar su `case` en `ai/infra/index.ts` y poner `AI_PROVIDER=deepseek`. Nada fuera de `infra/` cambia.

Los mensajes y hasta 4 fotos por reporte se envían al proveedor configurado. Los teléfonos no.

**Asistente:** chat para preguntar por incidencias, tareas, seguimiento y cuentas. Sus herramientas (`ai/assistant/tools.ts`) son de sólo lectura, el modelo nunca escribe SQL, y el alcance sale de la sesión: no puede consultar otra área ni las tareas de otra persona aunque se lo pidan.

**Gráficas y tablas:** cuando ayuda a entender la respuesta, el asistente muestra rankings, comparaciones entre periodos, tendencias, avance por responsable y tablas comparativas (`ai/assistant/visuals.ts`). El modelo sólo elige qué mostrar; las cifras las calcula el servidor con las mismas consultas de la app y dentro del alcance de quien pregunta. Quedan guardadas con la conversación, como foto de los datos de ese momento.

**Siguiente pregunta:** al terminar de responder, el asistente ofrece una consulta para profundizar; se acepta tocándola o respondiendo "sí". La elige viendo lo que acaba de mostrar, lo ya preguntado y las señales actuales de la operación, y el servidor valida que no repita, no proponga acciones y no use cifras ajenas a los datos (`ai/assistant/followUps.ts`).

**Dictado:** el micrófono del asistente graba, transcribe y deja el texto en la caja para revisarlo antes de enviar. El audio no se guarda; pasa sólo por el proveedor (`SpeechTranscriber` en `ai/ports.ts`). Grabar en vivo requiere HTTPS o `localhost`; entrando por `http://IP`, el botón abre la grabadora o el selector de archivos del dispositivo. Si un proveedor no transcribe audio, el micrófono no aparece.

## Apelaciones y correcciones

En cada tarea pendiente el supervisor puede:

- **Apelar:** "no es de mi supervisión". El administrador reasigna o rechaza con motivo. No se puede volver a apelar.
- **Corregir:** elige qué campo está mal (acción, qué debe hacer, responsable o fecha) y explica por qué. El administrador aplica la corrección o la rechaza.

Ambas llegan a la bandeja **Apelaciones** de los administradores del área. Mientras esperan, el plazo se pausa: la tarea no cuenta como atrasada y no se puede cerrar.

## Estructura

```
backend/    API en TypeScript 7 sobre Node 24 (Express 5, SQLite integrado en Node)
frontend/   PWA en React 19 + Vite 8, con el lenguaje visual de iOS (hojas de Vaul, avisos de Sonner, iconos de Lucide, animaciones del chat con Motion)
docker-compose.yml   app + Caddy (HTTPS local) + Evolution API + Postgres + Redis
```

La base de datos y los archivos viven en `data/` (`bitacora.db` y `media/`). Respaldar esa carpeta respalda todo.

## Instalación en el servidor (Ubuntu)

**Paso a paso en [`deploy/RUNBOOK.md`](deploy/RUNBOOK.md).** En corto, desde tu computadora:

```bash
./deploy/publicar.sh usuario@IP-DEL-SERVIDOR
```

Copia el proyecto por SSH a `/opt/bitacora` y corre `deploy/instalar.sh`, que instala Docker si falta, genera el `.env`, levanta los servicios con HTTPS local, crea el primer súper administrador y programa el respaldo diario (`deploy/respaldar.sh`, `deploy/restaurar.sh`). Se puede volver a correr para actualizar.

Lo que sigue es el detalle manual de lo mismo.

Requiere Docker con el plugin de Compose.

```bash
cp .env.example .env        # editar SERVER_IP, EVOLUTION_API_KEY y POSTGRES_PASSWORD
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d --build
```

Crear el primer súper administrador, con todas las áreas (sin contraseña al final, genera una y la muestra):

```bash
docker compose exec app node dist/scripts/createAdmin.js admin "Nombre de la persona"
```

Cargar la bitácora de Excel. Se puede repetir: los folios que ya existen se saltan, así que sirve para traer lo capturado hasta el día del arranque.

```bash
cp "/ruta/Bitacora.xlsx" data/bitacora.xlsx
docker compose exec app node dist/scripts/importExcel.js /data/bitacora.xlsx LAV
```

El último dato es el prefijo del área donde se carga; la primera área se llama Lavandería (`LAV`) y se puede renombrar.

El importador crea a las supervisoras que aparecen como responsables y muestra una sola vez sus contraseñas temporales.

### Enlazar WhatsApp

1. Entrar como administrador a **Configuración, WhatsApp** y pulsar **Enlazar teléfono**.
2. Escanear el QR con el teléfono del sistema (WhatsApp, Dispositivos vinculados).
3. Pulsar **Buscar grupos**, asignar cada grupo a su área y activarlo. El número debe estar dentro de cada grupo.

Los grupos que vienen del Excel se enlazan solos con el grupo real si se llaman igual (sin contar "LavIns"); los demás se unen a mano en esa misma pantalla.

### HTTPS, instalación como app y notificaciones push

Los navegadores sólo permiten instalar la app y recibir push sobre HTTPS. Caddy genera un certificado para la IP del servidor firmado por su propia autoridad, y cada dispositivo debe confiar en ella una vez:

1. Desde el dispositivo, abrir `http://IP-DEL-SERVIDOR/certificado.crt` y descargarlo.
2. Instalarlo como autoridad de confianza:
   - **Android:** Ajustes, Seguridad, Cifrado y credenciales, Instalar un certificado, Certificado de CA.
   - **iPhone:** instalar el perfil descargado y luego activarlo en Ajustes, General, Información, Configuración de confianza de certificados.
   - **Windows:** doble clic, Instalar certificado, Entidades de certificación raíz de confianza.
3. Abrir `https://IP-DEL-SERVIDOR`, entrar y, en **Mi cuenta**, activar las notificaciones. En iPhone hay que agregar primero la app a la pantalla de inicio.

Sin este paso la bitácora funciona igual por HTTPS (con la advertencia del navegador), pero sin instalación ni push; los avisos siguen apareciendo en la campana. El push lo entregan los servicios de Google, Mozilla y Apple sin costo: el servidor necesita salida a internet y el dispositivo también.

## Demostración

Levanta la bitácora con datos de ejemplo y WhatsApp simulado, sin Evolution ni teléfono:

```bash
npm run install:all
npm run demo:seed -- "/ruta/Bitacora.xlsx"   # el Excel es opcional; borra y recrea data-demo/
npm run demo                                  # compila y sirve en http://localhost:3000
```

Usuarios, todos con contraseña `demo1234`: `admin` (súper admin, todas las áreas), `laura` y `sol` (supervisión en Lavandería), `admin.tin` (admin de Tintorería) y `marisol` (supervisión en Tintorería).

En la bandeja aparece el botón **Simular reporte**: hace llegar un reporte de ejemplo por el mismo camino que un mensaje real (agrupado, sugerencias, duplicados y avisos en vivo). Las fotos están en `demo/fotos/`.

Las categorías y prioridades de las incidencias importadas se asignan en la demo con reglas de palabras clave, sólo para que los indicadores tengan qué mostrar. `DEMO_MODE` no debe usarse con la base de operación.

## Desarrollo

```bash
npm run install:all
cp .env.example .env                      # descomentar el bloque "Sólo para desarrollo"
npm --prefix backend run create:admin -- admin "Admin" una-contraseña
npm run dev:back                          # API en http://localhost:3000
npm run dev:front                         # app en http://localhost:5173
npm test                                  # pruebas del backend
```

Las pruebas simulan el webhook de Evolution y recorren el flujo completo con una base en memoria: agrupado de mensajes, aprobación, folios, duplicados, tareas, permisos e indicadores.

## Decisiones

- **SQLite en lugar de un servidor de base de datos.** Un solo servidor local y pocas personas usándolo. Es un archivo, el respaldo es copiar una carpeta, y al ser síncrono garantiza que dos aprobaciones simultáneas no obtengan el mismo folio.
- **Cancelar en lugar de borrar.** Una incidencia aprobada por error se cancela: conserva su folio y sale de indicadores y bandejas. Así el consecutivo no tiene huecos sin explicación.
- **Historial.** Cada incidencia guarda quién la aprobó, editó, asignó y atendió.
- **El webhook lleva un secreto en la URL.** Se genera solo la primera vez y se guarda en la base.
- **Sin modo sin conexión.** La app instalada siempre lee del servidor; una copia vieja en el teléfono sólo confundiría.

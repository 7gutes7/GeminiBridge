# Prompts iOS Fase 1 - Next Bridge

Para pegar en Antigravity IDE con el modelo "Orchestrator (Gemini 4 Neon High)". Orden obligatorio: Prompt 1, luego 2, luego 3. Haz commit y push tú mismo después de cada uno (rama feature/ios-bridge).

## Prompt 1

```
PROYECTO: Next Bridge (carpeta mac-remote-ai). Node ESM + Express (server/), React 19 + Vite (client/).
TAREA: hacer que las ejecuciones del agente sobrevivan al bloqueo del iPhone y sean reanudables. Hoy, cuando el iPhone se bloquea, el navegador cierra el stream SSE y server/index.js llama orchestrator.requestStop(), matando la tarea. Debe seguir corriendo en el servidor y el cliente debe poder reconectarse.

REGLAS COMUNES (obligatorias)
- Rama de trabajo: feature/ios-bridge (ya creada). NO ejecutes git commit, push, checkout, reset ni stash. El usuario hace commit y push.
- NO cambies config/policy.json, la autenticacion por PIN existente, ni los nombres de eventos SSE existentes: thinking, action, policy, result, verify, screenshot, confirm, stopped, final, error. El tipo va en el campo `type` del JSON; formato de cada evento: `data: <json>\n\n`.
- NO agregues dependencias. NO reestructures archivos que no se mencionan. NO toques .env (solo .env.example si hiciera falta; en esta tarea no hace falta).
- Pruebas con node:test en server/tests/<nombre>.test.js. `npm test` (= node --test "server/tests/*.test.js") y `npm run build` deben pasar.
- Agrega una entrada fechada en BITACORA.md en la raiz (creala si no existe) describiendo lo hecho.
- Si algo del codigo no coincide con lo descrito aqui, DETENTE y reporta la discrepancia en vez de improvisar.

CONTEXTO DEL CODIGO ACTUAL (verificalo antes de editar)
- server/index.js: L61 `app.use('/api', requireSession);` (/api/login y /api/auth/config son publicas, L57-58). POST /api/agent/run en L269-323: responde 409 si `orchestrator.isBusy(req.sessionId)`; abre SSE (text/event-stream), ping `: ping\n\n` cada 15 s; `res.on('close')` en L294-300 llama `orchestrator.requestStop(req.sessionId)`; la funcion `emit` (L302-306) escribe `data: JSON\n\n`; L309 `await orchestrator.run(req.sessionId, message, emit)`. POST /api/agent/stop L329-333 llama `requestStop(sessionId,{global})`. POST /api/confirm L416-466: `consumePendingAction(actionId, req.sessionId)` (404 si no existe/expiro); si origin==='chat' llama `geminiAgent.resumeAfterConfirmation(...)` y responde JSON (no stream).
- server/agent/orchestrator.js: `export async function run(sessionId, userMessage, emit)` (L715); `export async function resumeAfterConfirmation(sessionId, actionId, approved, emit)` (L805); `shouldStop(sessionId)` L98; `requestStop` L44; `isBusy` L86; Map `sessions` L59 con {history, busy, pendingTurn, lastSnapshot}. Al pedir confirmacion guarda `session.pendingTurn` (L483) y emite `{type:'confirm', tool, reason, pendingConfirmation, text}` (~L513) sin evento final.
- server/session.js: Map en memoria; el token de la cookie `mra_session` ES el sessionId; TTL 12 h.
- Cliente: client/src/hooks/useRemoteApi.js. `sendMessage` (L331) hace fetch a /api/agent/run con AbortController (`chatAbortRef`) y timeout 185000; lee con res.body.getReader() + TextDecoder (L405); `handleSseEvent` (L409) maneja confirm->setPendingConfirmation, final, stopped, error; `stop` L299; `confirmAction(actionId, approved)` L593 -> /api/confirm.
- Limites de policy: maxSeconds 180 (full: 300), maxActions 15/35. Siguen aplicando sin cambios.

IMPLEMENTACION OBLIGATORIA

1) Crear server/runs.js (ESM, sin dependencias externas, usa `import crypto from 'node:crypto'`). Exporta exactamente:
- `createRun(sessionId, message)` -> devuelve runId (crypto.randomUUID()). Cada run es {runId, sessionId, message, status, events: [], nextSeq: 1, createdAt, finishedAt: null, listeners: new Set()}. status valido: 'running' | 'waiting_confirm' | 'done' | 'stopped' | 'error'. Estado inicial 'running'.
- `appendEvent(runId, event)` -> asigna `seq = run.nextSeq++`, construye `{...event, runId, seq}`, lo guarda en run.events y llama a cada listener con ese evento (try/catch por listener). Buffer maximo 300 eventos: si se excede, descarta los mas viejos (shift). Para eventos con type 'screenshot': en el buffer guarda una copia SIN campos con datos inline (elimina cualquier campo base64/inlineData/data/image/dataUrl o similar; conserva solo referencia/id de captura y metadatos). A los listeners en vivo entrega el evento ORIGINAL completo (con datos inline si los trae). Antes de implementar, inspecciona como orchestrator.js construye el evento screenshot y usa los nombres de campo reales; si no puedes identificar el campo inline, DETENTE y reporta.
- Actualizacion de status dentro de appendEvent: type 'confirm' -> 'waiting_confirm'; 'final' -> 'done'; 'stopped' -> 'stopped'; 'error' -> 'error'; cualquier otro evento mientras status==='waiting_confirm' -> 'running'. Al pasar a done/stopped/error fija finishedAt = Date.now().
- `getActiveRun(sessionId)` -> el run mas reciente de esa sesion con status 'running' o 'waiting_confirm', o null.
- `getRun(runId)` -> run o undefined.
- `subscribe(runId, fn)` -> agrega fn a run.listeners y devuelve funcion unsubscribe.
- `isTerminal(status)` -> true para done/stopped/error.
- Limpieza: setInterval cada 60 s con `.unref()` que borra runs terminados con finishedAt anterior a 30 min. Exporta tambien `_cleanupNow(now = Date.now())` para pruebas.

2) Modificar POST /api/agent/run en server/index.js:
- Mantener validacion de mensaje existente y el 409 si `orchestrator.isBusy(req.sessionId)`.
- Crear run con createRun. Abrir SSE con las mismas cabeceras actuales y el mismo ping de 15 s. Enviar primero `data: {"type":"run","runId":"..."}\n\n` (el evento 'run' NO pasa por appendEvent y NO tiene seq).
- Suscribirse con subscribe(runId, ev => res.write(`data: ${JSON.stringify(ev)}\n\n`)).
- Lanzar `orchestrator.run(req.sessionId, message, ev => appendEvent(runId, ev))` SIN await atado a la respuesta HTTP: `.catch(err => appendEvent(runId, {type:'error', message: <mensaje corto del error>}))`. Usa el mismo nombre de campo de texto que usan hoy los eventos error del orquestador.
- `res.on('close')` YA NO llama requestStop: solo hace unsubscribe y clearInterval del ping.
- Si el stream termina por evento terminal (final/stopped/error), cierra la respuesta con res.end().

3) Nuevo GET /api/agent/runs/active (detras de requireSession, ya cubierto por L61): responde `{run: {runId, status, lastSeq} | null}` donde lastSeq = run.nextSeq - 1. Usa getActiveRun(req.sessionId).

4) Nuevo GET /api/agent/runs/:runId/events?after=<seq>: SSE. Valida que el run exista y run.sessionId === req.sessionId; si no, 404 JSON `{error:'Run no encontrado'}`. `after` = parseInt, default 0. Reenvia del buffer los eventos con seq > after, luego se suscribe para eventos en vivo (suscribete ANTES de reenviar el buffer y descarta duplicados por seq para no perder eventos). Ping 15 s. Si el run ya esta en estado terminal despues de reenviar el buffer, o llega un evento terminal (final/stopped/error), res.end(). `res.on('close')` solo desuscribe y limpia el ping. NUNCA llama requestStop.

5) POST /api/confirm con origin 'chat': si getActiveRun(req.sessionId) existe, pasa a `geminiAgent.resumeAfterConfirmation(...)` un emit = `ev => appendEvent(run.runId, ev)` y responde `{ok:true, runId}` sin esperar el stream (la reanudacion corre en segundo plano con catch que agrega evento error al run). Si NO hay run activo, conserva el comportamiento actual intacto. No cambies el flujo de origin distinto de 'chat'.

6) /api/agent/stop sigue siendo la UNICA forma de detener una tarea. No agregues otras vias de parada.

7) Cliente client/src/hooks/useRemoteApi.js:
- Al recibir `{type:'run'}` guarda en localStorage clave `nb_run` el JSON `{runId, lastSeq: 0}`. Por cada evento con `seq` actualiza lastSeq en `nb_run`.
- Mantener un ref `lastSeqRef`; ignorar cualquier evento con seq <= lastSeqRef.current (evita duplicados).
- Quitar el timeout de 185000 del stream de /api/agent/run (o subirlo a 600000). No dejes ningun otro timeout que aborte la lectura.
- Crear funcion `resumeRun()`: lee `nb_run`; si no existe, no hace nada; llama GET /api/agent/runs/active; si devuelve run con el mismo runId, abre fetch a `/api/agent/runs/${runId}/events?after=${lastSeq}` y procesa con el MISMO `handleSseEvent` y el mismo lector (reutiliza la logica de lectura de stream de sendMessage extrayendola a una funcion interna; no dupliques). Si run es null o distinto, limpia `nb_run` y consulta una vez `/events` solo si el runId guardado aun existe (si responde 404, limpia).
- Llamar resumeRun() en: montaje del hook (useEffect), evento `visibilitychange` cuando document.visibilityState==='visible', y evento `online` de window. Evitar reconexiones concurrentes con un ref `resumingRef`.
- En evento terminal (final/stopped/error) borra `nb_run` de localStorage.
- Ocultar la pestana/abortar el fetch NO debe detener la tarea: no llames a /api/agent/stop en ningun handler de visibilidad ni en el abort por reconexion.
- No cambies la UI ni ConfirmModal.

8) Pruebas server/tests/runs.test.js (node:test + node:assert/strict), cubriendo: seq incremental desde 1; buffer maximo 300 (agregar 350, quedan 300 y el primero tiene seq 51); replay con "after" (filtrar events por seq > N); evento screenshot con campo inline: el buffer NO lo contiene pero el listener en vivo SI lo recibio; limpieza (_cleanupNow con tiempo futuro borra un run terminado y no uno activo); aislamiento por sessionId (getActiveRun('A') no devuelve runs de 'B'); transiciones de status (confirm->waiting_confirm, final->done).

CRITERIOS DE ACEPTACION VERIFICABLES
- `npm test` y `npm run build` pasan.
- `grep -n "requestStop" server/index.js` ya NO aparece dentro de ningun `res.on('close'` (solo en /api/agent/stop).
- GET /api/agent/runs/active sin run activo devuelve {"run":null}.
- Manual: iniciar tarea desde el iPhone, bloquear pantalla 30 s, desbloquear -> la tarea siguio y la UI muestra los pasos faltantes sin duplicados.

NO HAGAS
- NO inventes nuevos nombres de evento ni cambies los existentes (el evento `run` es el unico nuevo y solo viaja por el POST inicial).
- NO uses WebSockets, Redis, bases de datos ni archivos para los runs: solo memoria.
- NO agregues dependencias, NO modifiques policy.json, auth.js, session.js ni el PIN.
- NO guardes base64/inlineData de capturas en el buffer de eventos.
- NO elimines el 409 por busy ni los limites maxSeconds/maxActions.
- NO refactorices orchestrator.js salvo que sea imprescindible; si lo es, DETENTE y reporta antes.
- NO ejecutes comandos git. NO toques .env.
- NO rediseñes la UI ni agregues componentes.

AL TERMINAR, entrega un resumen final con EXACTAMENTE estas secciones: (1) archivos tocados (lista de rutas), (2) endpoints nuevos, (3) variables .env nuevas (di "ninguna" si es el caso), (4) resultado de `npm test` (salida resumida: pass/fail/total), (5) resultado de `npm run build`, (6) discrepancias encontradas respecto a este prompt.
```

## Prompt 2

```
PROYECTO: Next Bridge (carpeta mac-remote-ai). Node ESM + Express (server/), React 19 + Vite (client/).
TAREA: notificaciones push (Web Push, iOS PWA) para aprobar acciones cuando el iPhone esta bloqueado. SUPUESTO: el Prompt 1 ya esta hecho y existe server/runs.js (createRun, appendEvent, getActiveRun, getRun, subscribe, isTerminal) y los endpoints /api/agent/runs/active y /api/agent/runs/:runId/events. Si server/runs.js NO existe, DETENTE y reportalo.

REGLAS COMUNES (obligatorias)
- Rama de trabajo: feature/ios-bridge (ya creada). NO ejecutes git commit, push, checkout, reset ni stash. El usuario hace commit y push.
- NO cambies config/policy.json, la autenticacion por PIN existente, ni los nombres de eventos SSE existentes: thinking, action, policy, result, verify, screenshot, confirm, stopped, final, error (y `run` del Prompt 1). El tipo va en el campo `type` del JSON; formato `data: <json>\n\n`.
- NO agregues dependencias salvo la indicada (web-push). NO reestructures archivos que no se mencionan. NO toques .env (solo .env.example).
- Pruebas con node:test en server/tests/<nombre>.test.js. `npm test` (= node --test "server/tests/*.test.js") y `npm run build` deben pasar.
- Agrega una entrada fechada en BITACORA.md en la raiz (creala si no existe).
- Si algo del codigo no coincide con lo descrito aqui, DETENTE y reporta la discrepancia en vez de improvisar.

CONTEXTO DEL CODIGO ACTUAL (verificalo antes de editar)
- server/index.js: L61 `app.use('/api', requireSession);` (todo lo nuevo de este prompt va detras de ese middleware, o sea definido despues de L61). POST /api/confirm L416-466 usa `consumePendingAction(actionId, req.sessionId)`.
- server/pendingActions.js: cola en memoria con TTL fijo 120000 ms (L37); exporta `createPendingAction`, `consumePendingAction(actionId, sessionId)`. No cambies su API.
- server/agent/orchestrator.js emite `{type:'confirm', tool, reason, pendingConfirmation, text}` (~L513) y guarda `session.pendingTurn` (L483).
- client/public/sw.js: 19 lineas: install (skipWaiting), activate (clients.claim), fetch passthrough sin interceptar /api/. Registrado en client/src/main.jsx L18-20. manifest client/public/manifest.webmanifest (standalone, start_url "/"). index.html ya tiene apple-mobile-web-app-capable y viewport-fit=cover.
- client/src/hooks/useRemoteApi.js: `handleSseEvent` (L409) maneja confirm->setPendingConfirmation; `confirmAction(actionId, approved)` L593 -> /api/confirm. ConfirmModal en client/src/components/ConfirmModal.jsx montado en App.jsx L285-288. Del Prompt 1: existe `resumeRun()` en useRemoteApi.js (si se llama distinto, usa el nombre real) y localStorage `nb_run`.
- Dependencias raiz actuales: @google/genai, cors, dotenv, express.

IMPLEMENTACION OBLIGATORIA

1) Dependencia: ejecuta `npm install web-push` en la raiz. Nada mas.

2) .env.example: agrega (sin valores reales) estas lineas exactas:
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:contacto@vectorinside.com
PENDING_ACTION_TTL_MS=600000

3) scripts/generate-vapid.js (ESM): importa web-push, ejecuta `webpush.generateVAPIDKeys()` e imprime con console.log las dos llaves con formato `VAPID_PUBLIC_KEY=...` y `VAPID_PRIVATE_KEY=...` para pegarlas en .env. NO escribe archivos. Agrega script npm `"vapid": "node scripts/generate-vapid.js"` en package.json.

4) server/push.js (ESM). Exporta: `isEnabled()`, `getPublicKey()`, `addSubscription(sub)`, `removeSubscription(endpoint)`, `listSubscriptions()`, `notify({title, body, url, tag})`, `truncateBody(str, max=120)`, `_setWebPush(mock)` (solo para pruebas) y `_setStorePath(path)` (solo para pruebas).
- Si faltan VAPID_PUBLIC_KEY o VAPID_PRIVATE_KEY en process.env, el modulo queda deshabilitado: console.warn('[push] VAPID no configurado: notificaciones deshabilitadas') una sola vez y todas las funciones de envio devuelven sin lanzar. NO debe romper el arranque del servidor. Si estan, llama `webpush.setVapidDetails(VAPID_SUBJECT, pub, priv)`.
- Persistencia: archivo `~/.mac-remote-ai/push-subscriptions.json` (os.homedir()). Crea la carpeta con fs.mkdirSync recursive y mode 0o700 si no existe; escribe el archivo con mode 0o600. Guarda un arreglo de suscripciones. Deduplica por `endpoint` (si llega el mismo endpoint, reemplaza, no duplica).
- `notify`: envia a todas las suscripciones con `webpush.sendNotification(sub, JSON.stringify({title, body: truncateBody(body), url, tag}))`. Si falla con statusCode 404 o 410, borra esa suscripcion y persiste. Otros errores: console.warn y continua con las demas. Nunca lanza.
- Payload SIN datos sensibles: jamas capturas de pantalla, jamas el texto completo escrito por el usuario. body maximo 120 caracteres (truncateBody agrega "..." contando dentro de los 120).
- Validacion en addSubscription: endpoint debe ser string que empiece con "https://" y keys.p256dh y keys.auth deben ser strings no vacios; si no, lanza Error con mensaje 'Suscripcion invalida'.

5) Endpoints en server/index.js, definidos DESPUES de L61 (detras de requireSession):
- GET /api/push/public-key -> `{publicKey: <string o null>, enabled: <bool>}`.
- POST /api/push/subscribe (body = objeto PushSubscription JSON) -> addSubscription; 400 `{error:'Suscripcion invalida'}` si no valida; 200 `{ok:true}`.
- POST /api/push/unsubscribe `{endpoint}` -> removeSubscription; `{ok:true}`.
- POST /api/push/test -> notify({title:'Next Bridge', body:'Notificacion de prueba', url:'/', tag:'test'}); si no esta habilitado responde 503 `{error:'Push deshabilitado'}`.
- GET /api/confirm/pending -> `{pendingConfirmation: <objeto de la confirmacion pendiente de la sesion> | null}`. Para obtenerla: lee el estado pendiente de la sesion SIN consumirlo. Si pendingActions.js no tiene una funcion de solo lectura, AGREGA una (`peekPendingForSession(sessionId)`) sin cambiar la API existente, que devuelva la accion pendiente no expirada mas reciente de esa sesion con el mismo formato que el campo `pendingConfirmation` del evento confirm. Si no puedes reconstruir ese formato con seguridad, DETENTE y reporta.

6) Disparadores en server/runs.js (en appendEvent, donde se actualiza el status; importa server/push.js; las llamadas a notify NO deben hacer await ni bloquear appendEvent; usa `.catch(()=>{})`):
- type 'confirm' -> notify({title:'Next Bridge necesita tu aprobación', body: `${tool}: ${reason}` recortado a 120, url:`/?run=${runId}`, tag:`confirm-${actionId}`}). El actionId sale de event.pendingConfirmation (usa el nombre de campo real; verificalo en orchestrator.js).
- type 'final' o 'error' -> notify SOLO si run.listeners.size === 0 (nadie esta viendo). title 'Next Bridge', body 'Tarea terminada' / 'Hubo un error en la tarea' (texto fijo, sin contenido del usuario), url:`/?run=${runId}`, tag:`done-${runId}`.

7) server/pendingActions.js: reemplaza el TTL fijo de 120000 (L37) por `Number(process.env.PENDING_ACTION_TTL_MS) || 600000`, leido al crear cada accion (no al importar) para que sea testeable. NO cambies nombres ni firmas exportadas.

8) client/public/sw.js: conserva TAL CUAL los listeners install, activate y fetch. AGREGA:
- `self.addEventListener('push', ...)`: `const data = event.data ? event.data.json() : {}`; `event.waitUntil(self.registration.showNotification(data.title || 'Next Bridge', {body: data.body, tag: data.tag, data: {url: data.url || '/'}, icon: '/icon-192.png', badge: '/icon-192.png'}))`.
- `self.addEventListener('notificationclick', ...)`: `event.notification.close()`; `event.waitUntil(clients.matchAll({type:'window', includeUncontrolled:true}).then(list => { si hay un cliente: client.focus() y client.postMessage({type:'nb-open', url}) (y navigate si esta disponible); si no: clients.openWindow(url) }))`.
- NO uses la opcion `actions` (iOS no soporta botones en notificaciones web).
- Verifica que existan client/public/icon-192.png; si no existe, usa el icono que referencia manifest.webmanifest y reportalo.

9) Cliente:
- Agrega un boton "Activar notificaciones" en la seccion de ajustes existente; si no existe seccion de ajustes, ponlo en el header junto a los controles existentes, SIN rediseñar nada. Crea un componente pequeno client/src/components/PushToggle.jsx y montalo.
- Al hacer clic (gesto del usuario): `Notification.requestPermission()`; si 'granted': GET /api/push/public-key; si enabled es false mostrar "Notificaciones no disponibles en el servidor"; convertir la llave base64url a Uint8Array; `const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey})`; POST /api/push/subscribe con `sub.toJSON()`.
- Mostrar estado: "Notificaciones activadas", "Notificaciones no soportadas" (si falta 'PushManager' in window o 'serviceWorker' in navigator), o "Permiso denegado".
- Si es iOS (/iPad|iPhone|iPod/.test(navigator.userAgent)) y `navigator.standalone !== true`, mostrar el texto exacto: "Instala Next Bridge en inicio (Compartir → Agregar a inicio) para recibir notificaciones".
- Al cargar con `?run=` en la URL, o al recibir `navigator.serviceWorker.addEventListener('message', ev => ev.data?.type==='nb-open')`: llamar GET /api/confirm/pending; si trae pendingConfirmation, hacer setPendingConfirmation(...) para abrir ConfirmModal; ademas llamar resumeRun() del Prompt 1. Luego limpia el parametro con history.replaceState.
- No cambies ConfirmModal salvo que sea imprescindible.

10) Pruebas server/tests/push.test.js (node:test): sin llaves VAPID `isEnabled()` es false y `notify` no lanza; dedupe por endpoint (agregar dos veces el mismo endpoint -> 1 suscripcion); truncateBody recorta a 120 caracteres; con `_setWebPush` mock que lanza error con statusCode 410, la suscripcion se borra; validacion rechaza endpoint http:// y keys faltantes. Usa `_setStorePath` con un archivo temporal (os.tmpdir()), NUNCA el archivo real del usuario.

CRITERIOS DE ACEPTACION VERIFICABLES
- `npm test` y `npm run build` pasan. Con .env sin llaves VAPID el servidor arranca normalmente y solo imprime el aviso.
- `npm run vapid` imprime dos lineas con llaves.
- GET /api/push/public-key sin llaves -> {"publicKey":null,"enabled":false}.
- Manual: iPhone con la app instalada en inicio y notificaciones activadas; pedir una accion de Terminal (confirmTools); bloquear el iPhone; llega la notificacion; tocarla abre el modal de aprobacion.

NO HAGAS
- NO uses `actions` en showNotification. NO envies capturas ni texto del usuario en el payload.
- NO guardes llaves VAPID ni suscripciones dentro del repo. NO modifiques .env.
- NO agregues otras dependencias ademas de web-push. NO uses Firebase, OneSignal ni APNs directo.
- NO cambies policy.json, el PIN, auth.js, session.js ni nombres de eventos SSE.
- NO cambies el comportamiento de install/activate/fetch del service worker ni interceptes /api/.
- NO rediseñes la UI.
- NO ejecutes comandos git.

AL TERMINAR, entrega un resumen final con EXACTAMENTE estas secciones: (1) archivos tocados, (2) endpoints nuevos, (3) variables .env nuevas, (4) resultado de `npm test` (pass/fail/total), (5) resultado de `npm run build`, (6) discrepancias encontradas respecto a este prompt.
```

## Prompt 3

```
PROYECTO: Next Bridge (carpeta mac-remote-ai). Node ESM + Express (server/), React 19 + Vite (client/).
TAREA: endpoint para un Atajo de Siri de iPhone ("Oye Siri, Next Bridge") que ejecuta una instruccion dictada y responde con texto. SUPUESTOS: los Prompts 1 y 2 ya estan hechos: existen server/runs.js (createRun, appendEvent, getRun, getActiveRun, subscribe, isTerminal), server/push.js (notify) y GET /api/confirm/pending. Si falta alguno, DETENTE y reportalo.

REGLAS COMUNES (obligatorias)
- Rama de trabajo: feature/ios-bridge (ya creada). NO ejecutes git commit, push, checkout, reset ni stash. El usuario hace commit y push.
- NO cambies config/policy.json, la autenticacion por PIN existente (su comportamiento), ni los nombres de eventos SSE existentes: thinking, action, policy, result, verify, screenshot, confirm, stopped, final, error (y `run`). El tipo va en el campo `type` del JSON.
- NO agregues dependencias. NO reestructures archivos que no se mencionan. NO toques .env (solo .env.example).
- Pruebas con node:test en server/tests/<nombre>.test.js. `npm test` (= node --test "server/tests/*.test.js") y `npm run build` deben pasar.
- Agrega una entrada fechada en BITACORA.md en la raiz (creala si no existe).
- Si algo del codigo no coincide con lo descrito aqui, DETENTE y reporta la discrepancia en vez de improvisar.

CONTEXTO DEL CODIGO ACTUAL (verificalo antes de editar)
- server/index.js: L61 `app.use('/api', requireSession);` (con los Prompts 1/2 los numeros de linea pueden haber cambiado; ubica esa linea por su texto). /api/login y /api/auth/config son publicas.
- server/auth.js exporta loginHandler, requireSession (pone req.sessionId), logoutHandler, authConfigHandler. PIN `ACCESS_PIN` con crypto.timingSafeEqual; rate limit de 5 fallos con backoff (funcion `getClientKey`).
- server/session.js: Map en memoria; la cookie `mra_session` ES el sessionId; TTL 12 h.
- server/agent/orchestrator.js: `run(sessionId, userMessage, emit)`, `isBusy(sessionId)`, `resumeAfterConfirmation(sessionId, actionId, approved, emit)`.
- server/pendingActions.js: `consumePendingAction(actionId, sessionId)` y (Prompt 2) una funcion de lectura sin consumir (`peekPendingForSession` o la que se haya creado).
- server/index.js: POST /api/confirm (consume la accion con req.sessionId) y GET /api/confirm/pending (Prompt 2).
- El servidor escucha en 127.0.0.1; el iPhone entra por Tailscale: `tailscale serve --bg --https=443 http://127.0.0.1:3000`.

IMPLEMENTACION OBLIGATORIA

1) .env.example: agrega estas lineas:
SHORTCUT_TOKEN=
SHORTCUT_WAIT_MS=45000
(con un comentario encima: "# SHORTCUT_TOKEN minimo 32 caracteres; si falta o es corto, /api/shortcut responde 503"). scripts/generate-shortcut-token.js (ESM): `console.log(crypto.randomBytes(32).toString('hex'))`. Agrega script npm `"shortcut-token": "node scripts/generate-shortcut-token.js"`.

2) Exportar de server/auth.js lo MINIMO para reutilizar el rate limit de fallos (por ejemplo `getClientKey`, y las funciones que registran un fallo / consultan si esta bloqueado; usa los nombres reales). NO cambies el comportamiento existente del login. Si el rate limit esta acoplado de forma que no se pueda reutilizar sin refactor, DETENTE y reporta.

3) Crear server/shortcutAuth.js: exporta `requireShortcutToken(req, res, next)`:
- Lee `process.env.SHORTCUT_TOKEN` en cada peticion. Si falta o tiene menos de 32 caracteres -> 503 `{text:'Atajo deshabilitado'}`.
- Si el cliente esta bloqueado por el rate limit -> 429 `{text:'Demasiados intentos'}`.
- Lee `Authorization: Bearer <token>`. Compara con crypto.timingSafeEqual SOLO si los Buffers tienen la misma longitud (si no, es fallo). En fallo: registra el fallo en el rate limit y responde 401 `{text:'No autorizado'}`. En exito: next().

4) Crear server/shortcutRoutes.js: exporta un express.Router() `shortcutRouter`. Constante `SHORTCUT_SESSION = 'shortcut'`. Todas las respuestas son JSON con campo `text` (lo lee Siri).
- POST /run con body {text}: valida que text sea string con trim() de 1 a 500 caracteres; si no -> 400 `{text:'Instrucción vacía'}`. Si orchestrator.isBusy('shortcut') -> 409 `{text:'Estoy terminando otra tarea, intenta en un momento'}`. Crea run con createRun('shortcut', text); lanza `orchestrator.run('shortcut', text, ev => appendEvent(runId, ev))` en segundo plano con catch que agrega evento error. Espera con una Promise que se resuelve cuando el run llega a status terminal o 'waiting_confirm' o pasan SHORTCUT_WAIT_MS ms (default 45000; usa subscribe/unsubscribe y limpia el timer). Respuestas:
  * status done: 200 `{text: <texto del evento final, maximo 600 caracteres, sin markdown>, runId, status:'done'}`.
  * waiting_confirm: 200 `{text:'Necesito tu aprobación para <tool>. Te mandé una notificación; apruébala en Next Bridge.', runId, status:'waiting_confirm'}` (la notificacion ya la manda el Prompt 2; no la dupliques).
  * sigue corriendo al vencer el tiempo: 200 `{text:'Sigo trabajando en eso. Te aviso por notificación cuando termine.', runId, status:'running'}`.
  * error: 200 `{text:'Hubo un error: <mensaje corto, max 120 caracteres>', runId, status:'error'}`.
  * stopped: 200 `{text:'La tarea fue detenida.', runId, status:'stopped'}`.
- GET /status/:runId: busca getRun(runId); si no existe o run.sessionId !== 'shortcut' -> 404 `{text:'No encontrado'}`; si existe -> `{text: <mismo texto que arriba segun status>, status}`.
- Funcion pura exportada `toSpokenText(str, max=600)`: quita markdown (backticks, **, *, _, #, >, enlaces [txt](url) -> txt, listas con guion o numero al inicio de linea), colapsa saltos de linea y espacios multiples a un espacio, recorta con trim y a max caracteres. Usala para el texto final.
- NO crees ningun endpoint para aprobar confirmaciones por Siri.

5) server/index.js: monta ANTES de la linea `app.use('/api', requireSession);` (ubicala por texto):
app.use('/api/shortcut', express.json({limit:'8kb'}), requireShortcutToken, shortcutRouter);
Importa los modulos nuevos. Verifica con grep que esta montada antes que requireSession (de lo contrario Siri recibiria 401 por falta de cookie).

6) Aprobacion desde el iPhone de acciones del atajo: modifica GET /api/confirm/pending y POST /api/confirm para que, cuando la sesion con cookie es valida, tambien acepten acciones cuyo sessionId sea 'shortcut'. Implementacion: intenta primero con req.sessionId; si no hay accion, intenta con 'shortcut'. En POST /api/confirm, al reanudar una accion del atajo usa sessionId 'shortcut' en `resumeAfterConfirmation` y el run activo getActiveRun('shortcut'). Agrega un comentario en el codigo junto a cada cambio: "// iOS Fase 1: la sesion con cookie valida (PIN) puede aprobar acciones pendientes del atajo de Siri (sessionId 'shortcut')". Este cambio NO debe permitir que una sesion A acceda a acciones de otra sesion B normal: solo 'shortcut' es la excepcion.

7) docs/ATAJO-SIRI.md en español, con pasos exactos para crear el Atajo en el iPhone:
- Requisitos: Tailscale conectado en el iPhone; SHORTCUT_TOKEN generado con `npm run shortcut-token` y pegado en .env; servidor reiniciado; `tailscale serve --bg --https=443 http://127.0.0.1:3000` activo.
- Nombre del atajo: "Next Bridge". Acciones en orden: 1) "Dictar texto" (idioma Español México, "Dejar de escuchar": tras pausa). 2) "Obtener contenido de URL": URL https://<nombre-mac>.<tailnet>.ts.net/api/shortcut/run ; Mostrar mas -> Metodo POST; Encabezados: Authorization = Bearer <SHORTCUT_TOKEN>, Content-Type = application/json; Cuerpo de la solicitud: JSON, con clave text (Texto) = variable "Texto dictado". 3) "Obtener valor del diccionario" -> clave text (de "Contenido de URL"). 4) "Leer texto" (el valor obtenido). Invocacion: "Oye Siri, Next Bridge". Incluye una seccion de solucion de problemas breve (401 = token mal copiado, 503 = token ausente/corto, Tailscale desconectado = sin respuesta). Incluye el curl de prueba de la aceptacion.

8) Pruebas server/tests/shortcut.test.js (node:test + node:assert/strict). Simula el orquestador (no llames a Gemini ni a la API real): arma una app express de prueba con el router y un mock inyectable del orquestador (si el router importa el orquestador directamente, agrega en shortcutRoutes.js una funcion `_setOrchestrator(mock)` exportada solo para pruebas). Casos: token ausente o corto (<32) -> 503 {text:'Atajo deshabilitado'}; bearer incorrecto -> 401; bearer correcto + texto vacio -> 400; texto de 600+ caracteres con markdown -> respuesta recortada a 600 y sin markdown (prueba toSpokenText directamente tambien); GET /status/:runId de un run con sessionId distinto a 'shortcut' -> 404; busy -> 409. Levanta el servidor en puerto 0 y usa fetch nativo.

CRITERIOS DE ACEPTACION VERIFICABLES
- `npm test` y `npm run build` pasan.
- `grep -n "api/shortcut" server/index.js` muestra el montaje en una linea ANTERIOR a `app.use('/api', requireSession)`.
- Sin SHORTCUT_TOKEN en .env, POST /api/shortcut/run responde 503 {"text":"Atajo deshabilitado"}.
- Manual: `curl -s -X POST http://127.0.0.1:3000/api/shortcut/run -H "Authorization: Bearer $SHORTCUT_TOKEN" -H "Content-Type: application/json" -d '{"text":"abre Notas"}'` devuelve JSON con campo text; despues el Atajo funciona por Siri.

NO HAGAS
- NO crees endpoints para aprobar/rechazar por Siri ni por token.
- NO aceptes el token por query string ni por cookie; solo Authorization Bearer.
- NO compares el token con === (usa timingSafeEqual con longitudes iguales).
- NO loguees el token ni lo devuelvas en ninguna respuesta.
- NO cambies el comportamiento del login por PIN, policy.json, session.js ni nombres de eventos SSE.
- NO permitas que sesiones normales accedan a acciones de otras sesiones normales; solo 'shortcut' es excepcion.
- NO agregues dependencias. NO toques .env. NO ejecutes comandos git.
- NO ignores los limites maxSeconds/maxActions: el orquestador los sigue aplicando.

AL TERMINAR, entrega un resumen final con EXACTAMENTE estas secciones: (1) archivos tocados, (2) endpoints nuevos, (3) variables .env nuevas, (4) resultado de `npm test` (pass/fail/total), (5) resultado de `npm run build`, (6) discrepancias encontradas respecto a este prompt.
```

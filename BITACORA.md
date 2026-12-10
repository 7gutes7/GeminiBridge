# Bitácora — Next Bridge (mac-remote-ai)

## 2026-12-10 · iOS Fase 1 · Prompt 1 (Runs reanudables ante bloqueo de pantalla)

- Creado `server/runs.js` con gestión en memoria de runs (`createRun`, `appendEvent`, `getActiveRun`, `getRun`, `subscribe`, `isTerminal`, `_cleanupNow`), buffer máximo de 300 eventos, sanitización de campos inline en eventos `screenshot` para el buffer y limpieza periódica de runs terminados (> 30 min).
- Actualizado `POST /api/agent/run` en `server/index.js` para desacoplar la ejecución del orquestador de la conexión SSE (emite primero `{"type":"run","runId"}` y `res.on('close')` ya no llama `orchestrator.requestStop`).
- Agregados endpoints `GET /api/agent/runs/active` y `GET /api/agent/runs/:runId/events?after=<seq>` (con suscripción previa al replay de buffer y deduplicación por `seq`).
- Actualizado `POST /api/confirm` (y `server/geminiAgent.js` para reenviar `emit`) de modo que confirmaciones con `origin === 'chat'` reanuden el run activo en segundo plano respondiendo `{ok: true, runId}`.
- Actualizado `client/src/hooks/useRemoteApi.js` con persistencia en `localStorage` (`nb_run`), `lastSeqRef` anti-duplicados, eliminación del timeout de 185 s en streams SSE, lector SSE compartido y reconexión automática `resumeRun()` en montaje, `visibilitychange` y `online`.
- Agregadas pruebas unitarias en `server/tests/runs.test.js`.

## 2026-12-10 · iOS Fase 1 · Prompt 2 (Web Push para aprobaciones en iPhone)
- Instalada dependencia `web-push` en raíz y agregado script `npm run vapid` (`scripts/generate-vapid.js`).
- Agregadas variables `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` y `PENDING_ACTION_TTL_MS` en `.env.example`.
- Creado `server/push.js` con soporte opcional por entorno (sin romper arranque si faltan llaves), persistencia segura en `~/.mac-remote-ai/push-subscriptions.json` (deduplicación por `endpoint`, limpieza ante 404/410) y `truncateBody` a 120 caracteres.
- Actualizado `server/pendingActions.js` para leer `PENDING_ACTION_TTL_MS` (default 600000 ms) al crear cada acción y exportar `peekPendingForSession(sessionId)` sin modificar la API existente.
- Agregados endpoints protegidos por `requireSession` en `server/index.js`: `GET /api/push/public-key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/push/test` y `GET /api/confirm/pending`.
- Conectados disparadores de notificación no bloqueantes en `server/runs.js` (`confirm`, y `final`/`error` solo cuando `listeners.size === 0`).
- Extendido `client/public/sw.js` con listeners `push` (sin `actions`) y `notificationclick` conservando `install`, `activate` y `fetch` intactos.
- Creado `client/src/components/PushToggle.jsx`, montado en `client/src/components/Header.jsx`, y agregado manejo de `?run=` y mensaje `nb-open` del Service Worker en `client/src/hooks/useRemoteApi.js`.
- Agregadas pruebas unitarias en `server/tests/push.test.js`.

## 2026-12-10 · iOS Fase 1 · Prompt 3 (Atajo de Siri /api/shortcut)
- Agregadas variables `SHORTCUT_TOKEN` y `SHORTCUT_WAIT_MS` en `.env.example`, script `scripts/generate-shortcut-token.js` y comando npm `shortcut-token`.
- Exportadas utilidades mínimas de rate limit en `server/auth.js` (`getClientKey`, `isRateLimited`, `recordAuthFailure`, `clearAuthFailures`) sin modificar el comportamiento del login por PIN.
- Creados `server/shortcutAuth.js` (`requireShortcutToken` con `timingSafeEqual` y rate limit compartido) y `server/shortcutRoutes.js` (`POST /run`, `GET /status/:runId`, `toSpokenText`, `_setOrchestrator`).
- Montado `/api/shortcut` con `express.json({ limit: '8kb' })` antes de `app.use('/api', requireSession)` en `server/index.js`, y habilitada la consulta/aprobación de acciones pendientes de `'shortcut'` desde sesiones autenticadas por cookie (PIN) en `GET /api/confirm/pending` y `POST /api/confirm`.
- Creada documentación paso a paso en `docs/ATAJO-SIRI.md` y pruebas en `server/tests/shortcut.test.js`.

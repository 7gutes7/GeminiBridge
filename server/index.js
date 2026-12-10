// server/index.js
import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import {
  loginHandler,
  requireSession,
  logoutHandler,
  authConfigHandler
} from './auth.js';
import * as macBridge from './macBridge.js';
import * as appsCatalog from './appsCatalog.js';
import * as yabaiBridge from './yabaiBridge.js';
import * as geminiAgent from './geminiAgent.js';
import * as orchestrator from './agent/orchestrator.js';
import * as monitorLoop from './monitorLoop.js';
import * as policy from './policy.js';
import * as telemetryService from './telemetryService.js';
import { getOrusGatewayConfig } from './orusGateway.js';
import {
  createRun,
  appendEvent,
  getActiveRun,
  getRun,
  subscribe,
  isTerminal
} from './runs.js';
import {
  isSensitiveAction,
  createPendingAction,
  consumePendingAction,
  peekPendingForSession
} from './pendingActions.js';
import * as push from './push.js';
import { requireShortcutToken } from './shortcutAuth.js';
import { shortcutRouter, SHORTCUT_SESSION } from './shortcutRoutes.js';

dotenv.config();
push.isEnabled();

if (!process.env.ACCESS_PIN || !/^\d{6,10}$/.test(process.env.ACCESS_PIN)) {
  console.error(
    '❌ Error de configuración: ACCESS_PIN es obligatorio y debe contener entre 6 y 10 dígitos numéricos.'
  );
  process.exit(1);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
const UUID_V4_RE = /^(?:zoom_)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Cabeceras de seguridad en todas las respuestas
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Atajo de Siri autenticado por Bearer token (montado antes de requireSession)
app.use('/api/shortcut', express.json({ limit: '8kb' }), requireShortcutToken, shortcutRouter);

app.use(express.json());

// Endpoints públicos de autenticación
app.post('/api/login', loginHandler);
app.get('/api/auth/config', authConfigHandler);

// Proteger el resto de rutas /api con sesión por cookie HttpOnly
app.use('/api', requireSession);
app.post('/api/logout', logoutHandler);

/**
 * GET /api/health
 * Estado de salud, hostname, tiempo de actividad, cliclick, yabai y monitor.
 */
app.get('/api/health', async (req, res) => {
  const [cliclickAvailable, yabaiAvailable] = await Promise.all([
    macBridge.isCliclickAvailable(),
    yabaiBridge.isYabaiAvailable()
  ]);
  const geminiConfig = geminiAgent.getGeminiConfig();
  const orusGatewayConfig = getOrusGatewayConfig();
  const telemetrySnapshot = telemetryService.getIndexSnapshot();

  res.json({
    status: 'online',
    hostname: os.hostname(),
    uptime: Math.floor(os.uptime()),
    cliclickAvailable,
    yabaiAvailable,
    monitorStatus: monitorLoop.getMonitorStatus().status,
    geminiConfigured: geminiConfig.configured,
    geminiModel: geminiConfig.model,
    geminiThinkingLevel: geminiConfig.thinkingLevel,
    orusGatewayConfigured: orusGatewayConfig.configured,
    telemetryProvider: orusGatewayConfig.providerMode,
    autonomyMode: policy.getAutonomyMode(),
    telemetryProjectsCount: telemetrySnapshot.counts.total,
    platform: process.platform,
    timestamp: Date.now()
  });
});

/**
 * POST /api/gemini/ping
 * Verifica conectividad en vivo con la API de Gemini bajo demanda.
 */
app.post('/api/gemini/ping', async (req, res) => {
  try {
    const result = await geminiAgent.pingGemini();
    res.json(result);
  } catch (error) {
    console.error('Error en /api/gemini/ping:', error);
    res.status(500).json({
      ok: false,
      error: error?.message || 'Error al verificar Gemini.'
    });
  }
});

/**
 * GET /api/agent/mode & POST /api/agent/mode
 * Consulta o cambia el modo de autonomía del agente (full / strict).
 */
app.get('/api/agent/mode', (req, res) => {
  const mode = policy.getAutonomyMode();
  res.json({
    mode,
    limits: policy.getLimits(undefined, mode)
  });
});

app.post('/api/agent/mode', (req, res) => {
  const { mode } = req.body || {};
  if (mode !== 'full' && mode !== 'strict') {
    return res.status(400).json({ error: 'Modo inválido. Usa "full" o "strict".' });
  }
  if (orchestrator.isBusy()) {
    return res.status(409).json({ error: 'No puedes cambiar el modo mientras el agente está ocupado.' });
  }

  const effectiveMode = policy.setAutonomyMode(mode);
  res.json({
    ok: true,
    mode: effectiveMode,
    limits: policy.getLimits(undefined, effectiveMode)
  });
});

/**
 * Endpoints de Telemetry (índice vivo de proyectos ORUS + chatbot contextual).
 */
app.get('/api/telemetry/index', (req, res) => {
  try {
    const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const snapshot = telemetryService.getIndexSnapshot({ refresh });
    res.json(snapshot);
  } catch (error) {
    console.error('Error en /api/telemetry/index:', error);
    res.status(500).json({ error: 'No se pudo cargar el índice de Telemetry.' });
  }
});

app.post('/api/telemetry/chat', async (req, res) => {
  const { message, projectId = null, focusLabel = null } = req.body || {};
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'El campo "message" es obligatorio.' });
  }

  try {
    const result = await telemetryService.chat(req.sessionId, message, { projectId, focusLabel });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (error) {
    console.error('Error en /api/telemetry/chat:', error);
    res.status(500).json({
      ok: false,
      error: error?.message || 'Error interno en Telemetry.'
    });
  }
});

app.post('/api/telemetry/reset', (req, res) => {
  res.json(telemetryService.resetSession(req.sessionId));
});

/**
 * GET /api/yabai/windows
 * Consulta textual de ventanas del espacio activo vía Yabai (sin gastar tokens de visión).
 */
app.get('/api/yabai/windows', async (req, res) => {
  try {
    const result = await yabaiBridge.queryWindowsSpace();
    res.json({
      ...result,
      summary: yabaiBridge.formatWindowsSummary(result)
    });
  } catch (error) {
    console.error('Error en /api/yabai/windows:', error);
    res.status(500).json({ error: 'Error al consultar Yabai', details: error.message });
  }
});

/**
 * Endpoints de control del monitor inteligente (polling cada 5 min con filtro < 2% y pausa por inactividad).
 */
app.get('/api/monitor/status', (req, res) => {
  res.json(monitorLoop.getMonitorStatus());
});

app.post('/api/monitor/start', (req, res) => {
  res.json(monitorLoop.startMonitor());
});

app.post('/api/monitor/pause', (req, res) => {
  res.json(monitorLoop.pauseMonitor());
});

app.post('/api/monitor/resume', (req, res) => {
  res.json(monitorLoop.resumeMonitor());
});

app.post('/api/monitor/run-now', async (req, res) => {
  const forceVision = Boolean(req.body?.forceVision);
  const result = await monitorLoop.runMonitorCycle({ forceVision });
  res.json(result);
});

/**
 * GET /api/apps
 * Devuelve el catálogo de aplicaciones instaladas en macOS con bundleId y estado en ejecución.
 */
app.get('/api/apps', async (req, res) => {
  try {
    const apps = await appsCatalog.getCatalog();
    res.json({ apps });
  } catch (error) {
    console.error('Error en /api/apps:', error);
    res.status(500).json({
      error: 'Error al listar aplicaciones',
      details: error.message
    });
  }
});

/**
 * GET /api/apps/icon/:bundleId
 * Devuelve el icono PNG (64px) de una aplicación cacheado en disco.
 */
app.get('/api/apps/icon/:bundleId', async (req, res) => {
  const { bundleId } = req.params;
  if (!/^[A-Za-z0-9.\-]+$/.test(bundleId)) {
    return res.status(400).json({ error: 'bundleId inválido.' });
  }

  try {
    const iconPath = await appsCatalog.getIcon(bundleId);
    if (!iconPath) {
      return res.status(404).json({ error: 'Icono no encontrado.' });
    }

    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Content-Type', 'image/png');
    res.sendFile(iconPath);
  } catch (error) {
    console.error('Error en /api/apps/icon:', error);
    res.status(500).json({ error: 'Error al obtener icono' });
  }
});

function isTerminalEventType(type) {
  return type === 'final' || type === 'stopped' || type === 'error';
}

/**
 * POST /api/agent/run
 * Ejecuta el orquestador inteligente en segundo plano con run reanudable vía Server-Sent Events (SSE).
 */
app.post('/api/agent/run', (req, res) => {
  const { message } = req.body || {};
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'El campo "message" es obligatorio.' });
  }

  if (orchestrator.isBusy(req.sessionId)) {
    return res.status(409).json({ error: 'El agente está ocupado con otra instrucción.' });
  }

  monitorLoop.notifyActivity();

  const runId = createRun(req.sessionId, message);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let unsubscribe = () => {};
  const pingInterval = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 15000);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pingInterval);
    unsubscribe();
  };

  res.on('close', () => {
    cleanup();
  });

  // Evento inicial 'run' (no pasa por appendEvent y no lleva seq)
  res.write(`data: ${JSON.stringify({ type: 'run', runId })}\n\n`);

  unsubscribe = subscribe(runId, (ev) => {
    if (closed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
    if (isTerminalEventType(ev?.type)) {
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  orchestrator
    .run(req.sessionId, message, (ev) => appendEvent(runId, ev))
    .catch((error) => {
      if (error?._sseEmitted) return;
      const text =
        error?.code === 'BUSY'
          ? 'El agente está ocupado con otra instrucción.'
          : error?.message || 'Error interno en el orquestador.';
      if (error?.code !== 'BUSY') {
        console.error('Error en /api/agent/run:', error);
      }
      appendEvent(runId, { type: 'error', text });
    });
});

/**
 * GET /api/agent/runs/active
 * Devuelve el run activo ('running' o 'waiting_confirm') de la sesión actual, o null.
 */
app.get('/api/agent/runs/active', (req, res) => {
  const run = getActiveRun(req.sessionId);
  if (!run) {
    return res.json({ run: null });
  }
  res.json({
    run: {
      runId: run.runId,
      status: run.status,
      lastSeq: run.nextSeq - 1
    }
  });
});

/**
 * GET /api/agent/runs/:runId/events?after=<seq>
 * Reanuda la escucha SSE de un run existente reproduciendo primero el buffer (seq > after).
 */
app.get('/api/agent/runs/:runId/events', (req, res) => {
  const { runId } = req.params;
  const run = getRun(runId);
  if (!run || run.sessionId !== req.sessionId) {
    return res.status(404).json({ error: 'Run no encontrado' });
  }

  const parsedAfter = Number.parseInt(req.query?.after, 10);
  const after = Number.isFinite(parsedAfter) && parsedAfter > 0 ? parsedAfter : 0;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let replaying = true;
  let lastSentSeq = after;
  const queuedLiveEvents = [];
  let unsubscribe = () => {};

  const pingInterval = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 15000);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pingInterval);
    unsubscribe();
  };

  res.on('close', () => {
    cleanup();
  });

  const sendEvent = (ev) => {
    if (closed || res.writableEnded) return false;
    if (typeof ev?.seq === 'number' && ev.seq <= lastSentSeq) return false;
    if (typeof ev?.seq === 'number') {
      lastSentSeq = ev.seq;
    }
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
    if (isTerminalEventType(ev?.type)) {
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
      return true;
    }
    return false;
  };

  // Suscribirse ANTES de reenviar el buffer para no perder eventos intermedios
  unsubscribe = subscribe(runId, (ev) => {
    if (closed || res.writableEnded) return;
    if (replaying) {
      queuedLiveEvents.push(ev);
      return;
    }
    sendEvent(ev);
  });

  let ended = false;
  for (const ev of [...run.events]) {
    if (ev.seq > after) {
      if (sendEvent(ev)) {
        ended = true;
        break;
      }
    }
  }

  replaying = false;

  if (!ended && !closed) {
    for (const ev of queuedLiveEvents) {
      if (sendEvent(ev)) {
        ended = true;
        break;
      }
    }
  }

  if (!ended && !closed && isTerminal(run.status)) {
    cleanup();
    if (!res.writableEnded) {
      res.end();
    }
  }
});

/**
 * POST /api/agent/stop
 * Activa el Kill Switch de la sesión (o global si body.global === true).
 */
app.post('/api/agent/stop', (req, res) => {
  const isGlobal = Boolean(req.body?.global);
  orchestrator.requestStop(req.sessionId, { global: isGlobal });
  res.json({ ok: true, global: isGlobal });
});

/**
 * POST /api/agent/resume-global
 * Desactiva el archivo STOP global (~/.mac-remote-ai/STOP).
 */
app.post('/api/agent/resume-global', (req, res) => {
  res.json(orchestrator.resumeGlobalStop());
});

/**
 * POST /api/chat
 * Bucle agéntico multi-paso de Gemini (compatibilidad: invoca al orquestador y devuelve el resultado final).
 */
app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'El campo "message" es obligatorio.' });
    }

    monitorLoop.notifyActivity();
    const result = await geminiAgent.chat(req.sessionId, message);
    res.json(result);
  } catch (error) {
    if (error?.code === 'BUSY') {
      return res.status(409).json({ error: 'El agente está ocupado con otra instrucción.' });
    }
    console.error('Error en /api/chat:', error);
    res.status(500).json({
      error: 'Error interno en el procesamiento del chat',
      details: error.message
    });
  }
});

/**
 * POST /api/action
 * Ejecución directa sin pasar por Gemini (para Quick Actions, Tap-to-Click y cámara).
 */
app.post('/api/action', async (req, res) => {
  try {
    const { tool, args = {} } = req.body;
    if (!tool) {
      return res.status(400).json({ error: 'El campo "tool" es requerido.' });
    }

    monitorLoop.notifyActivity();

    if (isSensitiveAction(tool)) {
      const pending = createPendingAction({
        tool,
        args,
        origin: 'manual',
        sessionId: req.sessionId,
        summary: `Ejecución manual solicitada para ${tool}`,
        details: JSON.stringify(args, null, 2)
      });
      return res.json({
        requiresConfirmation: true,
        actionId: pending.actionId,
        summary: pending.summary,
        details: pending.details
      });
    }

    const result = await geminiAgent.executeToolCall(tool, args);
    res.json(result);
  } catch (error) {
    console.error('Error en /api/action:', error);
    res.status(500).json({
      ok: false,
      error: 'Error al ejecutar la acción',
      details: error.message
    });
  }
});

/**
 * GET /api/push/public-key
 * Devuelve la clave pública VAPID y si las notificaciones push están habilitadas.
 */
app.get('/api/push/public-key', (req, res) => {
  res.json({
    publicKey: push.getPublicKey(),
    enabled: push.isEnabled()
  });
});

/**
 * POST /api/push/subscribe
 * Registra o actualiza una suscripción Web Push del navegador.
 */
app.post('/api/push/subscribe', (req, res) => {
  try {
    push.addSubscription(req.body);
    res.json({ ok: true });
  } catch {
    res.status(400).json({ error: 'Suscripcion invalida' });
  }
});

/**
 * POST /api/push/unsubscribe
 * Elimina una suscripción Web Push por endpoint.
 */
app.post('/api/push/unsubscribe', (req, res) => {
  push.removeSubscription(req.body?.endpoint);
  res.json({ ok: true });
});

/**
 * POST /api/push/test
 * Envía una notificación push de prueba a los dispositivos suscritos.
 */
app.post('/api/push/test', async (req, res) => {
  if (!push.isEnabled()) {
    return res.status(503).json({ error: 'Push deshabilitado' });
  }
  await push.notify({
    title: 'Next Bridge',
    body: 'Notificacion de prueba',
    url: '/',
    tag: 'test'
  });
  res.json({ ok: true });
});

/**
 * GET /api/confirm/pending
 * Devuelve la confirmación pendiente más reciente de la sesión sin consumirla.
 */
app.get('/api/confirm/pending', (req, res) => {
  // iOS Fase 1: la sesion con cookie valida (PIN) puede aprobar acciones pendientes del atajo de Siri (sessionId 'shortcut')
  const pendingConfirmation =
    peekPendingForSession(req.sessionId) || peekPendingForSession(SHORTCUT_SESSION);
  res.json({ pendingConfirmation: pendingConfirmation || null });
});

/**
 * POST /api/confirm
 * Aprobación o rechazo de acciones sensibles de 2 pasos.
 * Si la acción vino del chat, reanuda el bucle de Gemini inyectando el functionResponse.
 */
app.post('/api/confirm', async (req, res) => {
  try {
    const { actionId, approved } = req.body;
    if (!actionId) {
      return res.status(400).json({ error: 'Se requiere "actionId".' });
    }

    // iOS Fase 1: la sesion con cookie valida (PIN) puede aprobar acciones pendientes del atajo de Siri (sessionId 'shortcut')
    let actionSessionId = req.sessionId;
    let action = consumePendingAction(actionId, req.sessionId);
    if (!action) {
      action = consumePendingAction(actionId, SHORTCUT_SESSION);
      if (action) {
        actionSessionId = SHORTCUT_SESSION;
      }
    }
    if (!action) {
      return res.status(404).json({
        error: 'La acción no existe o ha expirado (válida por 2 minutos).'
      });
    }

    if (action.origin === 'chat') {
      const activeRun = getActiveRun(actionSessionId);
      if (activeRun) {
        geminiAgent
          .resumeAfterConfirmation(
            actionSessionId,
            actionId,
            Boolean(approved),
            (ev) => appendEvent(activeRun.runId, ev)
          )
          .catch((error) => {
            if (error?._sseEmitted) return;
            console.error('Error al reanudar run en /api/confirm:', error);
            appendEvent(activeRun.runId, {
              type: 'error',
              text: error?.message || 'Error al reanudar tras confirmación.'
            });
          });
        return res.json({ ok: true, runId: activeRun.runId });
      }

      const resumed = await geminiAgent.resumeAfterConfirmation(
        actionSessionId,
        actionId,
        Boolean(approved)
      );
      if (resumed) {
        return res.json(resumed);
      }
    }

    if (!approved) {
      return res.json({
        ok: true,
        cancelled: true,
        output: `Acción "${action.tool}" cancelada por el usuario.`
      });
    }

    const result = await geminiAgent.executeToolCall(action.tool, action.args);
    res.json({
      ok: result.ok,
      tool: action.tool,
      output: result.output,
      image: result.image
    });
  } catch (error) {
    if (error?.code === 'BUSY') {
      return res.status(409).json({ error: 'El agente está ocupado con otra instrucción.' });
    }
    console.error('Error en /api/confirm:', error);
    res.status(500).json({
      error: 'Error al procesar la confirmación',
      details: error.message
    });
  }
});

/**
 * GET /api/screenshot/latest
 * Sirve la captura más reciente disponible por compatibilidad.
 */
app.get('/api/screenshot/latest', async (req, res) => {
  const latestPath = await macBridge.getLatestScreenshotPath();
  if (!latestPath || !fs.existsSync(latestPath)) {
    return res.status(404).json({ error: 'No hay capturas disponibles aún.' });
  }

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(latestPath);
});

/**
 * GET /api/screenshot/:id
 * Sirve una captura histórica específica por UUID v4 con caché privada.
 */
app.get('/api/screenshot/:id', (req, res) => {
  const { id } = req.params;
  if (!UUID_V4_RE.test(id)) {
    return res.status(400).json({ error: 'Identificador de captura inválido.' });
  }

  const shotPath = path.join(__dirname, 'tmp', 'shots', `${id}.jpg`);
  if (!fs.existsSync(shotPath)) {
    return res.status(404).json({ error: 'Captura no encontrada.' });
  }

  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(shotPath);
});

/**
 * POST /api/chat/reset
 * Limpia el historial de la conversación en memoria.
 */
app.post('/api/chat/reset', (req, res) => {
  const result = geminiAgent.resetHistory(req.sessionId);
  res.json(result);
});

// 404 JSON para rutas /api inexistentes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Ruta API no encontrada' });
});

// Servir frontend compilado en producción (client/dist)
const clientDistPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

if (process.env.MONITOR_AUTOSTART === 'true') {
  monitorLoop.startMonitor();
}

app.listen(PORT, BIND_HOST, () => {
  const lanIps = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
    .map((iface) => iface.address);

  console.log(`🚀 Mac Remote AI Control Center activo en http://${BIND_HOST}:${PORT}`);
  if (BIND_HOST === '127.0.0.1') {
    console.log(`🔒 Publica de forma segura vía Tailscale Serve: tailscale serve --bg --https=443 http://127.0.0.1:${PORT}`);
  } else if (lanIps.length > 0 && BIND_HOST === '0.0.0.0') {
    console.log(`📡 Red local (misma Wi-Fi): ${lanIps.map((ip) => `http://${ip}:${PORT}`).join('  |  ')}`);
  }
  console.log('🛡️ Sesión por cookie HttpOnly + rate-limit exponencial activos. Yabai + Visión stateless habilitados.');
});

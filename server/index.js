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
  isSensitiveAction,
  createPendingAction,
  consumePendingAction
} from './pendingActions.js';

dotenv.config();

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

/**
 * POST /api/agent/run
 * Ejecuta el orquestador inteligente enviando eventos en vivo vía Server-Sent Events (SSE).
 */
app.post('/api/agent/run', async (req, res) => {
  const { message } = req.body || {};
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'El campo "message" es obligatorio.' });
  }

  if (orchestrator.isBusy(req.sessionId)) {
    return res.status(409).json({ error: 'El agente está ocupado con otra instrucción.' });
  }

  monitorLoop.notifyActivity();

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  const pingInterval = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 15000);

  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
      clearInterval(pingInterval);
      orchestrator.requestStop(req.sessionId);
    }
  });

  const emit = (event) => {
    if (!closed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  try {
    await orchestrator.run(req.sessionId, message, emit);
  } catch (error) {
    if (error?.code === 'BUSY') {
      emit({ type: 'error', text: 'El agente está ocupado con otra instrucción.' });
    } else {
      console.error('Error en /api/agent/run:', error);
      emit({ type: 'error', text: error.message || 'Error interno en el orquestador.' });
    }
  } finally {
    clearInterval(pingInterval);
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

    const action = consumePendingAction(actionId, req.sessionId);
    if (!action) {
      return res.status(404).json({
        error: 'La acción no existe o ha expirado (válida por 2 minutos).'
      });
    }

    if (action.origin === 'chat') {
      const resumed = await geminiAgent.resumeAfterConfirmation(
        req.sessionId,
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

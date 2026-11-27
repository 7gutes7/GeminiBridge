// server/index.js
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { verifyPin } from './auth.js';
import * as macBridge from './macBridge.js';
import * as yabaiBridge from './yabaiBridge.js';
import * as geminiAgent from './geminiAgent.js';
import * as monitorLoop from './monitorLoop.js';
import {
  isSensitiveAction,
  createPendingAction,
  consumePendingAction
} from './pendingActions.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
const BIND_HOST = process.env.BIND_HOST || '0.0.0.0';
const screenPath = path.join(__dirname, 'tmp', 'screen.jpg');

app.use(cors());
app.use(express.json());

// Proteger todas las rutas de la API con validación de PIN
app.use('/api', verifyPin);

/**
 * GET /api/health
 * Estado de salud, hostname, tiempo de actividad, cliclick, yabai y monitor.
 */
app.get('/api/health', async (req, res) => {
  const [cliclickAvailable, yabaiAvailable] = await Promise.all([
    macBridge.isCliclickAvailable(),
    yabaiBridge.isYabaiAvailable()
  ]);

  res.json({
    status: 'online',
    hostname: os.hostname(),
    uptime: Math.floor(os.uptime()),
    cliclickAvailable,
    yabaiAvailable,
    monitorStatus: monitorLoop.getMonitorStatus().status,
    platform: process.platform,
    timestamp: Date.now()
  });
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
 * Devuelve la lista de aplicaciones instaladas en macOS.
 */
app.get('/api/apps', async (req, res) => {
  try {
    const apps = await macBridge.listarApps();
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
 * POST /api/chat
 * Bucle agéntico multi-paso de Gemini (texto primero + visión stateless).
 */
app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'El campo "message" es obligatorio.' });
    }

    monitorLoop.notifyActivity();
    const result = await geminiAgent.chat(message);
    res.json(result);
  } catch (error) {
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

    const action = consumePendingAction(actionId);
    if (!action) {
      return res.status(404).json({
        error: 'La acción no existe o ha expirado (válida por 2 minutos).'
      });
    }

    if (action.origin === 'chat') {
      const resumed = await geminiAgent.resumeAfterConfirmation(actionId, Boolean(approved));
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
    console.error('Error en /api/confirm:', error);
    res.status(500).json({
      error: 'Error al procesar la confirmación',
      details: error.message
    });
  }
});

/**
 * GET /api/screenshot/latest
 * Sirve la captura más reciente almacenada en server/tmp/screen.jpg.
 */
app.get('/api/screenshot/latest', (req, res) => {
  if (!fs.existsSync(screenPath)) {
    return res.status(404).json({ error: 'No hay capturas disponibles aún.' });
  }

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(screenPath);
});

/**
 * POST /api/chat/reset
 * Limpia el historial de la conversación en memoria.
 */
app.post('/api/chat/reset', (req, res) => {
  const result = geminiAgent.resetHistory();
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
  if (lanIps.length > 0 && BIND_HOST === '0.0.0.0') {
    console.log(`📡 Red local (misma Wi-Fi): ${lanIps.map((ip) => `http://${ip}:${PORT}`).join('  |  ')}`);
  }
  console.log('🔒 Protección por PIN activa. Yabai + Visión stateless habilitados.');
});

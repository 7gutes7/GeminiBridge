// server/monitorLoop.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yabaiBridge from './yabaiBridge.js';
import * as macBridge from './macBridge.js';
import { compareScreenshot, resetScreenDiff } from './screenDiff.js';
import { analyzeScreenStateless } from './geminiAgent.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultScreenPath = path.join(__dirname, 'tmp', 'screen.jpg');

const BASE_INTERVAL_MS = Number(process.env.MONITOR_INTERVAL_MS) || 5 * 60 * 1000; // 5 minutos
const MAX_IDLE_CYCLES_BEFORE_PAUSE = 3;
const DIFF_THRESHOLD_PERCENT = 2.0;

const state = {
  status: 'stopped', // 'stopped' | 'running' | 'paused_manual' | 'paused_idle'
  intervalMs: BASE_INTERVAL_MS,
  idleCycles: 0,
  totalCycles: 0,
  visionCalls: 0,
  skippedByDiff: 0,
  lastWindowSignature: null,
  lastRunAt: null,
  lastChangeAt: null,
  lastSummary: null,
  lastDiffPercent: null,
  lastError: null
};

let timerHandle = null;
let cycleRunning = false;

function scheduleNext() {
  if (timerHandle) {
    clearTimeout(timerHandle);
    timerHandle = null;
  }
  if (state.status !== 'running') return;

  timerHandle = setTimeout(async () => {
    await runMonitorCycle();
    scheduleNext();
  }, state.intervalMs);

  if (typeof timerHandle.unref === 'function') {
    timerHandle.unref();
  }
}

/**
 * Ejecuta un ciclo del monitor aplicando las 5 reglas de ahorro de tokens:
 * a) Texto primero (Yabai)
 * b) Visión stateless (<= 3 líneas, cero historial)
 * c) Filtro local de cambio (< 2% aborta)
 * d) Compresión/recorte (1024px, JPEG 75%, frame activo)
 * e) Polling inteligente (pausa automática tras 3 ciclos sin actividad)
 */
export async function runMonitorCycle({ forceVision = false } = {}) {
  if (cycleRunning) {
    return { skipped: true, reason: 'ciclo_en_progreso', status: getMonitorStatus() };
  }

  cycleRunning = true;
  state.totalCycles += 1;
  state.lastRunAt = new Date().toISOString();
  state.lastError = null;

  try {
    // 1. Texto primero: consultar ventanas en el espacio activo vía Yabai
    const yabaiRes = await yabaiBridge.queryWindowsSpace();
    const windowsText = yabaiBridge.formatWindowsSummary(yabaiRes);
    const currentSignature = JSON.stringify(
      (yabaiRes.windows || []).map((w) => [w.id, w.app, w.title, w.focused])
    );

    const windowChanged = state.lastWindowSignature !== null && currentSignature !== state.lastWindowSignature;
    state.lastWindowSignature = currentSignature;

    // 2. Captura comprimida y recortada a la ventana enfocada según Yabai
    const capture = await macBridge.tomarCaptura({
      cropToActiveWindow: true,
      maxWidth: 1024,
      quality: 75
    });

    if (!capture.ok) {
      state.lastError = capture.output;
      return { ok: false, error: capture.output, status: getMonitorStatus() };
    }

    const screenFile = capture.filePath || defaultScreenPath;

    // 3. Filtro local de cambios: abortar si el cambio es menor al 2%
    const diff = await compareScreenshot(screenFile, { thresholdPercent: DIFF_THRESHOLD_PERCENT });
    state.lastDiffPercent = diff.diffPercent;

    if (!diff.changed && !windowChanged && !forceVision) {
      state.skippedByDiff += 1;
      state.idleCycles += 1;

      // 4. Polling inteligente: pausar automáticamente tras 3 ciclos consecutivos sin actividad
      if (state.idleCycles >= MAX_IDLE_CYCLES_BEFORE_PAUSE) {
        state.status = 'paused_idle';
        if (timerHandle) {
          clearTimeout(timerHandle);
          timerHandle = null;
        }
        return {
          ok: true,
          skipped: true,
          reason: `pausado_por_inactividad_${state.idleCycles}_ciclos`,
          diffPercent: diff.diffPercent,
          status: getMonitorStatus()
        };
      }

      // Espaciar progresivamente antes de llegar a la pausa (5m -> 10m -> 15m)
      state.intervalMs = BASE_INTERVAL_MS * (state.idleCycles + 1);

      return {
        ok: true,
        skipped: true,
        reason: diff.reason,
        diffPercent: diff.diffPercent,
        status: getMonitorStatus()
      };
    }

    // Hubo actividad: restablecer backoff e idleCycles
    state.idleCycles = 0;
    state.intervalMs = BASE_INTERVAL_MS;
    state.lastChangeAt = new Date().toISOString();

    // 5. Visión stateless: enviar solo la imagen actual sin historial y descartar el buffer
    const base64 = (await fs.promises.readFile(screenFile)).toString('base64');
    const analysis = await analyzeScreenStateless(
      'Revisión periódica de estado de la Mac.',
      base64,
      windowsText
    );

    state.visionCalls += 1;
    state.lastSummary = analysis.summary;

    return {
      ok: true,
      skipped: false,
      diffPercent: diff.diffPercent,
      windowChanged,
      summary: analysis.summary,
      status: getMonitorStatus()
    };
  } catch (error) {
    state.lastError = error.message;
    return { ok: false, error: error.message, status: getMonitorStatus() };
  } finally {
    cycleRunning = false;
  }
}

export function startMonitor() {
  state.status = 'running';
  state.idleCycles = 0;
  state.intervalMs = BASE_INTERVAL_MS;
  resetScreenDiff();
  scheduleNext();
  return getMonitorStatus();
}

export function pauseMonitor() {
  state.status = 'paused_manual';
  if (timerHandle) {
    clearTimeout(timerHandle);
    timerHandle = null;
  }
  return getMonitorStatus();
}

export function resumeMonitor() {
  state.status = 'running';
  state.idleCycles = 0;
  state.intervalMs = BASE_INTERVAL_MS;
  scheduleNext();
  return getMonitorStatus();
}

/**
 * Reactiva el monitor automáticamente si estaba en pausa por inactividad al recibir actividad del usuario.
 */
export function notifyActivity() {
  if (state.status === 'paused_idle') {
    resumeMonitor();
  } else if (state.status === 'running') {
    state.idleCycles = 0;
    state.intervalMs = BASE_INTERVAL_MS;
  }
}

export function getMonitorStatus() {
  return {
    ...state,
    baseIntervalMs: BASE_INTERVAL_MS,
    maxIdleCyclesBeforePause: MAX_IDLE_CYCLES_BEFORE_PAUSE,
    diffThresholdPercent: DIFF_THRESHOLD_PERCENT
  };
}

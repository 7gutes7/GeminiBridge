// server/shortcutRoutes.js
import express from 'express';
import * as defaultOrchestrator from './agent/orchestrator.js';
import {
  createRun,
  appendEvent,
  getRun,
  subscribe,
  isTerminal
} from './runs.js';

export const SHORTCUT_SESSION = 'shortcut';

let orchestratorImpl = defaultOrchestrator;

export function _setOrchestrator(mock) {
  orchestratorImpl = mock || defaultOrchestrator;
}

/**
 * Convierte texto posiblemente con Markdown a texto plano apto para lectura en voz alta por Siri.
 */
export function toSpokenText(str, max = 600) {
  if (str === null || str === undefined) return '';
  let text = String(str);

  // Bloques de código con triple backtick
  text = text.replace(/```[a-zA-Z0-9_-]*\n?/g, ' ').replace(/```/g, ' ');
  // Imágenes y enlaces markdown: ![alt](url) -> alt, [txt](url) -> txt
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Encabezados (#), citas (>) y listas (-, *, +, 1.) al inicio de línea
  text = text.replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/gm, '');
  // Formato inline: backticks, negritas, cursivas y subrayados
  text = text.replace(/`/g, '');
  text = text.replace(/\*\*|__/g, '');
  text = text.replace(/[*_]/g, '');
  // Colapsar saltos de línea y espacios múltiples
  text = text.replace(/\s+/g, ' ').trim();

  if (text.length > max) {
    return text.slice(0, max).trimEnd();
  }
  return text;
}

function findLastEvent(run, type) {
  if (!run?.events?.length) return null;
  for (let i = run.events.length - 1; i >= 0; i--) {
    if (run.events[i]?.type === type) {
      return run.events[i];
    }
  }
  return null;
}

function buildSpokenTextForRun(run) {
  if (!run) return 'No encontrado';

  if (run.status === 'done') {
    const finalEv = findLastEvent(run, 'final');
    const raw = finalEv?.text || finalEv?.reply || 'Tarea terminada.';
    return toSpokenText(raw, 600) || 'Tarea terminada.';
  }

  if (run.status === 'waiting_confirm') {
    const confirmEv = findLastEvent(run, 'confirm');
    const tool = confirmEv?.tool || confirmEv?.pendingConfirmation?.tool || 'esta acción';
    return `Necesito tu aprobación para ${tool}. Te mandé una notificación; apruébala en Next Bridge.`;
  }

  if (run.status === 'running') {
    return 'Sigo trabajando en eso. Te aviso por notificación cuando termine.';
  }

  if (run.status === 'error') {
    const errEv = findLastEvent(run, 'error');
    const shortMsg = toSpokenText(errEv?.text || errEv?.message || 'Error desconocido', 120);
    return `Hubo un error: ${shortMsg || 'Error desconocido'}`;
  }

  if (run.status === 'stopped') {
    return 'La tarea fue detenida.';
  }

  return 'Sigo trabajando en eso. Te aviso por notificación cuando termine.';
}

export const shortcutRouter = express.Router();

shortcutRouter.post('/run', async (req, res) => {
  const rawText = req.body?.text;
  const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
  if (trimmed.length < 1 || trimmed.length > 500) {
    return res.status(400).json({ text: 'Instrucción vacía' });
  }

  if (orchestratorImpl.isBusy(SHORTCUT_SESSION)) {
    return res.status(409).json({
      text: 'Estoy terminando otra tarea, intenta en un momento'
    });
  }

  const waitMs = Number(process.env.SHORTCUT_WAIT_MS) || 45000;
  const runId = createRun(SHORTCUT_SESSION, trimmed);

  const waitPromise = new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let unsubscribe = () => {};

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      resolve();
    };

    unsubscribe = subscribe(runId, () => {
      const current = getRun(runId);
      if (!current || isTerminal(current.status) || current.status === 'waiting_confirm') {
        finish();
      }
    });

    timer = setTimeout(finish, waitMs);
    timer.unref?.();
  });

  Promise.resolve()
    .then(() =>
      orchestratorImpl.run(SHORTCUT_SESSION, trimmed, (ev) => appendEvent(runId, ev))
    )
    .catch((err) => {
      if (err?._sseEmitted) return;
      appendEvent(runId, {
        type: 'error',
        text: err?.message || 'Error interno al ejecutar la instrucción.'
      });
    });

  await waitPromise;

  const run = getRun(runId);
  const status = run?.status || 'running';
  return res.status(200).json({
    text: buildSpokenTextForRun(run),
    runId,
    status
  });
});

shortcutRouter.get('/status/:runId', (req, res) => {
  const run = getRun(req.params.runId);
  if (!run || run.sessionId !== SHORTCUT_SESSION) {
    return res.status(404).json({ text: 'No encontrado' });
  }
  return res.status(200).json({
    text: buildSpokenTextForRun(run),
    status: run.status
  });
});

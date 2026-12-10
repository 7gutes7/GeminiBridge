// server/runs.js
import crypto from 'node:crypto';
import * as push from './push.js';

const MAX_BUFFER_EVENTS = 300;
const FINISHED_RUN_TTL_MS = 30 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;

const INLINE_KEYS = new Set(['base64', 'inlineData', 'data', 'dataUrl', 'dataURL']);

const runs = new Map();

export function isTerminal(status) {
  return status === 'done' || status === 'stopped' || status === 'error';
}

function isUrlReference(value) {
  return (
    typeof value === 'string' &&
    (value.startsWith('/') || value.startsWith('http://') || value.startsWith('https://'))
  );
}

function sanitizeEventForBuffer(event) {
  if (!event || event.type !== 'screenshot') {
    return event;
  }

  const copy = {};
  for (const [key, val] of Object.entries(event)) {
    if (INLINE_KEYS.has(key)) continue;
    if (key === 'image' && !isUrlReference(val)) continue;
    copy[key] = val;
  }
  return copy;
}

export function createRun(sessionId, message) {
  const runId = crypto.randomUUID();
  runs.set(runId, {
    runId,
    sessionId,
    message,
    status: 'running',
    events: [],
    nextSeq: 1,
    createdAt: Date.now(),
    finishedAt: null,
    listeners: new Set()
  });
  return runId;
}

export function getRun(runId) {
  return runs.get(runId);
}

export function getActiveRun(sessionId) {
  let latest = null;
  for (const run of runs.values()) {
    if (run.sessionId !== sessionId) continue;
    if (run.status !== 'running' && run.status !== 'waiting_confirm') continue;
    if (!latest || run.createdAt >= latest.createdAt) {
      latest = run;
    }
  }
  return latest;
}

export function subscribe(runId, fn) {
  const run = runs.get(runId);
  if (!run || typeof fn !== 'function') {
    return () => {};
  }
  run.listeners.add(fn);
  return () => {
    run.listeners.delete(fn);
  };
}

export function appendEvent(runId, event) {
  const run = runs.get(runId);
  if (!run) return null;

  const seq = run.nextSeq++;
  const liveEvent = { ...event, runId, seq };
  const bufferedEvent = sanitizeEventForBuffer(liveEvent);

  run.events.push(bufferedEvent);
  if (run.events.length > MAX_BUFFER_EVENTS) {
    run.events.shift();
  }

  const type = event?.type;
  if (type === 'confirm') {
    run.status = 'waiting_confirm';
    const tool = event?.tool || event?.pendingConfirmation?.tool || 'acción';
    const reason = event?.reason || event?.pendingConfirmation?.reason || 'Requiere confirmación';
    const actionId = event?.pendingConfirmation?.actionId || runId;
    push
      .notify({
        title: 'Next Bridge necesita tu aprobación',
        body: push.truncateBody(`${tool}: ${reason}`, 120),
        url: `/?run=${runId}`,
        tag: `confirm-${actionId}`
      })
      .catch(() => {});
  } else if (type === 'final') {
    run.status = 'done';
    run.finishedAt = Date.now();
    if (run.listeners.size === 0) {
      push
        .notify({
          title: 'Next Bridge',
          body: 'Tarea terminada',
          url: `/?run=${runId}`,
          tag: `done-${runId}`
        })
        .catch(() => {});
    }
  } else if (type === 'stopped') {
    run.status = 'stopped';
    run.finishedAt = Date.now();
  } else if (type === 'error') {
    run.status = 'error';
    run.finishedAt = Date.now();
    if (run.listeners.size === 0) {
      push
        .notify({
          title: 'Next Bridge',
          body: 'Hubo un error en la tarea',
          url: `/?run=${runId}`,
          tag: `done-${runId}`
        })
        .catch(() => {});
    }
  } else if (run.status === 'waiting_confirm') {
    run.status = 'running';
  }

  for (const listener of [...run.listeners]) {
    try {
      listener(liveEvent);
    } catch {
      // Un listener fallido no debe interrumpir al resto
    }
  }

  return liveEvent;
}

export function _cleanupNow(now = Date.now()) {
  let removed = 0;
  for (const [runId, run] of runs.entries()) {
    if (
      isTerminal(run.status) &&
      typeof run.finishedAt === 'number' &&
      now - run.finishedAt > FINISHED_RUN_TTL_MS
    ) {
      runs.delete(runId);
      removed++;
    }
  }
  return removed;
}

const cleanupTimer = setInterval(() => {
  _cleanupNow();
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref?.();

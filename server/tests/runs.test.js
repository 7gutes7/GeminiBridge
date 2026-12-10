// server/tests/runs.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRun,
  appendEvent,
  getActiveRun,
  getRun,
  subscribe,
  isTerminal,
  _cleanupNow
} from '../runs.js';

describe('server/runs.js - gestor de runs reanudables en memoria', () => {
  it('asigna seq incremental desde 1 y mantiene metadatos del run', () => {
    const runId = createRun('sess-seq', 'abre Safari');
    const run = getRun(runId);
    assert.ok(run);
    assert.equal(run.status, 'running');
    assert.equal(run.finishedAt, null);

    const e1 = appendEvent(runId, { type: 'thinking', text: 'Paso 1' });
    const e2 = appendEvent(runId, { type: 'action', tool: 'abrir_app' });
    const e3 = appendEvent(runId, { type: 'result', ok: true, text: 'Listo' });

    assert.equal(e1.seq, 1);
    assert.equal(e2.seq, 2);
    assert.equal(e3.seq, 3);
    assert.equal(e1.runId, runId);
    assert.equal(run.nextSeq, 4);
  });

  it('respeta buffer máximo de 300 eventos descartando los más viejos (350 -> 300, primero seq 51)', () => {
    const runId = createRun('sess-buf', 'tarea larga');
    for (let i = 1; i <= 350; i++) {
      appendEvent(runId, { type: 'thinking', text: `paso ${i}` });
    }
    const run = getRun(runId);
    assert.equal(run.events.length, 300);
    assert.equal(run.events[0].seq, 51);
    assert.equal(run.events[run.events.length - 1].seq, 350);
  });

  it('permite replay filtrando eventos del buffer con seq > after', () => {
    const runId = createRun('sess-replay', 'revisar ventanas');
    for (let i = 1; i <= 6; i++) {
      appendEvent(runId, { type: 'thinking', text: `ev ${i}` });
    }
    const run = getRun(runId);
    const replayed = run.events.filter((ev) => ev.seq > 4);
    assert.deepEqual(
      replayed.map((e) => e.seq),
      [5, 6]
    );
  });

  it('evento screenshot: elimina campos inline del buffer pero entrega el evento completo al listener en vivo', () => {
    const runId = createRun('sess-shot', 'toma captura');
    const liveReceived = [];
    const unsub = subscribe(runId, (ev) => liveReceived.push(ev));

    appendEvent(runId, {
      type: 'screenshot',
      tool: 'tomar_captura',
      id: 'shot-123',
      image: 'data:image/jpeg;base64,AAAA1234',
      base64: 'AAAA1234',
      inlineData: { mimeType: 'image/jpeg', data: 'AAAA1234' },
      dataUrl: 'data:image/jpeg;base64,AAAA1234',
      text: 'Captura actualizada'
    });

    // También probamos el formato real de orchestrator.js (referencia URL /api/screenshot/...)
    appendEvent(runId, {
      type: 'screenshot',
      tool: 'tomar_captura',
      image: '/api/screenshot/shot-456',
      text: 'Captura actualizada'
    });

    unsub();

    assert.equal(liveReceived.length, 2);
    assert.equal(liveReceived[0].base64, 'AAAA1234');
    assert.equal(liveReceived[0].image, 'data:image/jpeg;base64,AAAA1234');
    assert.ok(liveReceived[0].inlineData);

    const run = getRun(runId);
    const bufferedInline = run.events[0];
    assert.equal(bufferedInline.id, 'shot-123');
    assert.equal(bufferedInline.tool, 'tomar_captura');
    assert.equal('base64' in bufferedInline, false);
    assert.equal('inlineData' in bufferedInline, false);
    assert.equal('dataUrl' in bufferedInline, false);
    assert.equal('image' in bufferedInline, false);

    const bufferedRef = run.events[1];
    assert.equal(bufferedRef.image, '/api/screenshot/shot-456');
  });

  it('limpieza con _cleanupNow borra runs terminados antiguos (>30 min) y conserva runs activos', () => {
    const activeId = createRun('sess-clean-a', 'activo');
    const doneId = createRun('sess-clean-b', 'terminado');
    appendEvent(doneId, { type: 'final', text: 'Hecho' });

    const doneRun = getRun(doneId);
    assert.equal(isTerminal(doneRun.status), true);
    assert.ok(typeof doneRun.finishedAt === 'number');

    const future = doneRun.finishedAt + 31 * 60 * 1000;
    const removed = _cleanupNow(future);
    assert.ok(removed >= 1);
    assert.equal(getRun(doneId), undefined);
    assert.ok(getRun(activeId));
  });

  it('aísla getActiveRun por sessionId', () => {
    const runA = createRun('sess-iso-A', 'tarea A');
    const runB = createRun('sess-iso-B', 'tarea B');

    assert.equal(getActiveRun('sess-iso-A')?.runId, runA);
    assert.equal(getActiveRun('sess-iso-B')?.runId, runB);
    assert.equal(getActiveRun('sess-iso-C'), null);

    appendEvent(runA, { type: 'final', text: 'listo A' });
    assert.equal(getActiveRun('sess-iso-A'), null);
    assert.equal(getActiveRun('sess-iso-B')?.runId, runB);
  });

  it('actualiza status en transiciones confirm -> waiting_confirm -> running -> done / stopped / error', () => {
    const runId = createRun('sess-status', 'ejecutar comando');
    const run = getRun(runId);
    assert.equal(run.status, 'running');

    appendEvent(runId, {
      type: 'confirm',
      tool: 'ejecutar_comando_shell',
      reason: 'Requiere confirmación',
      pendingConfirmation: { actionId: 'act-1' },
      text: 'Confirma acción'
    });
    assert.equal(run.status, 'waiting_confirm');
    assert.equal(isTerminal(run.status), false);
    assert.equal(getActiveRun('sess-status')?.runId, runId);

    appendEvent(runId, { type: 'action', tool: 'ejecutar_comando_shell', text: 'Ejecutando' });
    assert.equal(run.status, 'running');

    appendEvent(runId, { type: 'final', text: 'Completado' });
    assert.equal(run.status, 'done');
    assert.equal(isTerminal(run.status), true);
    assert.ok(typeof run.finishedAt === 'number');

    const stoppedId = createRun('sess-status-2', 'parar');
    appendEvent(stoppedId, { type: 'stopped', text: 'Detenido' });
    assert.equal(getRun(stoppedId).status, 'stopped');
    assert.equal(isTerminal(getRun(stoppedId).status), true);

    const errId = createRun('sess-status-3', 'fallar');
    appendEvent(errId, { type: 'error', text: 'Fallo' });
    assert.equal(getRun(errId).status, 'error');
    assert.equal(isTerminal(getRun(errId).status), true);
  });
});

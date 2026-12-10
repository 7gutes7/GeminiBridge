import test from 'node:test';
import assert from 'node:assert/strict';
import { planBatch, shouldVerify } from '../agent/batching.js';

const UI = new Set(['atajo_teclado', 'escribir_texto', 'ax_pulsar', 'ax_escribir', 'desplazar']);
const c = (name) => ({ name });

test('planBatch: lote de 4 UI solo snapshot en la última', () => {
  const p = planBatch([c('atajo_teclado'), c('escribir_texto'), c('desplazar'), c('atajo_teclado')], UI);
  assert.deepEqual(p.map((x) => x.snapshotAfter), [false, false, false, true]);
});

test('planBatch: ax_pulsar tras UI pide refreshBefore', () => {
  const p = planBatch([c('atajo_teclado'), c('ax_pulsar')], UI);
  assert.equal(p[1].refreshBefore, true);
  assert.equal(p[0].refreshBefore, false);
  assert.equal(p[1].snapshotAfter, true);
});

test('planBatch: sin Ui previa no refresca; no-UI no hace snapshot', () => {
  const p = planBatch([c('ver_pantalla_ax'), c('ax_pulsar'), c('leer_portapapeles')], UI);
  assert.deepEqual(p.map((x) => x.refreshBefore), [false, false, false]);
  assert.deepEqual(p.map((x) => x.snapshotAfter), [false, true, false]);
  assert.deepEqual(planBatch([], UI), []);
});

test('shouldVerify', () => {
  const base = { actionsExecuted: 3, maxActions: 15, lastResultOk: true, hadAxDiff: true };
  assert.equal(shouldVerify({ ...base, mode: 'auto' }), false);
  assert.equal(shouldVerify({ ...base, mode: 'auto', actionsExecuted: 6 }), true);
  assert.equal(shouldVerify({ ...base, mode: 'auto', lastResultOk: false }), true);
  assert.equal(shouldVerify({ ...base, mode: 'auto', hadAxDiff: false }), true);
  assert.equal(shouldVerify({ ...base, mode: 'always' }), true);
  assert.equal(shouldVerify({ ...base, mode: 'never', lastResultOk: false }), false);
  for (const mode of ['auto', 'always', 'never']) {
    assert.equal(shouldVerify({ ...base, mode, actionsExecuted: 0 }), false);
    assert.equal(shouldVerify({ ...base, mode, actionsExecuted: 15 }), false);
  }
});

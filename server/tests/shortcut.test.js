// server/tests/shortcut.test.js
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

import { requireShortcutToken } from '../shortcutAuth.js';
import {
  shortcutRouter,
  toSpokenText,
  _setOrchestrator
} from '../shortcutRoutes.js';
import { createRun } from '../runs.js';
import { clearAuthFailures } from '../auth.js';

describe('server/shortcutAuth.js + server/shortcutRoutes.js', () => {
  let server;
  let baseUrl;
  const savedEnv = {};
  const VALID_TOKEN = 'a'.repeat(64);

  before(async () => {
    const app = express();
    app.use('/api/shortcut', express.json({ limit: '8kb' }), requireShortcutToken, shortcutRouter);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    _setOrchestrator(null);
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    savedEnv.SHORTCUT_TOKEN = process.env.SHORTCUT_TOKEN;
    savedEnv.SHORTCUT_WAIT_MS = process.env.SHORTCUT_WAIT_MS;
    process.env.SHORTCUT_TOKEN = VALID_TOKEN;
    process.env.SHORTCUT_WAIT_MS = '2000';
    clearAuthFailures('127.0.0.1');
    clearAuthFailures('::ffff:127.0.0.1');
    _setOrchestrator({
      isBusy: () => false,
      run: async (_sessionId, _msg, emit) => {
        emit({ type: 'final', text: 'Hecho.' });
      }
    });
  });

  afterEach(() => {
    if (savedEnv.SHORTCUT_TOKEN === undefined) delete process.env.SHORTCUT_TOKEN;
    else process.env.SHORTCUT_TOKEN = savedEnv.SHORTCUT_TOKEN;

    if (savedEnv.SHORTCUT_WAIT_MS === undefined) delete process.env.SHORTCUT_WAIT_MS;
    else process.env.SHORTCUT_WAIT_MS = savedEnv.SHORTCUT_WAIT_MS;

    clearAuthFailures('127.0.0.1');
    clearAuthFailures('::ffff:127.0.0.1');
    _setOrchestrator(null);
  });

  it('token ausente o corto (<32) devuelve 503 {text: "Atajo deshabilitado"}', async () => {
    delete process.env.SHORTCUT_TOKEN;
    const resMissing = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'hola' })
    });
    assert.equal(resMissing.status, 503);
    assert.deepEqual(await resMissing.json(), { text: 'Atajo deshabilitado' });

    process.env.SHORTCUT_TOKEN = 'demasiado-corto';
    const resShort = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer demasiado-corto',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'hola' })
    });
    assert.equal(resShort.status, 503);
    assert.deepEqual(await resShort.json(), { text: 'Atajo deshabilitado' });
  });

  it('bearer incorrecto devuelve 401 {text: "No autorizado"}', async () => {
    const res = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${'b'.repeat(64)}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'hola' })
    });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { text: 'No autorizado' });
  });

  it('bearer correcto + texto vacío devuelve 400 {text: "Instrucción vacía"}', async () => {
    const res = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: '   ' })
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { text: 'Instrucción vacía' });
  });

  it('toSpokenText y POST /run limpian markdown y recortan respuestas de 600+ caracteres a <= 600', async () => {
    const mdSample = '# Título\n> Cita con **negrita**, *cursiva*, `código` y [enlace](https://example.com)\n- Item 1\n2. Item 2';
    const spokenDirect = toSpokenText(mdSample);
    assert.ok(!/[`*_#>\[\]]/.test(spokenDirect));
    assert.ok(spokenDirect.includes('enlace'));
    assert.ok(!spokenDirect.includes('https://example.com'));

    const longMarkdown = `# Resumen\n- **Paso**: ` + '`comando` '.repeat(120) + '[ver](https://example.com)';
    _setOrchestrator({
      isBusy: () => false,
      run: async (_sessionId, _msg, emit) => {
        emit({ type: 'final', text: longMarkdown });
      }
    });

    const res = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'dame un resumen largo' })
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'done');
    assert.ok(typeof data.runId === 'string' && data.runId.length > 0);
    assert.ok(data.text.length <= 600);
    assert.ok(!/[`*_#>]/.test(data.text));
  });

  it('GET /status/:runId de un run con sessionId distinto a "shortcut" devuelve 404', async () => {
    const otherRunId = createRun('otra-sesion-normal', 'mensaje privado');
    const res = await fetch(`${baseUrl}/api/shortcut/status/${otherRunId}`, {
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`
      }
    });
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { text: 'No encontrado' });
  });

  it('cuando el orquestador está ocupado devuelve 409', async () => {
    _setOrchestrator({
      isBusy: () => true,
      run: async () => {}
    });

    const res = await fetch(`${baseUrl}/api/shortcut/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'abre Notas' })
    });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), {
      text: 'Estoy terminando otra tarea, intenta en un momento'
    });
  });
});

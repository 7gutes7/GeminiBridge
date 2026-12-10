// server/tests/telemetry.test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectIndex,
  buildTelemetrySystemPrompt,
  getDetailedProjectContext
} from '../telemetryContext.js';
import { chat as telemetryChat, resetSession } from '../telemetryService.js';
import { getOrusGatewayConfig, chatViaOrusGateway } from '../orusGateway.js';

describe('Telemetry - índice vivo de proyectos y contexto ORUS', () => {
  it('arma el índice agrupado por empresa con los 6 campos requeridos y sin LEVA', () => {
    const snapshot = buildProjectIndex();
    assert.equal(snapshot.zcontextAvailable, true);
    assert.ok(snapshot.counts.total >= 15);
    assert.ok(snapshot.counts.conMaestro >= 6);

    const ids = new Set(snapshot.projects.map((p) => p.id));
    for (const expectedId of [
      'vector-inside',
      'syborx',
      'integritus',
      'lealtix',
      'vector-community',
      'gemini-bridge'
    ]) {
      assert.ok(ids.has(expectedId), `Falta el nodo ${expectedId}`);
    }

    for (const p of snapshot.projects) {
      assert.ok(snapshot.empresas.includes(p.empresa), `Empresa inesperada: ${p.empresa}`);
      assert.ok(p.nombre && typeof p.nombre === 'string');
      assert.ok(p.estado && typeof p.estado === 'string');
      assert.ok(Array.isArray(p.alertas));
      assert.ok(Array.isArray(p.avances));
      assert.ok(p.cronograma && typeof p.cronograma.resumen === 'string');
      assert.ok(!p.id.toLowerCase().includes('leva') && !p.nombre.toLowerCase().includes('leva'));
    }
  });

  it('construye el system prompt de Telemetry con contexto ORUS y proyectos', () => {
    const snapshot = buildProjectIndex();
    const prompt = buildTelemetrySystemPrompt(snapshot);
    assert.match(prompt, /Eres Telemetry/);
    assert.match(prompt, /Contexto general de ORUS/);
    assert.match(prompt, /Vector Inside/);
    assert.match(prompt, /GeminiBridge/);
  });

  it('degrada sin lanzar error si Zcontext no existe', () => {
    const snapshot = buildProjectIndex('/ruta/inexistente/Zcontext');
    assert.equal(snapshot.zcontextAvailable, false);
    assert.deepEqual(snapshot.projects, []);
    assert.equal(snapshot.counts.total, 0);
  });

  it('telemetryChat devuelve error claro si falta GEMINI_API_KEY', async () => {
    resetSession('test-telemetry-sess');
    const res = await telemetryChat('test-telemetry-sess', '¿Cuál es el estado?', { env: {} });
    assert.equal(res.ok, false);
    assert.match(res.error, /GEMINI_API_KEY/);
  });

  it('getDetailedProjectContext extrae MAESTRO completo y conexiones para el nodo clicado', () => {
    const detail = getDetailedProjectContext('integritus');
    assert.match(detail, /DETALLE PROFUNDO DEL NODO SELECCIONADO \(IntegritUS\)/);
    assert.match(detail, /Integrity Nexus 360/);
    assert.match(detail, /producto_de/);

    assert.equal(getDetailedProjectContext('nodo-inexistente'), '');
    assert.equal(getDetailedProjectContext('leva'), '');
  });

  it('getOrusGatewayConfig y chatViaOrusGateway envían al gateway LiteLLM con alias maestra-alto', async () => {
    const cfg = getOrusGatewayConfig({
      ORUS_GATEWAY_URL: 'http://127.0.0.1:4000/',
      ORUS_GATEWAY_KEY: 'sk-orus-test',
      TELEMETRY_PROVIDER: 'ORUS'
    });
    assert.deepEqual(cfg, {
      configured: true,
      url: 'http://127.0.0.1:4000',
      model: 'maestra-alto',
      apiKey: 'sk-orus-test',
      providerMode: 'orus'
    });

    let captured = null;
    const mockFetch = async (url, opts) => {
      captured = { url, opts, body: JSON.parse(opts.body) };
      return {
        ok: true,
        json: async () => ({
          model: 'maestra-alto',
          choices: [{ message: { content: 'Respuesta desde ORUS Gateway' } }]
        })
      };
    };

    const res = await chatViaOrusGateway({
      systemInstruction: 'Eres Telemetry',
      history: [{ role: 'user', parts: [{ text: 'Hola ORUS' }] }],
      env: { ORUS_GATEWAY_URL: 'http://127.0.0.1:4000', ORUS_GATEWAY_KEY: 'sk-orus-test' },
      fetchImpl: mockFetch
    });

    assert.equal(captured.url, 'http://127.0.0.1:4000/v1/chat/completions');
    assert.equal(captured.opts.headers.Authorization, 'Bearer sk-orus-test');
    assert.equal(captured.body.model, 'maestra-alto');
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'orus-gateway');
    assert.equal(res.reply, 'Respuesta desde ORUS Gateway');
  });

  it('telemetryChat enruta a ORUS Gateway y alimenta telemetry-feed.jsonl redactando secretos', async () => {
    resetSession('test-orus-feed');
    const tmpFeed = path.join(os.tmpdir(), `telemetry-feed-${Date.now()}.jsonl`);

    const mockFetch = async () => ({
      ok: true,
      json: async () => ({
        model: 'maestra-alto',
        choices: [{ message: { content: 'Estado de IntegritUS verificado.' } }]
      })
    });

    const res = await telemetryChat('test-orus-feed', 'Revisa IntegritUS con password=secreto', {
      projectId: 'integritus',
      env: { ORUS_GATEWAY_URL: 'http://127.0.0.1:4000', TELEMETRY_PROVIDER: 'auto' },
      fetchImpl: mockFetch,
      feedPath: tmpFeed
    });

    assert.equal(res.ok, true);
    assert.equal(res.provider, 'orus-gateway');
    assert.equal(res.model, 'maestra-alto');

    const lines = fs.readFileSync(tmpFeed, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.project, 'integritus');
    assert.equal(parsed.provider, 'orus-gateway');
    assert.equal(parsed.input, '[contenido sensible redactado]');
    assert.equal(parsed.reply, 'Estado de IntegritUS verificado.');
    fs.unlinkSync(tmpFeed);
  });

  it('TELEMETRY_PROVIDER=orus sin ORUS_GATEWAY_URL devuelve error claro', async () => {
    resetSession('test-orus-missing');
    const res = await telemetryChat('test-orus-missing', 'hola', {
      env: { TELEMETRY_PROVIDER: 'orus' }
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /ORUS_GATEWAY_URL/);
  });
});

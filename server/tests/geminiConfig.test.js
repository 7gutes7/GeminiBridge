// server/tests/geminiConfig.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getGeminiConfig,
  pingGemini,
  getFallbackModels,
  generateContentWithRetry
} from '../geminiAgent.js';

describe('server/geminiAgent.js - configuración y estado de Gemini', () => {
  it('detecta GEMINI_API_KEY vacía o de ejemplo como no configurada', () => {
    assert.deepEqual(getGeminiConfig({}), {
      configured: false,
      model: 'gemini-4-neon',
      thinkingLevel: 'MEDIUM'
    });

    assert.deepEqual(
      getGeminiConfig({ GEMINI_API_KEY: 'tu_clave_de_google_ai_studio' }),
      {
        configured: false,
        model: 'gemini-4-neon',
        thinkingLevel: 'MEDIUM'
      }
    );
  });

  it('acepta claves válidas (incluyendo formato AQ. de AI Studio) y normaliza thinkingLevel', () => {
    const cfg = getGeminiConfig({
      GEMINI_API_KEY: '  AQ.Ab8RN6EjemploValido1234567890  ',
      GEMINI_MODEL: '  gemini-4-neon  ',
      GEMINI_THINKING_LEVEL: '  low  '
    });

    assert.deepEqual(cfg, {
      configured: true,
      model: 'gemini-4-neon',
      thinkingLevel: 'LOW'
    });

    const invalidLevelCfg = getGeminiConfig({
      GEMINI_API_KEY: 'AQ.Ab8RN6EjemploValido1234567890',
      GEMINI_THINKING_LEVEL: 'invalido'
    });
    assert.equal(invalidLevelCfg.thinkingLevel, 'MEDIUM');
  });

  it('pingGemini devuelve ok:false inmediatamente cuando no hay API key', async () => {
    const res = await pingGemini({ GEMINI_API_KEY: '' });
    assert.equal(res.ok, false);
    assert.equal(res.configured, false);
    assert.equal(res.model, 'gemini-4-neon');
    assert.equal(res.thinkingLevel, 'MEDIUM');
    assert.match(res.error, /GEMINI_API_KEY/);
  });

  it('getFallbackModels devuelve defaults, acepta CSV y excluye el modelo primario', () => {
    assert.deepEqual(getFallbackModels('gemini-4-neon', {}), [
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.8-flash'
    ]);

    assert.deepEqual(
      getFallbackModels('gemini-3.5-flash', {
        GEMINI_FALLBACK_MODEL: 'gemini-3.5-flash, gemini-3.5-flash-lite, gemini-3.8-flash, gemini-3.5-flash-lite'
      }),
      ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
    );
  });

  it('generateContentWithRetry hace fallback automático ante error 429 y limpia thinkingConfig en 2.5', async () => {
    const calls = [];
    const mockAi = {
      models: {
        generateContent: async (params) => {
          calls.push(params);
          if (params.model === 'gemini-4-neon') {
            const err = new Error('Quota exceeded on Free Tier');
            err.status = 429;
            throw err;
          }
          return { text: 'Respuesta desde respaldo' };
        }
      }
    };

    const res = await generateContentWithRetry(
      mockAi,
      {
        model: 'gemini-4-neon',
        contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
        config: {
          systemInstruction: 'test',
          thinkingConfig: { thinkingLevel: 'MEDIUM' }
        }
      },
      2,
      10,
      { fallbackModels: ['gemini-2.5-flash'] }
    );

    assert.equal(calls.length, 2);
    assert.equal(calls[0].model, 'gemini-4-neon');
    assert.equal(calls[1].model, 'gemini-2.5-flash');
    assert.equal('thinkingConfig' in calls[1].config, false);
    assert.equal(calls[1].config.systemInstruction, 'test');
    assert.equal(res._usedModel, 'gemini-2.5-flash');
    assert.equal(res.text, 'Respuesta desde respaldo');
  });
});

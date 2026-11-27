// server/tests/history.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { trimHistory, stripInlineData, assertValid } from '../history.js';

describe('server/history.js', () => {
  describe('trimHistory', () => {
    it('recorta a los últimos maxTurns turnos completos sin partir pares functionCall/functionResponse', () => {
      const history = [
        // Turno 1 (con tool call)
        { role: 'user', parts: [{ text: 'Abre Safari' }] },
        {
          role: 'model',
          parts: [
            { thoughtSignature: 'sig-turn-1', text: 'Abriendo...' },
            { functionCall: { name: 'abrir_app', args: { nombre: 'Safari' } } }
          ]
        },
        {
          role: 'user',
          parts: [{ functionResponse: { name: 'abrir_app', response: { ok: true } } }]
        },
        { role: 'model', parts: [{ text: 'Safari abierto.' }] },
        // Turno 2
        { role: 'user', parts: [{ text: 'Lista ventanas' }] },
        {
          role: 'model',
          parts: [{ functionCall: { name: 'consultar_ventanas_yabai', args: {} } }]
        },
        {
          role: 'user',
          parts: [{ functionResponse: { name: 'consultar_ventanas_yabai', response: { ok: true } } }]
        },
        { role: 'model', parts: [{ thoughtSignature: 'sig-turn-2', text: 'Ventanas listas.' }] },
        // Turno 3
        { role: 'user', parts: [{ text: 'Hola' }] },
        { role: 'model', parts: [{ text: 'Hola, listo.' }] }
      ];

      const trimmed = trimHistory(history, 2);
      assert.equal(trimmed[0].role, 'user');
      assert.equal(trimmed[0].parts[0].text, 'Lista ventanas');
      assert.equal(trimmed.length, 6);
      assert.equal(trimmed[3].parts[0].thoughtSignature, 'sig-turn-2');
      assert.doesNotThrow(() => assertValid(trimmed));
    });

    it('nunca empieza en role model ni en functionResponse aunque haya menos turnos que maxTurns', () => {
      const history = [
        { role: 'model', parts: [{ functionCall: { name: 'tomar_captura', args: {} } }] },
        { role: 'user', parts: [{ functionResponse: { name: 'tomar_captura', response: { ok: true } } }] },
        { role: 'model', parts: [{ text: 'Captura vieja.' }] },
        { role: 'user', parts: [{ text: 'Primer turno real' }] },
        { role: 'model', parts: [{ text: 'Respuesta real' }] }
      ];

      const trimmed = trimHistory(history, 8);
      assert.equal(trimmed.length, 2);
      assert.equal(trimmed[0].role, 'user');
      assert.equal(trimmed[0].parts[0].text, 'Primer turno real');
    });

    it('devuelve arreglo vacío si no hay turnos de usuario con texto', () => {
      const history = [
        { role: 'model', parts: [{ text: 'Huérfano' }] },
        { role: 'user', parts: [{ functionResponse: { name: 'ping', response: { ok: true } } }] }
      ];

      assert.deepEqual(trimHistory(history, 8), []);
    });
  });

  describe('stripInlineData', () => {
    it('elimina todas las partes inlineData del historial sin mutar el original', () => {
      const history = [
        {
          role: 'user',
          parts: [
            { text: 'Mira esto' },
            { inlineData: { mimeType: 'image/jpeg', data: 'BASE64_1' } }
          ]
        },
        {
          role: 'model',
          parts: [
            { thoughtSignature: 'sig-keep', text: 'Analizado' },
            { functionCall: { name: 'tomar_captura', args: {} } }
          ]
        },
        {
          role: 'user',
          parts: [
            { functionResponse: { name: 'tomar_captura', response: { ok: true } } },
            { inlineData: { mimeType: 'image/jpeg', data: 'BASE64_2' } }
          ]
        }
      ];

      const stripped = stripInlineData(history);

      // El original no se muta
      assert.equal(history[0].parts.length, 2);
      assert.equal(history[2].parts.length, 2);

      // El resultado no contiene ninguna parte inlineData
      for (const msg of stripped) {
        for (const part of msg.parts) {
          assert.equal(part.inlineData, undefined);
        }
      }
      assert.equal(stripped[0].parts.length, 1);
      assert.equal(stripped[0].parts[0].text, 'Mira esto');
      assert.equal(stripped[1].parts[0].thoughtSignature, 'sig-keep');
      assert.equal(stripped[2].parts.length, 1);
      assert.ok(stripped[2].parts[0].functionResponse);
    });
  });

  describe('assertValid', () => {
    it('acepta historiales válidos incluyendo múltiples functionCalls en un turno', () => {
      const valid = [
        { role: 'user', parts: [{ text: 'Haz dos cosas' }] },
        {
          role: 'model',
          parts: [
            { functionCall: { name: 'a', args: {} } },
            { functionCall: { name: 'b', args: {} } }
          ]
        },
        {
          role: 'user',
          parts: [
            { functionResponse: { name: 'a', response: { ok: true } } },
            { functionResponse: { name: 'b', response: { ok: true } } }
          ]
        },
        { role: 'model', parts: [{ text: 'Hecho' }] }
      ];

      assert.equal(assertValid([]), true);
      assert.equal(assertValid(valid), true);
    });

    it('detecta functionCall huérfano al final del historial', () => {
      const invalid = [
        { role: 'user', parts: [{ text: 'Abre Terminal' }] },
        { role: 'model', parts: [{ functionCall: { name: 'abrir_app', args: { nombre: 'Terminal' } } }] }
      ];

      assert.throws(() => assertValid(invalid), /functionCall/);
    });

    it('detecta desajuste en cantidad de functionResponse o functionResponse huérfano', () => {
      const mismatch = [
        { role: 'user', parts: [{ text: 'Dos llamadas' }] },
        {
          role: 'model',
          parts: [
            { functionCall: { name: 'a', args: {} } },
            { functionCall: { name: 'b', args: {} } }
          ]
        },
        {
          role: 'user',
          parts: [{ functionResponse: { name: 'a', response: { ok: true } } }]
        }
      ];
      assert.throws(() => assertValid(mismatch), /functionResponse/);

      const orphanResponse = [
        { role: 'user', parts: [{ text: 'Hola' }] },
        { role: 'user', parts: [{ functionResponse: { name: 'a', response: { ok: true } } }] }
      ];
      assert.throws(() => assertValid(orphanResponse), /huérfano/);
    });
  });
});

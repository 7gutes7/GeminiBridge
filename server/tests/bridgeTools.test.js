// server/tests/bridgeTools.test.js — solo funciones puras (sin ejecutar comandos de macOS).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, loadPolicy, containsSensitiveText } from '../policy.js';
import { normToPixels, extractChatTextFromSnapshot, CLAUDE_BUNDLE_ID } from '../bridgeUtils.js';
import { parseYabaiWindows } from '../yabaiBridge.js';
import { functionDeclarations } from '../geminiAgent.js';

const policy = loadPolicy();

describe('containsSensitiveText', () => {
  it('detecta patrones denyTextPatterns', () => {
    assert.equal(containsSensitiveText('mi password es 123', policy).sensitive, true);
  });
  it('tarjeta con Luhn válida sí; número cualquiera no', () => {
    assert.equal(containsSensitiveText('4111 1111 1111 1111', policy).sensitive, true);
    assert.equal(containsSensitiveText('4111-1111-1111-1111', policy).sensitive, true);
    assert.equal(containsSensitiveText('1234 5678 9012 3456', policy).sensitive, false);
    assert.equal(containsSensitiveText('pedido 1234567890123', policy).sensitive, false);
  });
  it('frase semilla de 12 palabras', () => {
    const seed = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    assert.equal(containsSensitiveText(seed, policy).sensitive, true);
    assert.equal(containsSensitiveText('uno dos tres cuatro cinco', policy).sensitive, false);
  });
  it('texto normal no es sensible', () => {
    assert.equal(containsSensitiveText('Hola, revisa el commit de ayer.', policy).sensitive, false);
    assert.equal(containsSensitiveText('', policy).sensitive, false);
  });
});

describe('normToPixels', () => {
  it('redondea y hace clamp 0–1000', () => {
    assert.deepEqual(normToPixels(500, 500, { width: 1440, height: 900 }), { x: 720, y: 450 });
    assert.deepEqual(normToPixels(333, 777, { width: 1440, height: 900 }), { x: 480, y: 699 });
    assert.deepEqual(normToPixels(-50, 2000, { width: 1440, height: 900 }), { x: 0, y: 900 });
    assert.equal(normToPixels('a', 1, { width: 10, height: 10 }), null);
  });
});

describe('parseYabaiWindows', () => {
  it('mapea space/display/id y filtra ocultas', () => {
    const out = parseYabaiWindows([
      { id: 7, app: 'Safari', title: 'X', space: 2, display: 1, 'has-focus': true, 'is-visible': true, frame: { x: 1.4, y: 2, w: 100.6, h: 50 } },
      { id: 8, app: 'Hidden', 'is-hidden': true },
      { id: 9, title: 'sin app' }
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 7);
    assert.equal(out[0].space, 2);
    assert.equal(out[0].display, 1);
    assert.equal(out[0].focused, true);
    assert.deepEqual(out[0].frame, { x: 1, y: 2, w: 101, h: 50 });
    assert.deepEqual(parseYabaiWindows(null), []);
  });
});

describe('extractChatTextFromSnapshot', () => {
  const snap = {
    app: { name: 'Claude', bundleId: CLAUDE_BUNDLE_ID },
    windows: [],
    elements: [
      { id: 'e1', role: 'AXStaticText', title: '', value: 'Hola', enabled: true, focused: false, frameNorm: { x: 600, y: 100, w: 100, h: 20 } },
      { id: 'e2', role: 'AXButton', title: 'Enviar', value: '', enabled: true, focused: false, frameNorm: { x: 900, y: 900, w: 50, h: 20 } },
      { id: 'e3', role: 'AXTextArea', title: '', value: 'borrador', enabled: true, focused: true, frameNorm: { x: 100, y: 900, w: 700, h: 40 } },
      { id: 'e4', role: 'AXStaticText', title: 'Respuesta de Claude', value: '', enabled: true, focused: false, frameNorm: { x: 600, y: 200, w: 100, h: 20 } }
    ]
  };
  it('excluye el campo de entrada enfocado y botones', () => {
    assert.equal(extractChatTextFromSnapshot(snap, { bundleId: CLAUDE_BUNDLE_ID }), 'Hola\nRespuesta de Claude');
  });
  it('incluye el enfocado si excludeFocused=false', () => {
    assert.match(extractChatTextFromSnapshot(snap, { excludeFocused: false }), /borrador/);
  });
  it('recorta a los últimos maxChars y respeta bundleId', () => {
    assert.equal(extractChatTextFromSnapshot(snap, { maxChars: 5 }), 'laude');
    assert.equal(extractChatTextFromSnapshot(snap, { bundleId: 'otra.app' }), '');
    assert.equal(extractChatTextFromSnapshot(null, {}), '');
  });
});

describe('policy.evaluate con nuevas herramientas', () => {
  it('escribir_portapapeles con "password" -> deny', () => {
    const r = evaluate({ tool: 'escribir_portapapeles', args: { texto: 'mi password' }, context: {} }, policy, 'full');
    assert.equal(r.decision, 'deny');
  });
  it('enviar_prompt_claude normal en modo full -> allow', () => {
    const r = evaluate(
      { tool: 'enviar_prompt_claude', args: { prompt: 'Resume este texto' }, context: { frontBundleId: 'com.apple.finder', targetBundleId: CLAUDE_BUNDLE_ID } },
      policy,
      'full'
    );
    assert.equal(r.decision, 'allow');
  });
  it('enviar_prompt_claude con tarjeta en prompt -> deny', () => {
    const r = evaluate({ tool: 'enviar_prompt_claude', args: { prompt: 'usa 4111111111111111' }, context: {} }, policy, 'full');
    assert.equal(r.decision, 'deny');
  });
  it('leer_portapapeles -> allow', () => {
    assert.equal(evaluate({ tool: 'leer_portapapeles', args: {}, context: {} }, policy, 'full').decision, 'allow');
  });
});

describe('declaraciones de herramientas', () => {
  it('incluye las nuevas herramientas y "triple"', () => {
    const names = new Set(functionDeclarations.map((d) => d.name));
    for (const n of ['leer_portapapeles', 'escribir_portapapeles', 'mover_cursor', 'arrastrar_cursor', 'consultar_todas_ventanas', 'enviar_prompt_claude', 'leer_respuesta_claude', 'puente_prompt']) {
      assert.ok(names.has(n), n);
    }
    const clic = functionDeclarations.find((d) => d.name === 'clic_en_coordenadas');
    assert.match(clic.parameters.properties.tipo.description, /triple/);
  });
});

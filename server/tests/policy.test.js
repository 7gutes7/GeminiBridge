// server/tests/policy.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, loadPolicy } from '../policy.js';

const policy = loadPolicy();

describe('server/policy.js', () => {
  it('deniega cualquier acción sobre gestores de contraseñas (denyBundleIds)', () => {
    const res = evaluate(
      {
        tool: 'ax_pulsar',
        args: { id: 'e1' },
        context: { frontBundleId: 'com.apple.keychainaccess' }
      },
      policy
    );
    assert.equal(res.decision, 'deny');
  });

  it('deniega escribir en AXSecureTextField o secure_field', () => {
    const res = evaluate(
      {
        tool: 'ax_escribir',
        args: { id: 'e2', texto: 'miClave123' },
        context: { frontBundleId: 'com.apple.Safari', focusedRole: 'AXSecureTextField' }
      },
      policy
    );
    assert.equal(res.decision, 'deny');

    const res2 = evaluate(
      {
        tool: 'escribir_texto',
        args: { texto: 'abc' },
        context: { frontBundleId: 'com.apple.Safari', focusedRole: 'secure_field' }
      },
      policy
    );
    assert.equal(res2.decision, 'deny');
  });

  it('deniega textos que coinciden con denyTextPatterns', () => {
    const res = evaluate(
      {
        tool: 'escribir_texto',
        args: { texto: 'Aquí está mi seed phrase secreta' },
        context: { frontBundleId: 'com.apple.Notes' }
      },
      policy
    );
    assert.equal(res.decision, 'deny');
  });

  it('deniega URLs que coinciden con denyUrlPatterns', () => {
    const res = evaluate(
      {
        tool: 'ax_pulsar',
        args: { id: 'e4' },
        context: {
          frontBundleId: 'com.google.Chrome',
          url: 'https://www.paypal.com/signin'
        }
      },
      policy
    );
    assert.equal(res.decision, 'deny');
  });

  it('pide confirmación para herramientas en confirmTools', () => {
    const res = evaluate(
      {
        tool: 'ejecutar_comando_shell',
        args: { comando: 'ls' },
        context: { frontBundleId: 'com.apple.finder' }
      },
      policy
    );
    assert.equal(res.decision, 'confirm');
  });

  it('pide confirmación para atajos destructivos en confirmKeyCombos', () => {
    const res = evaluate(
      {
        tool: 'atajo_teclado',
        args: { tecla: 'q', modificadores: ['command'] },
        context: { frontBundleId: 'com.apple.Safari' }
      },
      policy
    );
    assert.equal(res.decision, 'confirm');
  });

  it('pide confirmación al escribir o pulsar teclas en Terminal (confirmBundleIds)', () => {
    const res = evaluate(
      {
        tool: 'escribir_texto',
        args: { texto: 'ls -la', presionar_enter: true },
        context: { frontBundleId: 'com.apple.Terminal' }
      },
      policy
    );
    assert.equal(res.decision, 'confirm');
  });

  it('pide confirmación si la app no está en allowedBundleIds', () => {
    const res = evaluate(
      {
        tool: 'abrir_app_bundle',
        args: { bundleId: 'com.example.Desconocida' },
        context: { frontBundleId: 'com.apple.finder' }
      },
      policy
    );
    assert.equal(res.decision, 'confirm');
  });

  it('permite acciones normales en apps permitidas (allow)', () => {
    const res = evaluate(
      {
        tool: 'ax_pulsar',
        args: { id: 'e3' },
        context: { frontBundleId: 'com.apple.finder', focusedRole: 'AXButton' }
      },
      policy
    );
    assert.equal(res.decision, 'allow');
  });

  it('permite leer_respuesta_antigravity como herramienta de solo lectura (allow)', () => {
    const res = evaluate(
      {
        tool: 'leer_respuesta_antigravity',
        args: {},
        context: { frontBundleId: 'com.apple.Safari' }
      },
      policy
    );
    assert.equal(res.decision, 'allow');
  });
});

// server/tests/perception.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeElements } from '../perception.js';

describe('server/perception.js', () => {
  it('normaliza frames a 0–1000, acota bordes y trunca value a 80 caracteres', () => {
    const longValue = 'a'.repeat(120);
    const raw = [
      {
        path: [0, 1],
        role: 'AXTextField',
        title: 'Buscar',
        value: longValue,
        enabled: true,
        focused: true,
        frame: { x: 720, y: 450, w: 360, h: 90 }
      },
      {
        path: [0, 2],
        role: 'AXButton',
        title: 'Aceptar',
        value: null,
        enabled: true,
        focused: false,
        frame: { x: -20, y: 0, w: 120, h: 45 }
      }
    ];

    const normalized = normalizeElements(raw, { width: 1440, height: 900 });
    assert.equal(normalized.length, 2);

    assert.equal(normalized[0].id, 'e1');
    assert.deepEqual(normalized[0].frameNorm, { x: 500, y: 500, w: 250, h: 100 });
    assert.equal(normalized[0].value.length, 80);
    assert.equal(normalized[0].focused, true);

    assert.equal(normalized[1].id, 'e2');
    assert.equal(normalized[1].frameNorm.x, 0);
    assert.equal(normalized[1].frameNorm.w, 69);
  });

  it('enmascara AXSecureTextField como secure_field con value null', () => {
    const raw = [
      {
        path: [0, 0],
        role: 'AXSecureTextField',
        title: 'Contraseña',
        value: 'secreto-no-debe-salir',
        enabled: true,
        focused: false,
        frame: { x: 100, y: 100, w: 200, h: 30 }
      }
    ];

    const normalized = normalizeElements(raw, { width: 1440, height: 900 });
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].role, 'secure_field');
    assert.equal(normalized[0].value, null);
  });

  it('descarta elementos fuera de pantalla o sin dimensiones válidas', () => {
    const raw = [
      {
        role: 'AXButton',
        title: 'Fuera izquierda',
        frame: { x: -200, y: 50, w: 100, h: 40 }
      },
      {
        role: 'AXButton',
        title: 'Fuera derecha',
        frame: { x: 1440, y: 50, w: 100, h: 40 }
      },
      {
        role: 'AXButton',
        title: 'Fuera abajo',
        frame: { x: 100, y: 900, w: 100, h: 40 }
      },
      {
        role: 'AXButton',
        title: 'Cero ancho',
        frame: { x: 100, y: 100, w: 0, h: 40 }
      },
      {
        role: 'AXButton',
        title: 'Visible',
        frame: { x: 10, y: 10, w: 80, h: 30 }
      }
    ];

    const normalized = normalizeElements(raw, { width: 1440, height: 900 });
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].title, 'Visible');
    assert.equal(normalized[0].id, 'e1');
  });

  it('limita a 150 elementos priorizando focused, accionables con título y luego texto', () => {
    const raw = [];

    for (let i = 0; i < 100; i++) {
      raw.push({
        role: 'AXStaticText',
        title: `Texto ${i}`,
        focused: false,
        frame: { x: 10, y: 10, w: 100, h: 20 }
      });
    }

    for (let i = 0; i < 60; i++) {
      raw.push({
        role: 'AXButton',
        title: `Botón ${i}`,
        focused: false,
        frame: { x: 20, y: 20, w: 80, h: 30 }
      });
    }

    raw.push({
      role: 'AXTextField',
      title: 'Campo enfocado',
      focused: true,
      frame: { x: 30, y: 30, w: 200, h: 30 }
    });

    const normalized = normalizeElements(raw, { width: 1440, height: 900 }, 150);
    assert.equal(normalized.length, 150);
    assert.equal(normalized[0].id, 'e1');
    assert.equal(normalized[0].title, 'Campo enfocado');
    assert.equal(normalized[0].focused, true);

    // Los 60 botones con título deben entrar antes que los AXStaticText
    assert.equal(normalized[1].role, 'AXButton');
    assert.equal(normalized[60].role, 'AXButton');
    assert.equal(normalized[61].role, 'AXStaticText');
    assert.equal(normalized[149].id, 'e150');
  });
});

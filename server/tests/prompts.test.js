import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_AGENT_SYSTEM_INSTRUCTION,
  AGENT_SYSTEM_INSTRUCTION,
  loadOrusContext,
  buildAgentSystemInstruction
} from '../agent/prompts.js';

test('server/agent/prompts.js - carga contexto ORUS y arma el prompt del sistema', () => {
  const logs = [];
  const warnings = [];
  const mockLogger = {
    log: (msg) => logs.push(msg),
    warn: (msg) => warnings.push(msg)
  };

  const context = loadOrusContext(undefined, mockLogger);
  assert.ok(context.includes('Contexto general de ORUS'));
  assert.equal(warnings.length, 0);
  assert.equal(logs.length, 1);

  assert.ok(AGENT_SYSTEM_INSTRUCTION.includes(BASE_AGENT_SYSTEM_INSTRUCTION));
  assert.ok(AGENT_SYSTEM_INSTRUCTION.includes('Contexto general de ORUS'));
});

test('server/agent/prompts.js - si falta el archivo ORUS avisa en el log y usa prompt base', () => {
  const warnings = [];
  const mockLogger = {
    log: () => {},
    warn: (msg) => warnings.push(msg)
  };

  const context = loadOrusContext('/ruta/inexistente/CONTEXTO-GENERAL-ORUS.md', mockLogger);
  assert.equal(context, '');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Aviso: archivo de contexto ORUS no encontrado/);
  assert.equal(buildAgentSystemInstruction(context), BASE_AGENT_SYSTEM_INSTRUCTION);
});

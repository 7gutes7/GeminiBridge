// server/actionLog.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logsDir = path.resolve(__dirname, '..', 'logs');
const logFilePath = path.join(logsDir, 'actions.jsonl');

const SENSITIVE_ARG_KEYS = /password|passwd|secret|pin|token|cvv/i;
const MAX_ARG_STR_LEN = 120;
const MAX_OUTPUT_LEN = 200;

function sanitizeArgs(args, isSecure = false) {
  if (!args || typeof args !== 'object') return {};

  const out = {};
  for (const [key, val] of Object.entries(args)) {
    if (isSecure || SENSITIVE_ARG_KEYS.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }

    if (typeof val === 'string') {
      out[key] = val.length > MAX_ARG_STR_LEN ? `${val.slice(0, MAX_ARG_STR_LEN)}…` : val;
    } else if (Array.isArray(val)) {
      out[key] = val.map((item) =>
        typeof item === 'string' && item.length > MAX_ARG_STR_LEN
          ? `${item.slice(0, MAX_ARG_STR_LEN)}…`
          : item
      );
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Registra una acción en logs/actions.jsonl en formato JSON Lines.
 * Trunca argumentos (120 chars) y salidas (200 chars), y oculta valores de campos seguros.
 */
export async function appendActionLog(entry) {
  try {
    if (!fs.existsSync(logsDir)) {
      await fs.promises.mkdir(logsDir, { recursive: true });
    }

    const rawOutput = entry.output === undefined || entry.output === null ? '' : String(entry.output);
    const record = {
      ts: new Date().toISOString(),
      sessionId: entry.sessionId ? `${String(entry.sessionId).slice(0, 8)}…` : null,
      step: entry.step ?? null,
      tool: entry.tool || 'unknown',
      args: sanitizeArgs(entry.args, Boolean(entry.isSecure)),
      decision: entry.decision || 'allow',
      reason: entry.reason || '',
      ok: entry.ok ?? null,
      output: rawOutput.length > MAX_OUTPUT_LEN ? `${rawOutput.slice(0, MAX_OUTPUT_LEN)}…` : rawOutput,
      screenshotId: entry.screenshotId || null
    };

    await fs.promises.appendFile(logFilePath, `${JSON.stringify(record)}\n`, 'utf8');
  } catch (err) {
    console.error('[ActionLog] Error al escribir bitácora:', err.message);
  }
}

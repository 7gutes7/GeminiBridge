// server/session.js
import crypto from 'node:crypto';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const sessions = new Map();

/**
 * Crea una nueva sesión autenticada con token aleatorio de 256 bits y TTL de 12 h.
 */
export function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

/**
 * Verifica si un token de sesión existe y no ha expirado.
 * Si expiró, elimina la entrada del mapa.
 */
export function isValidSession(token) {
  if (typeof token !== 'string' || token.length === 0) {
    return false;
  }

  const record = sessions.get(token);
  if (!record) {
    return false;
  }

  if (Date.now() > record.expiresAt) {
    sessions.delete(token);
    return false;
  }

  return true;
}

/**
 * Destruye una sesión activa.
 */
export function destroySession(token) {
  if (typeof token === 'string' && token.length > 0) {
    sessions.delete(token);
  }
}

/**
 * Parsea el encabezado Cookie HTTP sin dependencias externas.
 */
export function parseCookies(header) {
  if (typeof header !== 'string' || header.trim() === '') {
    return {};
  }

  const cookies = {};
  const pairs = header.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;

    const rawKey = pair.slice(0, eqIndex).trim();
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!rawKey) continue;

    try {
      cookies[rawKey] = decodeURIComponent(rawVal);
    } catch {
      cookies[rawKey] = rawVal;
    }
  }

  return cookies;
}

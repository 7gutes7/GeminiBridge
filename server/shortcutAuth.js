// server/shortcutAuth.js
import crypto from 'node:crypto';
import {
  getClientKey,
  isRateLimited,
  recordAuthFailure,
  clearAuthFailures
} from './auth.js';

const MIN_TOKEN_LENGTH = 32;

function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return match[1];
}

function tokensEqualConstantTime(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Middleware de autenticación por Bearer token para el Atajo de Siri (/api/shortcut).
 */
export function requireShortcutToken(req, res, next) {
  const expectedToken = process.env.SHORTCUT_TOKEN || '';
  if (typeof expectedToken !== 'string' || expectedToken.length < MIN_TOKEN_LENGTH) {
    return res.status(503).json({ text: 'Atajo deshabilitado' });
  }

  const clientKey = getClientKey(req);
  const limitState = isRateLimited(clientKey);
  if (limitState.blocked) {
    res.setHeader('Retry-After', String(limitState.secondsRemaining));
    return res.status(429).json({ text: 'Demasiados intentos' });
  }

  const providedToken = extractBearerToken(req.headers.authorization);
  if (!providedToken || !tokensEqualConstantTime(providedToken, expectedToken)) {
    recordAuthFailure(clientKey);
    return res.status(401).json({ text: 'No autorizado' });
  }

  clearAuthFailures(clientKey);
  return next();
}

// server/auth.js
import crypto from 'node:crypto';
import {
  createSession,
  isValidSession,
  destroySession,
  parseCookies
} from './session.js';

const COOKIE_NAME = 'mra_session';
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60; // 43200 s (12 h)
const MAX_FAILS = 5;
const BASE_BLOCK_SECONDS = 60;
const MAX_BLOCK_SECONDS = 3600;

const failedAttempts = new Map();

export function getClientKey(req) {
  const remoteAddr = req.socket?.remoteAddress || 'unknown';
  const isLoopback =
    remoteAddr === '127.0.0.1' ||
    remoteAddr === '::1' ||
    remoteAddr === '::ffff:127.0.0.1';
  const tsUser = req.headers['tailscale-user-login'];

  if (isLoopback && typeof tsUser === 'string' && tsUser.trim().length > 0) {
    return `tailscale:${tsUser.trim()}`;
  }

  return remoteAddr;
}

export function isRateLimited(clientKey, now = Date.now()) {
  const record = failedAttempts.get(clientKey);
  if (record && record.blockedUntil > now) {
    const secondsRemaining = Math.ceil((record.blockedUntil - now) / 1000);
    return { blocked: true, secondsRemaining };
  }
  return { blocked: false, secondsRemaining: 0 };
}

export function recordAuthFailure(clientKey, now = Date.now()) {
  const record = failedAttempts.get(clientKey) || {
    count: 0,
    lockouts: 0,
    blockedUntil: 0
  };
  record.count += 1;

  if (record.count >= MAX_FAILS) {
    const blockSeconds = Math.min(
      MAX_BLOCK_SECONDS,
      BASE_BLOCK_SECONDS * (2 ** record.lockouts)
    );
    record.lockouts += 1;
    record.count = 0;
    record.blockedUntil = now + blockSeconds * 1000;
    failedAttempts.set(clientKey, record);
    return { blocked: true, blockSeconds, attemptsLeft: 0 };
  }

  failedAttempts.set(clientKey, record);
  return { blocked: false, blockSeconds: 0, attemptsLeft: MAX_FAILS - record.count };
}

export function clearAuthFailures(clientKey) {
  failedAttempts.delete(clientKey);
}

function isCookieSecure(req) {
  return Boolean(req.secure || process.env.COOKIE_SECURE !== 'false');
}

function buildSessionCookie(req, value, maxAgeSeconds) {
  const parts = [
    `${COOKIE_NAME}=${value}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isCookieSecure(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function verifyPinConstantTime(providedPin, expectedPin) {
  if (
    (typeof providedPin !== 'string' && typeof providedPin !== 'number') ||
    typeof expectedPin !== 'string' ||
    expectedPin.length === 0
  ) {
    return false;
  }

  const providedBuf = Buffer.from(String(providedPin), 'utf8');
  const expectedBuf = Buffer.from(expectedPin, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * POST /api/login
 * Valida el PIN en tiempo constante, aplica backoff exponencial por IP/usuario Tailscale
 * y emite cookie de sesión HttpOnly + SameSite=Strict (+ Secure según entorno).
 */
export function loginHandler(req, res) {
  const clientKey = getClientKey(req);
  const now = Date.now();
  const limitState = isRateLimited(clientKey, now);

  if (limitState.blocked) {
    res.setHeader('Retry-After', String(limitState.secondsRemaining));
    return res.status(429).json({
      error: `Demasiados intentos fallidos. Acceso bloqueado por ${limitState.secondsRemaining} segundos.`,
      retryAfter: limitState.secondsRemaining
    });
  }

  const providedPin = req.body?.pin;
  const expectedPin = process.env.ACCESS_PIN;

  if (!verifyPinConstantTime(providedPin, expectedPin)) {
    const failResult = recordAuthFailure(clientKey, now);

    if (failResult.blocked) {
      res.setHeader('Retry-After', String(failResult.blockSeconds));
      return res.status(429).json({
        error: `Demasiados intentos fallidos. Acceso bloqueado por ${failResult.blockSeconds} segundos.`,
        retryAfter: failResult.blockSeconds
      });
    }

    return res.status(401).json({
      error: 'PIN de acceso incorrecto.',
      attemptsLeft: failResult.attemptsLeft
    });
  }

  // Login exitoso: único punto donde se reinicia el contador y bloqueos previos
  clearAuthFailures(clientKey);
  const token = createSession();
  res.setHeader('Set-Cookie', buildSessionCookie(req, token, SESSION_MAX_AGE_SECONDS));
  return res.json({ ok: true });
}

/**
 * Middleware que exige una cookie mra_session válida en rutas /api protegidas.
 */
export function requireSession(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];

  if (!isValidSession(token)) {
    return res.status(401).json({ error: 'Sesión requerida' });
  }

  req.sessionId = token;
  next();
}

/**
 * POST /api/logout
 * Destruye la sesión actual y expira la cookie en el navegador.
 */
export function logoutHandler(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (token) {
    destroySession(token);
  }

  res.setHeader('Set-Cookie', buildSessionCookie(req, '', 0));
  return res.json({ ok: true });
}

/**
 * GET /api/auth/config
 * Expone únicamente la longitud esperada del PIN para configurar el teclado numérico.
 */
export function authConfigHandler(req, res) {
  return res.json({ pinLength: process.env.ACCESS_PIN.length });
}

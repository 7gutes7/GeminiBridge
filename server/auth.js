// server/auth.js
const failedAttempts = new Map();

/**
 * Middleware de autenticación por PIN y rate limiting.
 * Valida el PIN contra process.env.ACCESS_PIN.
 * Bloquea la IP por 60 segundos si falla 5 veces consecutivas.
 */
export function verifyPin(req, res, next) {
  const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const attemptRecord = failedAttempts.get(clientIp) || { count: 0, blockedUntil: 0 };

  // Comprobar si la IP está bloqueada
  if (attemptRecord.blockedUntil > now) {
    const secondsRemaining = Math.ceil((attemptRecord.blockedUntil - now) / 1000);
    return res.status(429).json({
      error: `Demasiados intentos fallidos. Acceso bloqueado por ${secondsRemaining} segundos.`,
      retryAfter: secondsRemaining
    });
  }

  // Obtener PIN desde header 'x-access-pin' o parámetro de consulta 'pin'
  const providedPin = req.headers['x-access-pin'] || req.query.pin;
  const expectedPin = process.env.ACCESS_PIN || '1234';

  if (!providedPin) {
    return res.status(401).json({ error: 'PIN de acceso requerido en x-access-pin' });
  }

  if (String(providedPin) !== String(expectedPin)) {
    attemptRecord.count += 1;
    if (attemptRecord.count >= 5) {
      attemptRecord.blockedUntil = now + 60000; // 60 segundos de bloqueo
      attemptRecord.count = 0;
      failedAttempts.set(clientIp, attemptRecord);
      return res.status(429).json({
        error: 'Demasiados intentos fallidos. Tu IP ha sido bloqueada temporalmente por 60 segundos.',
        retryAfter: 60
      });
    }

    failedAttempts.set(clientIp, attemptRecord);
    return res.status(401).json({
      error: 'PIN de acceso incorrecto.',
      attemptsLeft: 5 - attemptRecord.count
    });
  }

  // PIN correcto: restablecer contador de fallos
  failedAttempts.delete(clientIp);
  next();
}

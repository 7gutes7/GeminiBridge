// server/pendingActions.js
import crypto from 'node:crypto';

// Cola en memoria para acciones pendientes de confirmación
const pendingActions = new Map();

// Herramientas que requieren confirmación obligatoria en 2 pasos
export const SENSITIVE_TOOLS = new Set([
  'ejecutar_comando_shell',
  'cerrar_app',
  'bloquear_mac'
]);

/**
 * Comprueba si una herramienta está clasificada como sensible.
 */
export function isSensitiveAction(toolName) {
  return SENSITIVE_TOOLS.has(toolName);
}

/**
 * Genera y almacena una acción pendiente en memoria.
 * Expira automáticamente en 2 minutos (120,000 ms).
 */
export function createPendingAction({
  tool,
  args,
  summary,
  details,
  origin = 'manual',
  sessionId = null,
  reason = null,
  app = null
}) {
  const actionId = crypto.randomUUID();
  const now = Date.now();
  const ttlMs = Number(process.env.PENDING_ACTION_TTL_MS) || 600000;
  const expiresAt = now + ttlMs;

  const action = {
    actionId,
    tool,
    args: args || {},
    origin,
    sessionId,
    reason,
    app,
    summary: summary || `Confirmar ejecución de: ${tool}`,
    details: details || JSON.stringify(args || {}, null, 2),
    createdAt: now,
    expiresAt
  };

  pendingActions.set(actionId, action);
  return action;
}

/**
 * Recupera una acción pendiente verificando si sigue vigente.
 */
export function getPendingAction(actionId) {
  const action = pendingActions.get(actionId);
  if (!action) return null;

  if (Date.now() > action.expiresAt) {
    pendingActions.delete(actionId);
    return null;
  }

  return action;
}

/**
 * Consume (recupera y elimina) una acción pendiente para su ejecución o descarte.
 * Solo devuelve la acción si coincide el sessionId propietario.
 */
export function consumePendingAction(actionId, sessionId) {
  const action = getPendingAction(actionId);
  if (!action || !sessionId || action.sessionId !== sessionId) {
    return null;
  }

  pendingActions.delete(actionId);
  return action;
}

/**
 * Devuelve la acción pendiente no expirada más reciente de la sesión sin consumirla.
 */
export function peekPendingForSession(sessionId) {
  if (!sessionId) return null;
  const now = Date.now();
  let latest = null;

  for (const [id, action] of pendingActions.entries()) {
    if (now > action.expiresAt) {
      pendingActions.delete(id);
      continue;
    }
    if (action.sessionId !== sessionId) continue;
    if (!latest || action.createdAt >= latest.createdAt) {
      latest = action;
    }
  }

  return latest;
}

// Limpieza periódica de acciones caducadas cada 30 segundos
setInterval(() => {
  const now = Date.now();
  for (const [id, action] of pendingActions.entries()) {
    if (now > action.expiresAt) {
      pendingActions.delete(id);
    }
  }
}, 30000).unref();

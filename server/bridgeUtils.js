// server/bridgeUtils.js — helpers puros (sin efectos al importar) para macBridge.
export const CLAUDE_BUNDLE_ID = process.env.CLAUDE_BUNDLE_ID || 'com.anthropic.claudefordesktop';
export const ANTIGRAVITY_BUNDLE_ID = 'com.google.antigravity-ide';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * Convierte coordenadas normalizadas 0–1000 a píxeles (con clamp y redondeo).
 * Devuelve {x, y} o null si las entradas no son numéricas.
 */
export function normToPixels(xNorm, yNorm, { width, height } = {}) {
  const xn = Number(xNorm);
  const yn = Number(yNorm);
  const w = Number(width);
  const h = Number(height);
  if (![xn, yn, w, h].every(Number.isFinite)) return null;
  return {
    x: Math.round((clamp(xn, 0, 1000) / 1000) * w),
    y: Math.round((clamp(yn, 0, 1000) / 1000) * h)
  };
}

const EDITABLE_ROLES = new Set(['AXTextArea', 'AXTextField']);

/** true si el elemento es un campo editable (no de contraseña). */
export function isEditableElement(el) {
  return Boolean(el) && EDITABLE_ROLES.has(el.role);
}

/**
 * Extrae el texto del chat de un snapshot de perception.snapshot():
 * {app:{bundleId}, elements:[{id, role, title, value, focused, frameNorm}]}.
 * Toma AXStaticText/AXTextArea con contenido; excluye el campo enfocado (entrada)
 * si excludeFocused; si bundleId no coincide con snapshot.app.bundleId devuelve ''.
 */
export function extractChatTextFromSnapshot(snapshot, { bundleId, excludeFocused = true, maxChars = 2000 } = {}) {
  if (!snapshot) return '';
  if (bundleId && snapshot.app?.bundleId && snapshot.app.bundleId !== bundleId) return '';
  const elements = Array.isArray(snapshot.elements) ? snapshot.elements : [];
  const text = elements
    .filter((el) => el && (el.role === 'AXStaticText' || el.role === 'AXTextArea'))
    .filter((el) => !(excludeFocused && el.focused === true))
    .map((el) => String(el.value || el.title || '').trim())
    .filter(Boolean)
    .join('\n');
  return text.length > maxChars ? text.slice(-maxChars) : text;
}

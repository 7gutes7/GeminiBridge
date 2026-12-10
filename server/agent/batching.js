// server/agent/batching.js — lógica pura de lotes de acciones y verificación.

const AX_ID_TOOLS = new Set(['ax_pulsar', 'ax_escribir', 'ver_pantalla_ax']);

/**
 * Para cada llamada del lote devuelve { snapshotAfter, refreshBefore }.
 * Solo la última herramienta UI del lote hace snapshot; las herramientas AX por id
 * tras una UI sin snapshot piden refrescar antes (los ids quedaron viejos).
 */
export function planBatch(calls, uiTools) {
  const list = Array.isArray(calls) ? calls : [];
  const isUi = (c) => Boolean(uiTools && uiTools.has(c?.name));
  let lastUi = -1;
  list.forEach((c, i) => {
    if (isUi(c)) lastUi = i;
  });
  let uiSeen = false;
  return list.map((c, i) => {
    const refreshBefore = AX_ID_TOOLS.has(c?.name) && uiSeen;
    const snapshotAfter = i === lastUi;
    if (isUi(c)) uiSeen = true;
    return { snapshotAfter, refreshBefore };
  });
}

/**
 * Decide si correr la verificación final.
 */
export function shouldVerify({ mode = 'auto', actionsExecuted = 0, maxActions = Infinity, lastResultOk = true, hadAxDiff = false } = {}) {
  if (actionsExecuted <= 0 || actionsExecuted >= maxActions) return false;
  const m = String(mode || 'auto').toLowerCase();
  if (m === 'never') return false;
  if (m === 'always') return true;
  return actionsExecuted >= 6 || !lastResultOk || !hadAxDiff;
}

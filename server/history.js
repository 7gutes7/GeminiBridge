// server/history.js

/**
 * Recorta el historial conservando solo los últimos `maxTurns` turnos completos.
 * Un turno comienza en un mensaje `role: 'user'` cuya primera parte tiene `text` (no `functionResponse`).
 * Nunca devuelve un historial que empiece con `role: 'model'` ni con `functionResponse`.
 */
export function trimHistory(history, maxTurns = 8) {
  if (!Array.isArray(history) || history.length === 0 || maxTurns <= 0) {
    return [];
  }

  const turnStartIndices = [];
  for (let i = 0; i < history.length; i++) {
    const msg = history[i];
    const firstPart = msg?.parts?.[0];
    if (
      msg?.role === 'user' &&
      firstPart &&
      typeof firstPart.text === 'string' &&
      !firstPart.functionResponse
    ) {
      turnStartIndices.push(i);
    }
  }

  if (turnStartIndices.length === 0) {
    return [];
  }

  const cutIndex =
    turnStartIndices.length <= maxTurns
      ? turnStartIndices[0]
      : turnStartIndices[turnStartIndices.length - maxTurns];

  return history.slice(cutIndex);
}

/**
 * Elimina cualquier parte `inlineData` del historial persistente
 * para garantizar visión 100% stateless (cero imágenes acumuladas),
 * conservando intactas el resto de partes (incluido `thoughtSignature`).
 */
export function stripInlineData(history) {
  if (!Array.isArray(history)) {
    return [];
  }

  return history.map((msg) => ({
    ...msg,
    parts: (Array.isArray(msg?.parts) ? msg.parts : []).filter((part) => !part?.inlineData)
  }));
}

/**
 * Valida que ningún mensaje `model` con partes `functionCall` quede sin un
 * mensaje `user` inmediato con el mismo número de partes `functionResponse`,
 * y que tampoco existan `functionResponse` huérfanos.
 */
export function assertValid(history) {
  if (!Array.isArray(history)) {
    throw new Error('El historial debe ser un arreglo.');
  }

  for (let i = 0; i < history.length; i++) {
    const msg = history[i];
    const parts = Array.isArray(msg?.parts) ? msg.parts : [];

    if (msg?.role === 'model') {
      const fcCount = parts.filter((p) => Boolean(p?.functionCall)).length;
      if (fcCount > 0) {
        const next = history[i + 1];
        if (!next || next.role !== 'user') {
          throw new Error(
            `Historial inválido en índice ${i}: mensaje 'model' con ${fcCount} functionCall no va seguido de un mensaje 'user'.`
          );
        }
        const nextParts = Array.isArray(next.parts) ? next.parts : [];
        const frCount = nextParts.filter((p) => Boolean(p?.functionResponse)).length;
        if (frCount !== fcCount) {
          throw new Error(
            `Historial inválido en índice ${i}: ${fcCount} functionCall pero ${frCount} functionResponse en el siguiente mensaje.`
          );
        }
      }
    } else if (msg?.role === 'user') {
      const frCount = parts.filter((p) => Boolean(p?.functionResponse)).length;
      if (frCount > 0) {
        const prev = history[i - 1];
        if (!prev || prev.role !== 'model') {
          throw new Error(
            `Historial inválido en índice ${i}: functionResponse huérfano sin mensaje 'model' previo.`
          );
        }
        const prevParts = Array.isArray(prev.parts) ? prev.parts : [];
        const fcCount = prevParts.filter((p) => Boolean(p?.functionCall)).length;
        if (fcCount !== frCount) {
          throw new Error(
            `Historial inválido en índice ${i}: ${frCount} functionResponse pero ${fcCount} functionCall en el mensaje previo.`
          );
        }
      }
    }
  }

  return true;
}

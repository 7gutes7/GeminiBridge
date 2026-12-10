// server/telemetryService.js
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { trimHistory } from './history.js';
import { containsSensitiveText } from './policy.js';
import { generateContentWithRetry, getGeminiConfig } from './geminiAgent.js';
import { getOrusGatewayConfig, chatViaOrusGateway } from './orusGateway.js';
import {
  DEFAULT_ZCONTEXT_DIR,
  buildProjectIndex,
  buildTelemetrySystemPrompt,
  getDetailedProjectContext
} from './telemetryContext.js';

const INDEX_TTL_MS = 5000;
const sessions = new Map();
let cachedIndex = null;
let cachedAt = 0;

function getSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new Error('sessionId inválido.');
  }
  let session = sessions.get(sessionId);
  if (!session) {
    session = { history: [] };
    sessions.set(sessionId, session);
  }
  return session;
}

function sanitizeFeedText(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  return containsSensitiveText(value)?.sensitive ? '[contenido sensible redactado]' : value;
}

/**
 * Registra cada interacción de Telemetry en Zcontext/telemetry-feed.jsonl (sin secretos)
 * para alimentar progresivamente el contexto e historial de ORUS.
 */
export function appendTelemetryFeed({
  sessionId,
  focusedProject,
  input,
  reply,
  provider,
  model,
  zcontextDir = DEFAULT_ZCONTEXT_DIR,
  feedPath = null
}) {
  const targetPath =
    feedPath ||
    process.env.ORUS_FEED_LOG_PATH ||
    path.join(zcontextDir, 'telemetry-feed.jsonl');

  try {
    const parentDir = path.dirname(targetPath);
    if (!fs.existsSync(parentDir)) return;

    const entry = {
      ts: new Date().toISOString(),
      session: String(sessionId || '').slice(0, 8),
      project: focusedProject?.id || 'global',
      empresa: focusedProject?.empresa || 'Plan ORUS',
      intent: 'consulta',
      input: sanitizeFeedText(input),
      reply: sanitizeFeedText(reply),
      provider: provider || 'gemini',
      model: model || ''
    };
    fs.appendFileSync(targetPath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // Nunca interrumpir la respuesta si no se puede escribir la bitácora del feed
  }
}

/**
 * Obtiene el índice vivo de proyectos de Zcontext con caché breve de 5 s.
 */
export function getIndexSnapshot({ refresh = false, zcontextDir = DEFAULT_ZCONTEXT_DIR } = {}) {
  const now = Date.now();
  if (!refresh && cachedIndex && zcontextDir === DEFAULT_ZCONTEXT_DIR && now - cachedAt < INDEX_TTL_MS) {
    return cachedIndex;
  }

  const snapshot = buildProjectIndex(zcontextDir);
  if (zcontextDir === DEFAULT_ZCONTEXT_DIR) {
    cachedIndex = snapshot;
    cachedAt = now;
  }
  return snapshot;
}

/**
 * Procesa una consulta de Telemetry vía ORUS Gateway (si está configurado) o Gemini API.
 */
export async function chat(
  sessionId,
  message,
  {
    projectId = null,
    focusLabel = null,
    env = process.env,
    zcontextDir = DEFAULT_ZCONTEXT_DIR,
    fetchImpl = fetch,
    feedPath = null
  } = {}
) {
  if (!message || typeof message !== 'string' || !message.trim()) {
    return { ok: false, error: 'El campo "message" es obligatorio.' };
  }

  const session = getSession(sessionId);
  const snapshot = getIndexSnapshot({ refresh: true, zcontextDir });
  const normFocus = typeof focusLabel === 'string' ? focusLabel.trim().toLowerCase() : '';
  const focusedProject = projectId
    ? snapshot.projects.find((p) => p.id === projectId) || null
    : normFocus
      ? snapshot.projects.find((p) => p.nombre.toLowerCase() === normFocus) || null
      : null;

  const activeFocus = focusedProject
    ? { id: focusedProject.id, nombre: focusedProject.nombre, empresa: focusedProject.empresa }
    : focusLabel
      ? { id: null, nombre: String(focusLabel).trim(), empresa: 'Grafo ORUS' }
      : null;

  const userPrompt = activeFocus
    ? `[Foco de consulta: ${activeFocus.nombre} · ${activeFocus.empresa}]\n${message.trim()}`
    : message.trim();

  const nextHistory = trimHistory(
    [
      ...session.history,
      { role: 'user', parts: [{ text: userPrompt }] }
    ],
    12
  );

  const basePrompt = buildTelemetrySystemPrompt(snapshot, zcontextDir);
  const deepContext = activeFocus
    ? getDetailedProjectContext(activeFocus.id, activeFocus.nombre, zcontextDir)
    : '';
  const systemInstruction = deepContext ? `${basePrompt}\n\n${deepContext}` : basePrompt;

  const orusCfg = getOrusGatewayConfig(env);
  let reply = '';
  let usedModel = '';
  let provider = 'gemini';

  if (orusCfg.providerMode === 'orus') {
    if (!orusCfg.configured) {
      return {
        ok: false,
        error: 'TELEMETRY_PROVIDER=orus requiere configurar ORUS_GATEWAY_URL en .env.'
      };
    }
    try {
      const gwRes = await chatViaOrusGateway({
        systemInstruction,
        history: nextHistory,
        env,
        fetchImpl
      });
      reply = gwRes.reply;
      usedModel = gwRes.model;
      provider = gwRes.provider;
    } catch (gwErr) {
      return {
        ok: false,
        error: gwErr?.message || `ORUS Gateway no está disponible en ${orusCfg.url}.`
      };
    }
  } else {
    let resolvedViaGateway = false;
    if (orusCfg.providerMode === 'auto' && orusCfg.configured) {
      try {
        const gwRes = await chatViaOrusGateway({
          systemInstruction,
          history: nextHistory,
          env,
          fetchImpl
        });
        reply = gwRes.reply;
        usedModel = gwRes.model;
        provider = gwRes.provider;
        resolvedViaGateway = true;
      } catch (gwErr) {
        if (!gwErr?.isGatewayUnreachable) throw gwErr;
        console.warn(`[Telemetry] ${gwErr.message}. Usando respaldo Gemini...`);
      }
    }

    if (!resolvedViaGateway) {
      const { configured, model: modelName, thinkingLevel } = getGeminiConfig(env);
      if (!configured) {
        return {
          ok: false,
          error: 'GEMINI_API_KEY no está configurada en el archivo .env del servidor.'
        };
      }

      const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() });
      const response = await generateContentWithRetry(ai, {
        model: modelName,
        contents: nextHistory,
        config: {
          systemInstruction,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {})
        }
      });

      usedModel = response?._usedModel || modelName;
      reply = (response.text || 'Sin respuesta de Telemetry.').trim();
      provider = 'gemini';
    }
  }

  session.history = trimHistory(
    [
      ...nextHistory,
      { role: 'model', parts: [{ text: reply }] }
    ],
    12
  );

  appendTelemetryFeed({
    sessionId,
    focusedProject: activeFocus,
    input: message.trim(),
    reply,
    provider,
    model: usedModel,
    zcontextDir,
    feedPath
  });

  return {
    ok: true,
    reply,
    provider,
    model: usedModel,
    generatedAt: snapshot.generatedAt,
    focusedProject: activeFocus
  };
}

/**
 * Limpia el historial de conversación de Telemetry para la sesión actual.
 */
export function resetSession(sessionId) {
  const session = getSession(sessionId);
  session.history = [];
  return { ok: true, message: 'Historial de Telemetry reiniciado.' };
}

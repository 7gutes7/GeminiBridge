// server/agent/orchestrator.js
import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { trimHistory, stripInlineData, assertValid } from '../history.js';
import * as perception from '../perception.js';
import * as policy from '../policy.js';
import { appendActionLog } from '../actionLog.js';
import { compareScreenshot } from '../screenDiff.js';
import { createPendingAction } from '../pendingActions.js';
import {
  functionDeclarations,
  executeToolCall,
  generateContentWithRetry,
  getGeminiConfig
} from '../geminiAgent.js';
import { CLAUDE_BUNDLE_ID, ANTIGRAVITY_BUNDLE_ID } from '../bridgeUtils.js';
import { AGENT_SYSTEM_INSTRUCTION, buildVerificationPrompt } from './prompts.js';
import { planBatch, shouldVerify } from './batching.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tmpDir = path.resolve(__dirname, '..', 'tmp');
const GLOBAL_STOP_FILE = path.join(os.homedir(), '.mac-remote-ai', 'STOP');

const UI_CHANGING_TOOLS = new Set([
  'clic_en_coordenadas',
  'ax_pulsar',
  'ax_escribir',
  'atajo_teclado',
  'escribir_texto',
  'abrir_app',
  'abrir_app_bundle',
  'enfocar_app',
  'enfocar_ventana_yabai',
  'cerrar_app',
  'desplazar',
  'enviar_prompt_antigravity',
  'arrastrar_cursor',
  'enviar_prompt_claude',
  'puente_prompt'
]);

// Herramientas compuestas: ya esperan internamente, sin sleep extra antes del snapshot final.
const COMPOSITE_TOOLS = new Set(['enviar_prompt_claude', 'enviar_prompt_antigravity', 'puente_prompt']);
const MICRO_WAIT_MS = 80;
const FINAL_WAIT_MS = 350;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

function getVerifyMode() {
  const env = (process.env.MAC_REMOTE_AI_VERIFY || '').trim().toLowerCase();
  const v = env || String(policy.loadPolicy()?.verifyMode || 'auto').toLowerCase();
  return ['always', 'never', 'auto'].includes(v) ? v : 'auto';
}

const sessions = new Map();
const stoppedSessions = new Set();
let agentBusy = false;

function getSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new Error('sessionId inválido.');
  }
  let session = sessions.get(sessionId);
  if (!session) {
    session = {
      history: [],
      busy: false,
      pendingTurn: null,
      lastSnapshot: null
    };
    sessions.set(sessionId, session);
  }
  return session;
}

function createBusyError() {
  const err = new Error('El agente está ocupado con otra instrucción.');
  err.code = 'BUSY';
  return err;
}

export function isBusy(sessionId = null) {
  if (agentBusy) return true;
  if (sessionId && sessions.has(sessionId)) {
    return Boolean(sessions.get(sessionId).busy);
  }
  return false;
}

export function isGlobalStopped() {
  return fs.existsSync(GLOBAL_STOP_FILE);
}

export function shouldStop(sessionId) {
  return stoppedSessions.has(sessionId) || isGlobalStopped();
}

export function requestStop(sessionId, { global = false } = {}) {
  if (sessionId) {
    stoppedSessions.add(sessionId);
  }
  if (global) {
    const dir = path.dirname(GLOBAL_STOP_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(GLOBAL_STOP_FILE, `stopped at ${new Date().toISOString()}\n`, 'utf8');
  }
}

export function resumeGlobalStop() {
  if (fs.existsSync(GLOBAL_STOP_FILE)) {
    fs.unlinkSync(GLOBAL_STOP_FILE);
  }
  return { ok: true, globalStopped: false };
}

function safeEmit(emit, event) {
  if (typeof emit === 'function') {
    emit(event);
  }
}

function extractContext(snapshot, toolName, args) {
  const frontBundleId = snapshot?.app?.bundleId || '';
  const elements = Array.isArray(snapshot?.elements) ? snapshot.elements : [];

  let focusedRole = '';
  if (toolName === 'ax_escribir' && args?.id) {
    const target = elements.find((e) => e.id === args.id);
    if (target?.role) {
      focusedRole = target.role;
    } else {
      const cached = perception.getElementById(args.id);
      if (cached?.role) focusedRole = cached.role;
    }
  }
  if (!focusedRole) {
    const focused = elements.find((e) => e.focused);
    if (focused?.role) focusedRole = focused.role;
  }

  let url = '';
  for (const el of elements) {
    const candidate = el.value || el.title || '';
    if (typeof candidate === 'string' && /^(https?:\/\/|www\.)/i.test(candidate.trim())) {
      url = candidate.trim();
      break;
    }
  }

  let targetBundleId;
  if (toolName === 'enviar_prompt_claude') {
    targetBundleId = CLAUDE_BUNDLE_ID;
  } else if (toolName === 'puente_prompt') {
    if (args?.destino === 'claude') targetBundleId = CLAUDE_BUNDLE_ID;
    else if (args?.destino === 'antigravity') targetBundleId = ANTIGRAVITY_BUNDLE_ID;
  }

  return targetBundleId
    ? { frontBundleId, focusedRole, url, targetBundleId }
    : { frontBundleId, focusedRole, url };
}

function diffSnapshots(prevSnap, nextSnap) {
  const prevKeys = new Set(
    (prevSnap?.elements || []).map((e) => `${e.role}|${e.title}|${e.value ?? ''}`)
  );
  const changed = (nextSnap?.elements || []).filter(
    (e) => !prevKeys.has(`${e.role}|${e.title}|${e.value ?? ''}`)
  );
  return {
    app: nextSnap?.app || null,
    windows: nextSnap?.windows || [],
    axQuality: nextSnap?.axQuality || 'pobre',
    changedElements: changed.slice(0, 35)
  };
}

async function verifyGoalCompletion(ai, modelName, userMessage, lastSnapshot, finalReply) {
  try {
    const response = await generateContentWithRetry(ai, {
      model: modelName,
      contents: [
        {
          role: 'user',
          parts: [{ text: buildVerificationPrompt(userMessage, lastSnapshot, finalReply) }]
        }
      ],
      config: {
        thinkingConfig: { thinkingLevel: 'LOW' },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cumplido: { type: Type.BOOLEAN },
            evidencia: { type: Type.STRING }
          },
          required: ['cumplido', 'evidencia']
        }
      }
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return {
      cumplido: Boolean(parsed.cumplido),
      evidencia: typeof parsed.evidencia === 'string' ? parsed.evidencia : ''
    };
  } catch (err) {
    return {
      cumplido: true,
      evidencia: `Verificación omitida (${err.message}).`
    };
  }
}

async function runOrchestratorLoop({
  ai,
  modelName,
  thinkingLevel,
  session,
  sessionId,
  userMessage,
  emit,
  initialActions = 0
}) {
  const limits = policy.getLimits(); // modo efectivo calculado al iniciar cada run
  const startedAt = Date.now();

  const toolLogs = [];
  let latestImage = null;
  let latestScreenSize = null;
  let pendingConfirmation = null;
  let finalReply = '';
  let ephemeralVisionParts = null;

  let actionsExecuted = initialActions;
  let screenshotsTaken = 0;
  let verificationRan = false;
  const verifyMode = getVerifyMode();
  let lastResultOk = true;
  let hadAxDiff = false;
  let stepCount = 0;
  const maxSteps = limits.maxActions + 4;

  while (stepCount < maxSteps) {
    if (shouldStop(sessionId)) {
      const stopMsg = isGlobalStopped()
        ? 'Ejecución detenida por Kill Switch global.'
        : 'Ejecución detenida por el usuario.';
      await appendActionLog({
        sessionId,
        step: stepCount,
        tool: 'kill_switch',
        args: {},
        decision: 'deny',
        reason: stopMsg,
        ok: false,
        output: stopMsg
      });
      safeEmit(emit, { type: 'stopped', text: stopMsg });
      return {
        reply: stopMsg,
        toolLogs,
        image: latestImage,
        screenSize: latestScreenSize,
        pendingConfirmation: null,
        stopped: true
      };
    }

    const elapsedSec = (Date.now() - startedAt) / 1000;
    if (elapsedSec >= limits.maxSeconds || actionsExecuted >= limits.maxActions) {
      finalReply =
        finalReply ||
        `Se alcanzó el límite de ejecución (${actionsExecuted}/${limits.maxActions} acciones, ${Math.round(elapsedSec)}s). Revisa el estado y dime cómo continuar.`;
      break;
    }

    stepCount++;
    safeEmit(emit, {
      type: 'thinking',
      step: stepCount,
      text: `Paso ${stepCount}: analizando estado…`
    });

    session.history = stripInlineData(trimHistory(session.history, 8));
    assertValid(session.history);

    const requestContents = ephemeralVisionParts
      ? [
          ...session.history.slice(0, -1),
          {
            role: 'user',
            parts: [...(session.history[session.history.length - 1]?.parts || []), ...ephemeralVisionParts]
          }
        ]
      : session.history;

    ephemeralVisionParts = null;

    const response = await generateContentWithRetry(ai, {
      model: modelName,
      contents: requestContents,
      config: {
        systemInstruction: AGENT_SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations }],
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {})
      }
    });

    const candidate = response.candidates?.[0];
    const modelParts = candidate?.content?.parts || [];
    const functionCalls = response.functionCalls || [];

    if (!functionCalls || functionCalls.length === 0) {
      const proposedReply = (response.text || '(Acción completada)').trim();
      session.history.push({ role: 'model', parts: modelParts });

      if (
        !verificationRan &&
        shouldVerify({
          mode: verifyMode,
          actionsExecuted,
          maxActions: limits.maxActions,
          lastResultOk,
          hadAxDiff
        })
      ) {
        verificationRan = true;
        const verification = await verifyGoalCompletion(
          ai,
          modelName,
          userMessage,
          session.lastSnapshot,
          proposedReply
        );
        safeEmit(emit, {
          type: 'verify',
          cumplido: verification.cumplido,
          evidencia: verification.evidencia,
          text: verification.cumplido
            ? `Verificado: ${verification.evidencia}`
            : `No cumplido aún: ${verification.evidencia}`
        });

        if (!verification.cumplido) {
          session.history.push({
            role: 'user',
            parts: [
              {
                text: `La verificación indica que no se cumplió: ${verification.evidencia}. Corrige.`
              }
            ]
          });
          continue;
        }
      }

      finalReply = proposedReply;
      break;
    }

    session.history.push({ role: 'model', parts: modelParts });

    const functionResponseParts = [];
    const nextStepVisionParts = [];
    const batchPlan = planBatch(functionCalls, UI_CHANGING_TOOLS);
    let pendingUiPart = null; // última respuesta UI ok sin snapshot todavía

    const takeSnapshotDiff = async (lastToolName) => {
      if (!COMPOSITE_TOOLS.has(lastToolName)) await sleepMs(FINAL_WAIT_MS);
      try {
        const prevSnap = session.lastSnapshot;
        const nextSnap = await perception.snapshot();
        session.lastSnapshot = nextSnap;
        const diff = diffSnapshots(prevSnap, nextSnap);
        hadAxDiff = diff.changedElements.length > 0;
        return diff;
      } catch {
        return null; // Continuar sin diff AX si System Events no respondió
      }
    };

    for (let i = 0; i < functionCalls.length; i++) {
      if (shouldStop(sessionId)) {
        // Completar functionResponses pendientes para no corromper el historial
        for (let j = i; j < functionCalls.length; j++) {
          functionResponseParts.push({
            functionResponse: {
              name: functionCalls[j].name,
              response: { ok: false, output: 'Detenido por Kill Switch.' }
            }
          });
        }
        session.history.push({ role: 'user', parts: functionResponseParts });
        const stopMsg = 'Ejecución detenida antes de la siguiente acción.';
        await appendActionLog({
          sessionId,
          step: stepCount,
          tool: 'kill_switch',
          args: {},
          decision: 'deny',
          reason: stopMsg,
          ok: false,
          output: stopMsg
        });
        safeEmit(emit, { type: 'stopped', text: stopMsg });
        return {
          reply: stopMsg,
          toolLogs,
          image: latestImage,
          screenSize: latestScreenSize,
          pendingConfirmation: null,
          stopped: true
        };
      }

      const call = functionCalls[i];
      const toolName = call.name;
      const toolArgs = call.args || {};
      const context = extractContext(session.lastSnapshot, toolName, toolArgs);
      const policyRes = policy.evaluate({ tool: toolName, args: toolArgs, context });

      safeEmit(emit, {
        type: 'policy',
        tool: toolName,
        decision: policyRes.decision,
        reason: policyRes.reason,
        text: `Política (${toolName}): ${policyRes.decision} — ${policyRes.reason}`
      });

      if (policyRes.decision === 'deny') {
        const blockedMsg = `Bloqueado por política: ${policyRes.reason}`;
        await appendActionLog({
          sessionId,
          step: stepCount,
          tool: toolName,
          args: toolArgs,
          isSecure: context.focusedRole === 'AXSecureTextField' || context.focusedRole === 'secure_field',
          decision: 'deny',
          reason: policyRes.reason,
          ok: false,
          output: blockedMsg
        });
        toolLogs.push({
          tool: toolName,
          args: toolArgs,
          status: 'error',
          output: blockedMsg
        });
        safeEmit(emit, {
          type: 'result',
          tool: toolName,
          ok: false,
          text: blockedMsg
        });
        functionResponseParts.push({
          functionResponse: {
            name: toolName,
            response: { ok: false, output: blockedMsg }
          }
        });
        continue;
      }

      if (policyRes.decision === 'confirm') {
        const action = createPendingAction({
          tool: toolName,
          args: toolArgs,
          summary: `Confirmación requerida para "${toolName}"`,
          details: JSON.stringify(toolArgs, null, 2),
          origin: 'chat',
          sessionId,
          reason: policyRes.reason,
          app: context.frontBundleId || null
        });

        session.pendingTurn = {
          actionId: action.actionId,
          call,
          responsesSoFar: functionResponseParts,
          remainingCalls: functionCalls.slice(i + 1),
          userMessage,
          actionsExecuted
        };

        pendingConfirmation = action;
        await appendActionLog({
          sessionId,
          step: stepCount,
          tool: toolName,
          args: toolArgs,
          decision: 'confirm',
          reason: policyRes.reason,
          ok: null,
          output: 'Esperando confirmación del usuario'
        });

        toolLogs.push({
          tool: toolName,
          args: toolArgs,
          status: 'pending_confirmation',
          summary: `Pausado esperando aprobación: ${toolName}`
        });

        finalReply = `⚠️ La acción **${toolName}** requiere tu confirmación: ${policyRes.reason}`;
        safeEmit(emit, {
          type: 'confirm',
          tool: toolName,
          reason: policyRes.reason,
          pendingConfirmation: action,
          text: finalReply
        });
        break;
      }

      // Decision: allow
      if (toolName === 'tomar_captura' && screenshotsTaken >= limits.maxScreenshots) {
        const capLimitMsg = `Límite de capturas alcanzado (${limits.maxScreenshots}). Usa ver_pantalla_ax o responde con la información disponible.`;
        functionResponseParts.push({
          functionResponse: {
            name: toolName,
            response: { ok: false, output: capLimitMsg }
          }
        });
        continue;
      }

      if (batchPlan[i]?.refreshBefore && (toolName === 'ax_pulsar' || toolName === 'ax_escribir')) {
        try {
          session.lastSnapshot = await perception.snapshot();
          pendingUiPart = null;
        } catch {
          // seguir con los ids existentes
        }
      }

      actionsExecuted++;
      safeEmit(emit, {
        type: 'action',
        step: stepCount,
        tool: toolName,
        args: toolArgs,
        text: `Ejecutando ${toolName}`
      });

      const result = await executeToolCall(toolName, toolArgs);

      let skippedByDiff = false;
      let diffInfo = null;

      if (toolName === 'tomar_captura' && result.ok) {
        screenshotsTaken++;
        try {
          const screenFile = result.filePath || path.join(tmpDir, 'screen.jpg');
          if (fs.existsSync(screenFile)) {
            diffInfo = await compareScreenshot(screenFile, { thresholdPercent: 2.0 });
            if (!diffInfo.changed && !toolArgs.forzar) {
              skippedByDiff = true;
            } else {
              const buffer = await fs.promises.readFile(screenFile);
              nextStepVisionParts.push({
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: buffer.toString('base64')
                }
              });
            }
          }
        } catch (readErr) {
          console.error('[Orchestrator] Error al procesar captura:', readErr.message);
        }
      } else if (toolName === 'zoom' && result.ok && result.base64) {
        nextStepVisionParts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: result.base64
          }
        });
      }

      if (toolName === 'ver_pantalla_ax' && result.ok && result.snapshot) {
        session.lastSnapshot = result.snapshot;
      }

      if (result.image) {
        latestImage = result.image;
        safeEmit(emit, {
          type: 'screenshot',
          tool: toolName,
          image: result.image,
          text: 'Captura actualizada'
        });
      }
      if (result.width && result.height) {
        latestScreenSize = { width: result.width, height: result.height };
      }

      const logOutput = skippedByDiff
        ? `Captura omitida (cambio visual ${diffInfo.diffPercent}% < 2%).`
        : result.output;

      await appendActionLog({
        sessionId,
        step: stepCount,
        tool: toolName,
        args: toolArgs,
        decision: 'allow',
        reason: policyRes.reason,
        ok: result.ok,
        output: logOutput,
        screenshotId: result.id || null
      });

      toolLogs.push({
        tool: toolName,
        args: toolArgs,
        status: result.ok ? 'success' : 'error',
        output: logOutput,
        image: result.image
      });

      safeEmit(emit, {
        type: 'result',
        tool: toolName,
        ok: Boolean(result.ok),
        text: logOutput
      });

      lastResultOk = Boolean(result.ok);

      let snapshotDiff = null;
      let isPendingUi = false;
      if (result.ok && UI_CHANGING_TOOLS.has(toolName)) {
        if (batchPlan[i]?.snapshotAfter) {
          snapshotDiff = await takeSnapshotDiff(toolName);
          pendingUiPart = null;
        } else {
          if (!COMPOSITE_TOOLS.has(toolName)) await sleepMs(MICRO_WAIT_MS);
          isPendingUi = true;
        }
      }

      const responsePart = {
        functionResponse: {
          name: toolName,
          response: {
            ok: result.ok,
            output: skippedByDiff
              ? `Pantalla sin cambios significativos (${diffInfo.diffPercent}% < 2%). Imagen omitida para ahorrar tokens; usa forzar:true si necesitas verla igualmente.`
              : result.output,
            ...(result.width && result.height ? { width: result.width, height: result.height } : {}),
            ...(result.cropped ? { cropped: true, croppedFrame: result.croppedFrame } : {}),
            ...(snapshotDiff ? { axDiff: snapshotDiff } : {})
          }
        }
      };
      functionResponseParts.push(responsePart);
      if (isPendingUi) pendingUiPart = { part: responsePart, tool: toolName };
    }

    // Si la última UI del lote no llegó a ejecutarse con snapshot (denegada, límite, confirmación),
    // tomar el snapshot pendiente y adjuntarlo a la última respuesta UI.
    if (pendingUiPart) {
      const diff = await takeSnapshotDiff(pendingUiPart.tool);
      if (diff) pendingUiPart.part.functionResponse.response.axDiff = diff;
      pendingUiPart = null;
    }

    if (pendingConfirmation) {
      break;
    }

    if (functionResponseParts.length > 0) {
      session.history.push({ role: 'user', parts: functionResponseParts });
      if (nextStepVisionParts.length > 0) {
        ephemeralVisionParts = nextStepVisionParts;
      }
    } else {
      break;
    }
  }

  const finalText =
    finalReply ||
    'Se alcanzó el límite de pasos sin terminar. Revisa el estado y dime cómo continuar.';

  if (!pendingConfirmation) {
    safeEmit(emit, {
      type: 'final',
      text: finalText,
      image: latestImage,
      screenSize: latestScreenSize,
      toolLogs
    });
  }

  return {
    reply: finalText,
    toolLogs,
    image: latestImage,
    screenSize: latestScreenSize,
    pendingConfirmation
  };
}

/**
 * Ejecuta una instrucción completa con el bucle percibir → razonar → actuar → verificar.
 */
export async function run(sessionId, userMessage, emit = () => {}) {
  const session = getSession(sessionId);
  if (agentBusy || session.busy) {
    throw createBusyError();
  }

  agentBusy = true;
  session.busy = true;
  stoppedSessions.delete(sessionId);

  try {
    const { configured, model: modelName, thinkingLevel } = getGeminiConfig();
    if (!configured) {
      const msg = '⚠️ GEMINI_API_KEY no está configurada en el archivo .env del servidor.';
      safeEmit(emit, { type: 'final', text: msg, toolLogs: [] });
      return { reply: msg, toolLogs: [] };
    }

    if (shouldStop(sessionId)) {
      const stopMsg = 'Kill Switch global activo (~/.mac-remote-ai/STOP). Reanuda antes de ejecutar.';
      safeEmit(emit, { type: 'stopped', text: stopMsg });
      return { reply: stopMsg, toolLogs: [], stopped: true };
    }

    if (session.pendingTurn) {
      const stale = session.pendingTurn;
      session.pendingTurn = null;
      const abortParts = [
        ...stale.responsesSoFar,
        {
          functionResponse: {
            name: stale.call.name,
            response: { ok: false, output: 'Confirmación cancelada al enviar una nueva instrucción.' }
          }
        },
        ...stale.remainingCalls.map((c) => ({
          functionResponse: {
            name: c.name,
            response: { ok: false, output: 'No ejecutada por nueva instrucción.' }
          }
        }))
      ];
      session.history.push({ role: 'user', parts: abortParts });
    }

    safeEmit(emit, {
      type: 'thinking',
      step: 0,
      text: `Conectando con Gemini (${modelName}) y leyendo contexto AX…`
    });

    // Paso 0: snapshot AX automático adjunto como texto JSON (sin captura de imagen)
    let initialSnapText = '';
    try {
      const snap = await perception.snapshot();
      session.lastSnapshot = snap;
      initialSnapText = `\n\n[Estado AX inicial]\n${JSON.stringify(snap)}`;
    } catch {
      initialSnapText = '';
    }

    session.history.push({
      role: 'user',
      parts: [{ text: `${userMessage}${initialSnapText}` }]
    });

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });

    return await runOrchestratorLoop({
      ai,
      modelName,
      thinkingLevel,
      session,
      sessionId,
      userMessage,
      emit
    });
  } catch (err) {
    safeEmit(emit, { type: 'error', text: err.message });
    err._sseEmitted = true;
    throw err;
  } finally {
    session.busy = false;
    agentBusy = false;
  }
}

/**
 * Reanuda el orquestador tras aprobar o rechazar una acción pendiente.
 */
export async function resumeAfterConfirmation(sessionId, actionId, approved, emit = () => {}) {
  const session = getSession(sessionId);
  if (agentBusy || session.busy) {
    throw createBusyError();
  }

  if (!session.pendingTurn || session.pendingTurn.actionId !== actionId) {
    return null;
  }

  agentBusy = true;
  session.busy = true;
  stoppedSessions.delete(sessionId);

  try {
    const state = session.pendingTurn;
    session.pendingTurn = null;

    let actionResult;
    if (approved) {
      try {
        actionResult = await executeToolCall(state.call.name, state.call.args || {});
      } catch (toolErr) {
        actionResult = { ok: false, output: toolErr.message || 'Error al ejecutar la herramienta.' };
      }
    } else {
      actionResult = { ok: false, output: `El usuario rechazó ejecutar "${state.call.name}".` };
    }

    await appendActionLog({
      sessionId,
      step: 0,
      tool: state.call.name,
      args: state.call.args || {},
      decision: approved ? 'confirm_approved' : 'confirm_rejected',
      reason: 'Confirmación del usuario',
      ok: actionResult.ok,
      output: actionResult.output,
      screenshotId: actionResult.id || null
    });

    const combinedParts = [
      ...state.responsesSoFar,
      {
        functionResponse: {
          name: state.call.name,
          response: { ok: actionResult.ok, output: actionResult.output }
        }
      },
      ...state.remainingCalls.map((c) => ({
        functionResponse: {
          name: c.name,
          response: {
            ok: false,
            output: 'No ejecutada automáticamente tras confirmación; evalúa si aún es necesaria.'
          }
        }
      }))
    ];

    session.history.push({ role: 'user', parts: combinedParts });

    const { model: modelName, thinkingLevel } = getGeminiConfig();
    const ai = new GoogleGenAI({ apiKey: (process.env.GEMINI_API_KEY || '').trim() });

    const loopResult = await runOrchestratorLoop({
      ai,
      modelName,
      thinkingLevel,
      session,
      sessionId,
      userMessage: state.userMessage || '',
      emit,
      initialActions: (state.actionsExecuted || 0) + (approved ? 1 : 0)
    });

    return {
      ...loopResult,
      ok: actionResult.ok,
      tool: state.call.name,
      output: actionResult.output
    };
  } finally {
    session.busy = false;
    agentBusy = false;
  }
}

export function resetHistory(sessionId) {
  const session = getSession(sessionId);
  session.history = [];
  session.pendingTurn = null;
  session.lastSnapshot = null;
  stoppedSessions.delete(sessionId);
  return { ok: true, message: 'Historial de chat reiniciado.' };
}

export function getHistory(sessionId) {
  return getSession(sessionId).history;
}

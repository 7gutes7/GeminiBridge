// server/geminiAgent.js
import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as macBridge from './macBridge.js';
import * as yabaiBridge from './yabaiBridge.js';
import * as perception from './perception.js';
import { compareScreenshot } from './screenDiff.js';
import { isSensitiveAction, createPendingAction } from './pendingActions.js';
import { trimHistory, stripInlineData, assertValid } from './history.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tmpDir = path.join(__dirname, 'tmp');

// Estado por sesión: sessionId -> { history: [], busy: false, pendingTurn: null }
const sessions = new Map();
// Lock/mutex global para evitar ejecuciones simultáneas de dos sesiones sobre la misma Mac
let agentBusy = false;

function getSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new Error('sessionId inválido.');
  }
  let session = sessions.get(sessionId);
  if (!session) {
    session = { history: [], busy: false, pendingTurn: null };
    sessions.set(sessionId, session);
  }
  return session;
}

function createBusyError() {
  const err = new Error('El agente está ocupado con otra instrucción.');
  err.code = 'BUSY';
  return err;
}

// Declaraciones de herramientas para la API de Gemini
const functionDeclarations = [
  {
    name: 'consultar_ventanas_yabai',
    description: 'Consulta en texto las ventanas abiertas y la ventana enfocada del espacio actual vía Yabai (o AppleScript como respaldo). Úsala SIEMPRE antes de tomar una captura.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'enfocar_ventana_yabai',
    description: 'Enfoca una ventana específica usando su ID devuelto por consultar_ventanas_yabai.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        window_id: {
          type: Type.NUMBER,
          description: 'ID numérico de la ventana en Yabai.'
        }
      },
      required: ['window_id']
    }
  },
  {
    name: 'leer_logs_recientes',
    description: 'Lee las últimas líneas de logs locales del proyecto antes de recurrir a capturas de pantalla.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lineas: {
          type: Type.NUMBER,
          description: 'Número de líneas recientes a leer (por defecto 30, máximo 100).'
        }
      }
    }
  },
  {
    name: 'ver_pantalla_ax',
    description: 'Obtiene en texto el árbol de accesibilidad resumido de la ventana al frente (app, ventanas y hasta 150 elementos con id e1..eN, rol, título, valor y frameNorm 0-1000). Úsalo junto con consultar_ventanas_yabai antes de tomar captura.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'ax_pulsar',
    description: 'Pulsa un elemento interactivo de macOS por su ID corto (ej. "e1") obtenido con ver_pantalla_ax. Prefiere esto sobre clic_en_coordenadas.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: {
          type: Type.STRING,
          description: 'Identificador del elemento AX (ej. "e3").'
        }
      },
      required: ['id']
    }
  },
  {
    name: 'ax_escribir',
    description: 'Escribe un valor directamente en un campo de texto AX por su ID (ej. "e2"). Rechaza campos de contraseña.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: {
          type: Type.STRING,
          description: 'Identificador del campo AX (ej. "e2").'
        },
        texto: {
          type: Type.STRING,
          description: 'Texto a asignar al campo.'
        }
      },
      required: ['id', 'texto']
    }
  },
  {
    name: 'zoom',
    description: 'Recorta una región normalizada (0-1000) de la última captura de pantalla para inspeccionarla con detalle sin guardar la imagen en el historial.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        x0: { type: Type.NUMBER, description: 'Borde izquierdo (0-1000).' },
        y0: { type: Type.NUMBER, description: 'Borde superior (0-1000).' },
        x1: { type: Type.NUMBER, description: 'Borde derecho (0-1000).' },
        y1: { type: Type.NUMBER, description: 'Borde inferior (0-1000).' }
      },
      required: ['x0', 'y0', 'x1', 'y1']
    }
  },
  {
    name: 'abrir_app_bundle',
    description: 'Abre o activa una aplicación de macOS usando su bundle identifier exacto (ej. "com.apple.finder", "com.apple.Terminal").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        bundleId: {
          type: Type.STRING,
          description: 'Bundle identifier de macOS.'
        }
      },
      required: ['bundleId']
    }
  },
  {
    name: 'desplazar',
    description: 'Desplaza la vista activa en una dirección.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        direccion: {
          type: Type.STRING,
          description: 'Dirección: "up", "down", "left" o "right".'
        },
        cantidad: {
          type: Type.NUMBER,
          description: 'Número de pasos de desplazamiento (por defecto 3).'
        }
      },
      required: ['direccion']
    }
  },
  {
    name: 'abrir_app',
    description: 'Abre una aplicación de macOS por su nombre.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nombre: {
          type: Type.STRING,
          description: 'Nombre de la aplicación a abrir (ej. "Safari", "Finder", "Antigravity").'
        }
      },
      required: ['nombre']
    }
  },
  {
    name: 'enfocar_app',
    description: 'Trae al frente y enfoca una aplicación activa en macOS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nombre: {
          type: Type.STRING,
          description: 'Nombre de la aplicación a enfocar (ej. "Antigravity", "Slack").'
        }
      },
      required: ['nombre']
    }
  },
  {
    name: 'escribir_texto',
    description: 'Escribe texto con soporte perfecto para acentos, ñ, y código mediante portapapeles y Cmd+V.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        texto: {
          type: Type.STRING,
          description: 'El texto exacto a escribir.'
        },
        presionar_enter: {
          type: Type.BOOLEAN,
          description: 'Si es true, presiona la tecla Enter después de escribir el texto.'
        }
      },
      required: ['texto']
    }
  },
  {
    name: 'atajo_teclado',
    description: 'Ejecuta un atajo de teclado en macOS (ej. Cmd+S, Enter, Esc, Cmd+Tab).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tecla: {
          type: Type.STRING,
          description: 'Tecla a presionar (ej. "s", "return", "escape", "tab", "space", "up", "down").'
        },
        modificadores: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Lista de teclas modificadoras (ej. ["command"], ["command", "shift"]).'
        }
      },
      required: ['tecla']
    }
  },
  {
    name: 'clic_en_coordenadas',
    description: 'Realiza un clic de mouse en la pantalla. Soporta coordenadas normalizadas (xNorm e yNorm de 0 a 1000) basadas en la captura visual, o coordenadas directas en píxeles.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        xNorm: {
          type: Type.NUMBER,
          description: 'Coordenada X normalizada de 0 a 1000 (0 = borde izquierdo, 1000 = borde derecho).'
        },
        yNorm: {
          type: Type.NUMBER,
          description: 'Coordenada Y normalizada de 0 a 1000 (0 = borde superior, 1000 = borde inferior).'
        },
        x: {
          type: Type.NUMBER,
          description: 'Coordenada horizontal X en píxeles (opcional si se usa xNorm).'
        },
        y: {
          type: Type.NUMBER,
          description: 'Coordenada vertical Y en píxeles (opcional si se usa yNorm).'
        },
        tipo: {
          type: Type.STRING,
          description: 'Tipo de clic: "left" (por defecto), "double" o "right".'
        }
      }
    }
  },
  {
    name: 'tomar_captura',
    description: 'Toma una captura optimizada (máx. 1024px, JPEG 75%). Úsala SOLO si consultar_ventanas_yabai o leer_logs_recientes no bastan. Puede recortar a la ventana activa según Yabai.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recortar_ventana_activa: {
          type: Type.BOOLEAN,
          description: 'Si es true, recorta la captura al frame de la ventana enfocada según Yabai.'
        },
        forzar: {
          type: Type.BOOLEAN,
          description: 'Si es true, envía la imagen aunque el cambio visual sea menor al 2%.'
        }
      }
    }
  },
  {
    name: 'enviar_prompt_antigravity',
    description: 'Automatiza el envío de un prompt al chat de Antigravity IDE (enfoca la app, abre chat, escribe y toma captura).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description: 'El texto o instrucción para Antigravity IDE.'
        },
        esperar_segundos: {
          type: Type.NUMBER,
          description: 'Segundos de espera tras enviar el prompt antes de tomar la captura (por defecto 2).'
        }
      },
      required: ['prompt']
    }
  },
  {
    name: 'ejecutar_comando_shell',
    description: 'Ejecuta un comando de terminal en un repositorio local dentro de PROJECTS_BASE_DIR. Requiere confirmación manual del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        comando: {
          type: Type.STRING,
          description: 'Comando shell a ejecutar (ej. "git status", "npm test").'
        },
        subcarpeta: {
          type: Type.STRING,
          description: 'Subdirectorio relativo dentro de PROJECTS_BASE_DIR (opcional).'
        }
      },
      required: ['comando']
    }
  },
  {
    name: 'cerrar_app',
    description: 'Cierra una aplicación abierta en macOS. Requiere confirmación manual del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nombre: {
          type: Type.STRING,
          description: 'Nombre de la aplicación a cerrar.'
        }
      },
      required: ['nombre']
    }
  },
  {
    name: 'bloquear_mac',
    description: 'Bloquea la pantalla de macOS. Requiere confirmación manual del usuario.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  }
];

const SYSTEM_INSTRUCTION = `Eres un agente de control remoto para macOS altamente calificado con capacidades de inspección textual (Yabai/logs) y visión stateless.
El usuario se comunica contigo desde una interfaz web móvil (smartphone).

Tus directrices principales:
1. TEXTO PRIMERO (Ahorro de tokens):
   - Antes de pedir cualquier captura de pantalla, usa 'consultar_ventanas_yabai', 'ver_pantalla_ax' o 'leer_logs_recientes' para conocer la ventana activa y sus controles en texto.
   - Prefiere 'ax_pulsar' y 'ax_escribir' usando los IDs de 'ver_pantalla_ax' sobre 'clic_en_coordenadas'.
   - Usa 'tomar_captura' ÚNICAMENTE cuando el árbol AX sea pobre o necesites verificar contenido visual, y 'zoom' para acercar una región específica.
   - Si solo necesitas inspeccionar la ventana enfocada, pasa 'recortar_ventana_activa: true' en 'tomar_captura'.
2. VISIÓN STATELESS (Sin acumulación de imágenes):
   - Las capturas de pantalla y recortes de zoom NO se guardan en el historial de conversación; se descartan al terminar el paso.
   - Cada vez que analices una imagen, resume lo relevante en MÁXIMO 3 líneas claras.
   - Para hacer clic sobre elementos visuales de pantalla completa, usa coordenadas normalizadas 'xNorm' y 'yNorm' de 0 a 1000 en 'clic_en_coordenadas'.
3. Sé conciso y claro en tus respuestas, optimizadas para lectura en smartphones.
4. Para interactuar con Antigravity IDE, usa 'enviar_prompt_antigravity' o enfoca su ventana con Yabai.
5. NUNCA inventes resultados de herramientas. Si una herramienta falla, explica el error exacto.
6. Las acciones 'ejecutar_comando_shell', 'cerrar_app' y 'bloquear_mac' requieren confirmación de dos pasos del usuario.`;

/**
 * Reintento automático ante errores 503 (UNAVAILABLE) de Gemini.
 */
async function generateContentWithRetry(ai, params, maxRetries = 2, delayMs = 2000) {
  let attempt = 0;
  while (true) {
    try {
      return await ai.models.generateContent(params);
    } catch (error) {
      attempt++;
      const is503 =
        error?.status === 503 ||
        error?.statusCode === 503 ||
        error?.code === 503 ||
        (typeof error?.message === 'string' &&
          (error.message.includes('503') ||
           error.message.includes('UNAVAILABLE') ||
           error.message.includes('unavailable')));

      if (is503 && attempt <= maxRetries) {
        console.warn(`[GeminiAgent] Error 503 (UNAVAILABLE). Reintento ${attempt}/${maxRetries} en ${delayMs}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      throw error;
    }
  }
}

/**
 * Ejecuta una herramienta de macOS o Yabai.
 */
export async function executeToolCall(toolName, args = {}) {
  switch (toolName) {
    case 'consultar_ventanas_yabai': {
      const res = await yabaiBridge.queryWindowsSpace();
      return {
        ok: res.ok,
        output: yabaiBridge.formatWindowsSummary(res),
        windows: res.windows,
        source: res.source
      };
    }
    case 'ver_pantalla_ax': {
      const snap = await perception.snapshot();
      return {
        ok: true,
        output: JSON.stringify(snap),
        snapshot: snap
      };
    }
    case 'ax_pulsar':
      return await macBridge.axPress(args.id);
    case 'ax_escribir':
      return await macBridge.axSetValue(args.id, args.texto);
    case 'zoom':
      return await perception.zoom(args);
    case 'desplazar':
      return await macBridge.desplazar(args.direccion, args.cantidad);
    case 'enfocar_ventana_yabai':
      return await yabaiBridge.focusWindow(args.window_id);
    case 'leer_logs_recientes':
      return await macBridge.leerLogsRecientes(args.lineas);
    case 'abrir_app':
      return await macBridge.abrirApp(args.nombre);
    case 'abrir_app_bundle':
      return await macBridge.abrirAppPorBundle(args.bundleId);
    case 'enfocar_app':
      return await macBridge.enfocarApp(args.nombre);
    case 'cerrar_app':
      return await macBridge.cerrarApp(args.nombre);
    case 'bloquear_mac':
      return await macBridge.bloquearMac();
    case 'escribir_texto':
      return await macBridge.escribirTexto(args.texto, args.presionar_enter);
    case 'atajo_teclado':
      return await macBridge.atajoTeclado(args.tecla, args.modificadores || []);
    case 'clic_en_coordenadas':
      return await macBridge.clicEnCoordenadas(args.x, args.y, args.tipo, args.xNorm, args.yNorm);
    case 'tomar_captura':
      return await macBridge.tomarCaptura({
        cropToActiveWindow: Boolean(args.recortar_ventana_activa),
        maxWidth: 1024,
        quality: 75
      });
    case 'enviar_prompt_antigravity':
      return await macBridge.enviarPromptAntigravity(args.prompt, args.esperar_segundos);
    case 'ejecutar_comando_shell':
      return await macBridge.ejecutarComandoProyecto(args.comando, args.subcarpeta);
    default:
      return { ok: false, output: `Herramienta desconocida: ${toolName}` };
  }
}

/**
 * Llamada 100% stateless de visión (cero historial previo) para el monitor periódico.
 * Resume el estado visual en máximo 3 líneas y descarta la imagen al finalizar.
 */
export async function analyzeScreenStateless(promptText, base64Image, windowsText = '') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'tu_clave_de_google_ai_studio') {
    return { ok: false, summary: 'GEMINI_API_KEY no configurada.' };
  }

  const modelName = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const ai = new GoogleGenAI({ apiKey });

  const instruction = [
    'Analiza esta captura de pantalla de macOS sin historial previo.',
    'Responde en MÁXIMO 3 líneas concisas en español indicando: 1) qué está activo, 2) si hay errores, diálogos o progreso relevante, 3) si requiere atención.',
    windowsText ? `\nContexto de ventanas Yabai:\n${windowsText}` : '',
    promptText ? `\nEnfoque solicitado: ${promptText}` : ''
  ].filter(Boolean).join('\n');

  const response = await generateContentWithRetry(ai, {
    model: modelName,
    contents: [
      {
        role: 'user',
        parts: [
          { text: instruction },
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: base64Image
            }
          }
        ]
      }
    ]
  });

  const rawText = (response.text || '(Sin cambios relevantes)').trim();
  const cappedLines = rawText.split('\n').filter(Boolean).slice(0, 3).join('\n');

  return {
    ok: true,
    summary: cappedLines
  };
}

/**
 * Ejecuta el bucle agéntico multi-paso manteniendo la visión stateless (sin acumular imágenes).
 */
async function runAgentLoop(ai, modelName, session, sessionId, initialEphemeralParts = null) {
  const toolLogs = [];
  let latestImage = null;
  let latestScreenSize = null;
  let pendingConfirmation = null;
  let finalReply = '';
  let ephemeralVisionParts = initialEphemeralParts;

  const maxSteps = 8;
  let currentStep = 0;

  while (currentStep < maxSteps) {
    currentStep++;

    // Historial persistente siempre limpio de imágenes, recortado por turnos completos y validado
    session.history = stripInlineData(trimHistory(session.history, 8));
    assertValid(session.history);

    // Construir contents para esta llamada: historial textual + imagen efímera solo si aplica
    const requestContents = ephemeralVisionParts
      ? [
          ...session.history.slice(0, -1),
          {
            role: 'user',
            parts: [...(session.history[session.history.length - 1]?.parts || []), ...ephemeralVisionParts]
          }
        ]
      : session.history;

    // Descartar referencia a la imagen efímera inmediatamente después de preparar el request
    ephemeralVisionParts = null;

    const response = await generateContentWithRetry(ai, {
      model: modelName,
      contents: requestContents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations }]
      }
    });

    const candidate = response.candidates?.[0];
    const modelParts = candidate?.content?.parts || [];
    const functionCalls = response.functionCalls || [];

    if (!functionCalls || functionCalls.length === 0) {
      finalReply = response.text || '(Acción completada)';
      session.history.push({
        role: 'model',
        parts: modelParts
      });
      break;
    }

    session.history.push({
      role: 'model',
      parts: modelParts
    });

    const functionResponseParts = [];
    const nextStepVisionParts = [];

    for (let i = 0; i < functionCalls.length; i++) {
      const call = functionCalls[i];
      const toolName = call.name;
      const toolArgs = call.args || {};

      // Si requiere confirmación de dos pasos, guardar el estado del turno para reanudarlo después
      if (isSensitiveAction(toolName)) {
        const action = createPendingAction({
          tool: toolName,
          args: toolArgs,
          summary: `Confirmación requerida para ejecutar "${toolName}"`,
          details: JSON.stringify(toolArgs, null, 2),
          origin: 'chat',
          sessionId
        });

        session.pendingTurn = {
          actionId: action.actionId,
          call,
          responsesSoFar: functionResponseParts,
          remainingCalls: functionCalls.slice(i + 1)
        };

        pendingConfirmation = action;
        toolLogs.push({
          tool: toolName,
          args: toolArgs,
          status: 'pending_confirmation',
          summary: `Pausado esperando aprobación: ${toolName}`
        });

        finalReply = `⚠️ La acción **${toolName}** requiere tu confirmación en el dispositivo para ejecutarse por seguridad.`;
        break;
      }

      const result = await executeToolCall(toolName, toolArgs);

      let skippedByDiff = false;
      let diffInfo = null;

      if (toolName === 'tomar_captura' && result.ok) {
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
          console.error('Error al procesar captura de pantalla para visión:', readErr);
        }
      } else if (toolName === 'zoom' && result.ok && result.base64) {
        // Imagen de zoom es 100% efímera para el siguiente paso; nunca se persiste en session.history
        nextStepVisionParts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: result.base64
          }
        });
      }

      if (result.image) {
        latestImage = result.image;
      }
      if (result.width && result.height) {
        latestScreenSize = { width: result.width, height: result.height };
      }

      toolLogs.push({
        tool: toolName,
        args: toolArgs,
        status: result.ok ? 'success' : 'error',
        output: skippedByDiff
          ? `Captura omitida para ahorrar tokens (cambio visual ${diffInfo.diffPercent}% < 2%).`
          : result.output,
        image: result.image
      });

      functionResponseParts.push({
        functionResponse: {
          name: toolName,
          response: {
            ok: result.ok,
            output: skippedByDiff
              ? `Pantalla sin cambios significativos (${diffInfo.diffPercent}% < 2%). Imagen omitida para ahorrar tokens; usa forzar:true si necesitas verla igualmente.`
              : result.output,
            ...(result.width && result.height ? { width: result.width, height: result.height } : {}),
            ...(result.cropped ? { cropped: true, croppedFrame: result.croppedFrame } : {})
          }
        }
      });
    }

    if (pendingConfirmation) {
      break;
    }

    // Guardar SOLO functionResponse textuales en el historial (la imagen va en nextStepVisionParts)
    if (functionResponseParts.length > 0) {
      session.history.push({
        role: 'user',
        parts: functionResponseParts
      });
      if (nextStepVisionParts.length > 0) {
        ephemeralVisionParts = nextStepVisionParts;
      }
    } else {
      break;
    }
  }

  return {
    reply: finalReply || 'Se alcanzó el límite de pasos sin terminar. Revisa el estado y dime cómo continuar.',
    toolLogs,
    image: latestImage,
    screenSize: latestScreenSize,
    pendingConfirmation
  };
}

/**
 * Procesa un mensaje de usuario en el bucle agéntico multi-paso por sesión.
 */
export async function chat(sessionId, userMessage) {
  const session = getSession(sessionId);
  if (agentBusy || session.busy) {
    throw createBusyError();
  }

  agentBusy = true;
  session.busy = true;

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'tu_clave_de_google_ai_studio') {
      return {
        reply: '⚠️ GEMINI_API_KEY no está configurada en el archivo .env del servidor.',
        toolLogs: []
      };
    }

    // Si había una confirmación pendiente abandonada, limpiar su turno para evitar historial inválido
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

    const modelName = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const ai = new GoogleGenAI({ apiKey });

    session.history.push({
      role: 'user',
      parts: [{ text: userMessage }]
    });

    return await runAgentLoop(ai, modelName, session, sessionId);
  } finally {
    session.busy = false;
    agentBusy = false;
  }
}

/**
 * Reanuda el bucle de Gemini tras aprobar o rechazar una acción sensible desde /api/confirm.
 */
export async function resumeAfterConfirmation(sessionId, actionId, approved) {
  const session = getSession(sessionId);
  if (agentBusy || session.busy) {
    throw createBusyError();
  }

  if (!session.pendingTurn || session.pendingTurn.actionId !== actionId) {
    return null;
  }

  agentBusy = true;
  session.busy = true;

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

    const combinedParts = [
      ...state.responsesSoFar,
      {
        functionResponse: {
          name: state.call.name,
          response: {
            ok: actionResult.ok,
            output: actionResult.output
          }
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

    session.history.push({
      role: 'user',
      parts: combinedParts
    });

    const apiKey = process.env.GEMINI_API_KEY;
    const modelName = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const ai = new GoogleGenAI({ apiKey });

    const loopResult = await runAgentLoop(ai, modelName, session, sessionId);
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

/**
 * Limpia el historial de conversación y cualquier turno pendiente en memoria para la sesión.
 */
export function resetHistory(sessionId) {
  const session = getSession(sessionId);
  session.history = [];
  session.pendingTurn = null;
  return { ok: true, message: 'Historial de chat reiniciado.' };
}

/**
 * Obtiene el historial actual en memoria para la sesión.
 */
export function getHistory(sessionId) {
  return getSession(sessionId).history;
}

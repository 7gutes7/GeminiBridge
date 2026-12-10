// server/geminiAgent.js
import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as macBridge from './macBridge.js';
import * as yabaiBridge from './yabaiBridge.js';
import * as perception from './perception.js';
import * as orchestrator from './agent/orchestrator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tmpDir = path.join(__dirname, 'tmp');

// Declaraciones de herramientas para la API de Gemini
export const functionDeclarations = [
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
        },
        restaurar_portapapeles: {
          type: Type.BOOLEAN,
          description: 'Si es true (por defecto) restaura el portapapeles previo tras pegar; false lo deja con el texto escrito.'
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
          description: 'Tipo de clic: "left" (por defecto), "double", "triple" o "right".'
        }
      }
    }
  },
  {
    name: 'leer_portapapeles',
    description: 'Lee el texto del portapapeles de la Mac (máx. max_chars). Si parece contener datos sensibles (contraseñas, tarjetas, frases semilla) devuelve "[contenido sensible oculto]".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        max_chars: { type: Type.NUMBER, description: 'Máximo de caracteres a devolver (por defecto 4000).' }
      }
    }
  },
  {
    name: 'escribir_portapapeles',
    description: 'Copia un texto al portapapeles de la Mac (sin pegarlo).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        texto: { type: Type.STRING, description: 'Texto a copiar al portapapeles.' }
      },
      required: ['texto']
    }
  },
  {
    name: 'mover_cursor',
    description: 'Mueve el cursor del mouse sin hacer clic (útil para hover/tooltips). Coordenadas normalizadas de 0 a 1000.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        xNorm: { type: Type.NUMBER, description: 'X normalizada de 0 (izquierda) a 1000 (derecha).' },
        yNorm: { type: Type.NUMBER, description: 'Y normalizada de 0 (arriba) a 1000 (abajo).' }
      },
      required: ['xNorm', 'yNorm']
    }
  },
  {
    name: 'arrastrar_cursor',
    description: 'Arrastra con el mouse desde (x1,y1) hasta (x2,y2), coordenadas normalizadas de 0 a 1000 (mover ventanas, seleccionar texto, sliders).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        x1: { type: Type.NUMBER, description: 'X inicial normalizada (0-1000).' },
        y1: { type: Type.NUMBER, description: 'Y inicial normalizada (0-1000).' },
        x2: { type: Type.NUMBER, description: 'X final normalizada (0-1000).' },
        y2: { type: Type.NUMBER, description: 'Y final normalizada (0-1000).' },
        duracionMs: { type: Type.NUMBER, description: 'Duración aproximada del arrastre en milisegundos (opcional).' }
      },
      required: ['x1', 'y1', 'x2', 'y2']
    }
  },
  {
    name: 'consultar_todas_ventanas',
    description: 'Lista en texto las ventanas de TODOS los Spaces/escritorios (con space y display si Yabai está activo; si no, apps visibles con sus ventanas). Úsala para encontrar ventanas fuera del espacio actual y luego enfocar_ventana_yabai.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'enviar_prompt_claude',
    description: 'Envía un prompt al chat de Claude (app Claude Desktop o pestaña claude.ai en Chrome/Safari), verifica el foco en el campo de entrada, espera a que la respuesta se estabilice y toma captura final.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: 'Texto o instrucción para Claude.' },
        esperar_segundos: { type: Type.NUMBER, description: 'Segundos máximos de espera por estabilidad (por defecto 60).' },
        destino: { type: Type.STRING, description: 'Dónde está Claude: "desktop", "navegador" o "auto" (por defecto; Desktop si está abierto, si no el navegador).' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'leer_respuesta_claude',
    description: 'Lee los últimos 2000 caracteres del chat de Claude (Desktop o claude.ai en navegador) usando el árbol AX.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        destino: { type: Type.STRING, description: '"desktop", "navegador" o "auto" (por defecto).' }
      }
    }
  },
  {
    name: 'puente_prompt',
    description: 'Puente entre Claude, Antigravity y el portapapeles: toma texto del origen y lo envía al destino. Con literal=true lo envía tal cual (anteponiendo texto_extra); con literal=false solo devuelve el texto para que lo adaptes y lo envíes tú. No envía texto sensible.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        origen: { type: Type.STRING, description: 'De dónde tomar el texto: "claude", "antigravity", "portapapeles" o "seleccion" (copia la selección de la app frontal con Cmd+C).' },
        destino: { type: Type.STRING, description: 'A dónde enviarlo: "claude", "antigravity" o "portapapeles".' },
        literal: { type: Type.BOOLEAN, description: 'Si es true (por defecto) envía el texto tal cual; si es false solo lo devuelve sin enviar.' },
        texto_extra: { type: Type.STRING, description: 'Instrucción opcional que se antepone al texto (ej. "Revisa esta respuesta:").' },
        esperar_segundos: { type: Type.NUMBER, description: 'Segundos máximos de espera por la respuesta del destino.' }
      },
      required: ['origen', 'destino']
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
    description: 'Envía un prompt al chat de Antigravity IDE verificando el foco AX en el campo de chat, espera estabilidad en la respuesta y toma captura final.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description: 'El texto o instrucción para Antigravity IDE.'
        },
        esperar_segundos: {
          type: Type.NUMBER,
          description: 'Segundos máximos de espera por estabilidad tras enviar el prompt (por defecto 20).'
        }
      },
      required: ['prompt']
    }
  },
  {
    name: 'leer_respuesta_antigravity',
    description: 'Lee los últimos 1500 caracteres del panel de chat de Antigravity IDE usando el árbol AX.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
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

const DEFAULT_GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'];

/**
 * Devuelve la lista ordenada de modelos de respaldo ante error 429 (sin duplicados ni el modelo primario).
 */
export function getFallbackModels(primaryModel, env = process.env) {
  const raw =
    typeof env?.GEMINI_FALLBACK_MODEL === 'string' && env.GEMINI_FALLBACK_MODEL.trim()
      ? env.GEMINI_FALLBACK_MODEL.split(',')
      : DEFAULT_GEMINI_FALLBACK_MODELS;

  const seen = new Set();
  const list = [];
  for (const item of raw) {
    const candidate = String(item || '').trim();
    if (!candidate || candidate === primaryModel || seen.has(candidate)) continue;
    seen.add(candidate);
    list.push(candidate);
  }
  return list;
}

export function isQuotaOrRateLimitError(error) {
  if (error?.status === 429 || error?.statusCode === 429 || error?.code === 429) {
    return true;
  }
  const msg = typeof error?.message === 'string' ? error.message : '';
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded')
  );
}

function isModelUnavailableError(error) {
  if (error?.status === 404 || error?.statusCode === 404 || error?.code === 404) {
    return true;
  }
  const msg = typeof error?.message === 'string' ? error.message : '';
  return msg.includes('404') || msg.includes('NOT_FOUND');
}

function isInvalidArgumentError(error) {
  if (error?.status === 400 || error?.statusCode === 400 || error?.code === 400) {
    return true;
  }
  const msg = typeof error?.message === 'string' ? error.message : '';
  return msg.includes('400') || msg.includes('INVALID_ARGUMENT');
}

export function sanitizeParamsForModel(params, modelName, stripThinking = false) {
  const next = { ...params, model: modelName };
  if (
    (stripThinking || /^gemini-[12]\./.test(modelName)) &&
    next.config &&
    'thinkingConfig' in next.config
  ) {
    const { thinkingConfig: _omitted, ...restConfig } = next.config;
    next.config = restConfig;
  }
  return next;
}

/**
 * Reintento automático ante errores 503 (UNAVAILABLE) y respaldo automático ante 429 (cuota) de Gemini.
 */
export async function generateContentWithRetry(
  ai,
  params,
  maxRetries = 2,
  delayMs = 2000,
  { fallbackModels } = {}
) {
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
        const waitMs = delayMs * attempt;
        console.warn(`[GeminiAgent] Error 503 (UNAVAILABLE). Reintento ${attempt}/${maxRetries} en ${waitMs}ms...`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }

      if (isQuotaOrRateLimitError(error)) {
        const candidates = Array.isArray(fallbackModels)
          ? fallbackModels.filter((m) => m && m !== params?.model)
          : getFallbackModels(params?.model);

        let lastErr = error;
        for (const fbModel of candidates) {
          console.warn(
            `[GeminiAgent] Error 429 (cuota) en "${params?.model}". Probando respaldo "${fbModel}"...`
          );
          try {
            const res = await ai.models.generateContent(sanitizeParamsForModel(params, fbModel));
            if (res && typeof res === 'object') {
              res._usedModel = fbModel;
            }
            return res;
          } catch (fbError) {
            if (isInvalidArgumentError(fbError) && params?.config?.thinkingConfig) {
              try {
                const retryRes = await ai.models.generateContent(
                  sanitizeParamsForModel(params, fbModel, true)
                );
                if (retryRes && typeof retryRes === 'object') {
                  retryRes._usedModel = fbModel;
                }
                return retryRes;
              } catch (retryErr) {
                lastErr = retryErr;
                if (isQuotaOrRateLimitError(retryErr) || isModelUnavailableError(retryErr)) {
                  continue;
                }
                throw retryErr;
              }
            }
            lastErr = fbError;
            if (isQuotaOrRateLimitError(fbError) || isModelUnavailableError(fbError)) {
              continue;
            }
            throw fbError;
          }
        }
        throw lastErr;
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
      return await macBridge.escribirTexto(args.texto, args.presionar_enter, args.restaurar_portapapeles);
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
    case 'leer_respuesta_antigravity':
      return await macBridge.leerRespuestaAntigravity();
    case 'consultar_todas_ventanas': {
      const res = await yabaiBridge.queryAllWindows();
      return {
        ok: res.ok,
        output: yabaiBridge.formatWindowsSummary(res),
        windows: res.windows,
        source: res.source
      };
    }
    case 'leer_portapapeles':
      return await macBridge.leerPortapapeles(args.max_chars);
    case 'escribir_portapapeles':
      return await macBridge.escribirPortapapeles(args.texto);
    case 'mover_cursor':
      return await macBridge.moverCursor(args.xNorm, args.yNorm);
    case 'arrastrar_cursor':
      return await macBridge.arrastrarCursor(args.x1, args.y1, args.x2, args.y2, args.duracionMs);
    case 'enviar_prompt_claude':
      return await macBridge.enviarPromptClaude(args.prompt, {
        ...(args.esperar_segundos ? { esperarSegundos: args.esperar_segundos } : {}),
        ...(args.destino ? { destino: args.destino } : {})
      });
    case 'leer_respuesta_claude':
      return await macBridge.leerRespuestaClaude(args.destino ? { destino: args.destino } : {});
    case 'puente_prompt':
      return await macBridge.puentePrompt({
        origen: args.origen,
        destino: args.destino,
        literal: args.literal,
        textoExtra: args.texto_extra,
        esperarSegundos: args.esperar_segundos
      });
    case 'ejecutar_comando_shell':
      return await macBridge.ejecutarComandoProyecto(args.comando, args.subcarpeta);
    default:
      return { ok: false, output: `Herramienta desconocida: ${toolName}` };
  }
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-neon';
const DEFAULT_GEMINI_THINKING_LEVEL = 'MEDIUM';
const VALID_THINKING_LEVELS = new Set(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH']);
const PLACEHOLDER_API_KEY = 'tu_clave_de_google_ai_studio';

export function normalizeThinkingLevel(value) {
  if (typeof value !== 'string') return DEFAULT_GEMINI_THINKING_LEVEL;
  const upper = value.trim().toUpperCase();
  return VALID_THINKING_LEVELS.has(upper) ? upper : DEFAULT_GEMINI_THINKING_LEVEL;
}

/**
 * Devuelve el estado de configuración actual de Gemini sin exponer secretos.
 */
export function getGeminiConfig(env = process.env) {
  const apiKey = typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  const model =
    typeof env?.GEMINI_MODEL === 'string' && env.GEMINI_MODEL.trim()
      ? env.GEMINI_MODEL.trim()
      : DEFAULT_GEMINI_MODEL;
  const thinkingLevel = normalizeThinkingLevel(env?.GEMINI_THINKING_LEVEL);

  return {
    configured: Boolean(apiKey && apiKey !== PLACEHOLDER_API_KEY),
    model,
    thinkingLevel
  };
}

/**
 * Verifica conectividad en vivo con la API de Gemini bajo demanda (sin generar tokens).
 */
export async function pingGemini(env = process.env) {
  const { configured, model, thinkingLevel } = getGeminiConfig(env);
  if (!configured) {
    return {
      ok: false,
      configured: false,
      model,
      thinkingLevel,
      error: 'GEMINI_API_KEY no está configurada en .env.'
    };
  }

  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() });
    await ai.models.get({ model });
    return {
      ok: true,
      configured: true,
      model,
      thinkingLevel,
      latencyMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      model,
      thinkingLevel,
      latencyMs: Date.now() - startedAt,
      error: error?.message || 'No se pudo conectar con la API de Gemini.'
    };
  }
}

/**
 * Llamada 100% stateless de visión (cero historial previo) para el monitor periódico.
 * Resume el estado visual en máximo 3 líneas y descarta la imagen al finalizar.
 */
export async function analyzeScreenStateless(promptText, base64Image, windowsText = '') {
  const { configured, model: modelName, thinkingLevel } = getGeminiConfig();
  if (!configured) {
    return { ok: false, summary: 'GEMINI_API_KEY no configurada.' };
  }

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });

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
    ],
    config: {
      thinkingConfig: { thinkingLevel }
    }
  });

  const rawText = (response.text || '(Sin cambios relevantes)').trim();
  const cappedLines = rawText.split('\n').filter(Boolean).slice(0, 3).join('\n');

  return {
    ok: true,
    summary: cappedLines
  };
}

/**
 * Procesa un mensaje de usuario delegando al orquestador inteligente.
 */
export async function chat(sessionId, userMessage) {
  return await orchestrator.run(sessionId, userMessage);
}

/**
 * Reanuda el orquestador tras aprobar o rechazar una acción sensible desde /api/confirm.
 */
export async function resumeAfterConfirmation(sessionId, actionId, approved, emit) {
  return await orchestrator.resumeAfterConfirmation(sessionId, actionId, approved, emit);
}

/**
 * Limpia el historial de conversación y cualquier turno pendiente en memoria para la sesión.
 */
export function resetHistory(sessionId) {
  return orchestrator.resetHistory(sessionId);
}

/**
 * Obtiene el historial actual en memoria para la sesión.
 */
export function getHistory(sessionId) {
  return orchestrator.getHistory(sessionId);
}

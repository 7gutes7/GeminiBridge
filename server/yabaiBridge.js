// server/yabaiBridge.js
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';

const execFileAsync = promisify(execFile);

let yabaiPathCache = null;

/**
 * Resuelve la ruta del binario de yabai en macOS.
 */
async function resolveYabaiPath() {
  if (yabaiPathCache && fs.existsSync(yabaiPathCache)) {
    return yabaiPathCache;
  }

  const candidates = [
    '/opt/homebrew/bin/yabai',
    '/usr/local/bin/yabai',
    '/usr/bin/yabai'
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      yabaiPathCache = candidate;
      return candidate;
    }
  }

  try {
    const { stdout } = await execFileAsync('/usr/bin/which', ['yabai']);
    const resolved = stdout.trim();
    if (resolved && fs.existsSync(resolved)) {
      yabaiPathCache = resolved;
      return resolved;
    }
  } catch {
    // yabai no encontrado en PATH
  }

  return null;
}

/**
 * Comprueba si yabai está instalado y respondiendo.
 */
export async function isYabaiAvailable() {
  const yabaiBin = await resolveYabaiPath();
  if (!yabaiBin) return false;
  try {
    await execFileAsync(yabaiBin, ['-m', 'query', '--spaces', '--space'], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Fallback ligero con AppleScript cuando yabai no está disponible o detenido.
 */
async function fallbackFrontmostWindow() {
  try {
    const script = `
      tell application "System Events"
        set frontApp to first application process whose frontmost is true
        set appName to name of frontApp
        set winTitle to ""
        try
          set winTitle to name of front window of frontApp
        end try
        return appName & "|||" & winTitle
      end tell
    `;
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 2500 });
    const [app = 'Desconocida', title = ''] = stdout.trim().split('|||');
    return {
      ok: true,
      source: 'osascript-fallback',
      windows: [
        {
          id: null,
          app: app.trim(),
          title: title.trim(),
          focused: true,
          minimized: false,
          visible: true,
          frame: null
        }
      ]
    };
  } catch (error) {
    return {
      ok: false,
      source: 'osascript-fallback',
      windows: [],
      error: error.message
    };
  }
}

/**
 * Consulta las ventanas del espacio activo con `yabai -m query --windows --space`.
 * Devuelve una estructura compacta lista para contexto textual (Texto primero).
 */
export async function queryWindowsSpace() {
  const yabaiBin = await resolveYabaiPath();
  if (!yabaiBin) {
    return await fallbackFrontmostWindow();
  }

  try {
    const { stdout } = await execFileAsync(
      yabaiBin,
      ['-m', 'query', '--windows', '--space'],
      { timeout: 2500, maxBuffer: 512 * 1024 }
    );

    const raw = JSON.parse(stdout);
    const windows = Array.isArray(raw)
      ? raw
          .filter((w) => !w['is-hidden'] && w.app)
          .map((w) => ({
            id: w.id,
            app: w.app,
            title: (w.title || '').slice(0, 120),
            focused: Boolean(w['has-focus']),
            minimized: Boolean(w['is-minimized']),
            visible: Boolean(w['is-visible']),
            frame: w.frame
              ? {
                  x: Math.round(Number(w.frame.x) || 0),
                  y: Math.round(Number(w.frame.y) || 0),
                  w: Math.round(Number(w.frame.w) || 0),
                  h: Math.round(Number(w.frame.h) || 0)
                }
              : null
          }))
      : [];

    return {
      ok: true,
      source: 'yabai',
      windows
    };
  } catch {
    return await fallbackFrontmostWindow();
  }
}

/**
 * Devuelve la ventana actualmente enfocada (incluyendo su `frame` si Yabai está activo).
 */
export async function getFocusedWindow() {
  const result = await queryWindowsSpace();
  if (!result.ok || result.windows.length === 0) return null;
  return result.windows.find((w) => w.focused) || result.windows[0] || null;
}

/**
 * Enfoca una ventana específica por su ID de Yabai.
 */
export async function focusWindow(windowId) {
  const id = Number(windowId);
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, output: 'ID de ventana inválido.' };
  }

  const yabaiBin = await resolveYabaiPath();
  if (!yabaiBin) {
    return { ok: false, output: 'yabai no está instalado o no está en PATH.' };
  }

  try {
    await execFileAsync(yabaiBin, ['-m', 'window', '--focus', String(id)], { timeout: 2500 });
    return { ok: true, output: `Ventana ${id} enfocada con Yabai.` };
  } catch (error) {
    return { ok: false, output: `Error al enfocar ventana ${id} con Yabai: ${error.message}` };
  }
}

/**
 * Formatea las ventanas activas en texto compacto para evitar enviar imágenes innecesarias.
 */
export function formatWindowsSummary(queryResult) {
  if (!queryResult?.ok || !queryResult.windows?.length) {
    return 'No se detectaron ventanas activas en el espacio actual.';
  }

  const lines = queryResult.windows.slice(0, 15).map((w) => {
    const focusTag = w.focused ? '[FOCO] ' : '';
    const frameTag = w.frame ? ` (${w.frame.x},${w.frame.y} ${w.frame.w}x${w.frame.h})` : '';
    const idTag = w.id !== null && w.id !== undefined ? `#${w.id} ` : '';
    const titlePart = w.title ? ` — "${w.title}"` : '';
    return `${focusTag}${idTag}${w.app}${titlePart}${frameTag}`;
  });

  return `[Fuente: ${queryResult.source}]\n${lines.join('\n')}`;
}

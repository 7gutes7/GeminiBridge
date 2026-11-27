// server/macBridge.js
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getFocusedWindow } from './yabaiBridge.js';
import { getElementById, snapshot } from './perception.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tmpDir = path.join(__dirname, 'tmp');
const shotsDir = path.join(tmpDir, 'shots');
const MAX_STORED_SHOTS = 30;

// Asegurar directorios temporales
if (!fs.existsSync(tmpDir)) {
  fs.mkdirSync(tmpDir, { recursive: true });
}
if (!fs.existsSync(shotsDir)) {
  fs.mkdirSync(shotsDir, { recursive: true });
}

let latestScreenshotPath = null;

// Caché de ruta de cliclick
let cliclickPathCache = null;

/**
 * Lista las aplicaciones instaladas en macOS leyendo /Applications y /System/Applications.
 * Filtra solo archivos .app, elimina la extensión, quita duplicados y ordena alfabéticamente.
 */
export async function listarApps() {
  const dirs = ['/Applications', '/System/Applications'];
  const appSet = new Set();

  for (const dir of dirs) {
    try {
      const files = await fs.promises.readdir(dir);
      for (const file of files) {
        if (file.endsWith('.app')) {
          appSet.add(file.slice(0, -4));
        }
      }
    } catch {
      // Continuar silenciosamente si una ruta no está disponible
    }
  }

  return Array.from(appSet).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
}

/**
 * Comprueba si cliclick está disponible en el sistema.
 */
export async function isCliclickAvailable() {
  if (cliclickPathCache) return true;
  const candidates = [
    '/opt/homebrew/bin/cliclick',
    '/usr/local/bin/cliclick',
    '/usr/bin/cliclick'
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cliclickPathCache = candidate;
      return true;
    }
  }

  try {
    const { stdout } = await execFileAsync('/usr/bin/which', ['cliclick']);
    const resolved = stdout.trim();
    if (resolved && fs.existsSync(resolved)) {
      cliclickPathCache = resolved;
      return true;
    }
  } catch {
    // No instalado
  }

  return false;
}

/**
 * Abre una aplicación en macOS por su bundle identifier.
 */
export async function abrirAppPorBundle(bundleId) {
  if (typeof bundleId !== 'string' || !/^[A-Za-z0-9.\-]+$/.test(bundleId)) {
    return { ok: false, output: 'bundleId inválido.' };
  }
  try {
    await execFileAsync('/usr/bin/open', ['-b', bundleId]);
    return { ok: true, output: `Aplicación "${bundleId}" abierta correctamente.` };
  } catch (error) {
    return { ok: false, output: `Error al abrir bundle "${bundleId}": ${error.message}` };
  }
}

/**
 * Abre una aplicación en macOS.
 */
export async function abrirApp(nombre) {
  try {
    await execFileAsync('/usr/bin/open', ['-a', nombre]);
    return { ok: true, output: `Aplicación "${nombre}" abierta correctamente.` };
  } catch (error) {
    return { ok: false, output: `Error al abrir app "${nombre}": ${error.message}` };
  }
}

/**
 * Enfoca (trae al frente) una aplicación usando AppleScript.
 */
export async function enfocarApp(nombre) {
  try {
    const script = `tell application "${nombre.replace(/"/g, '\\"')}" to activate`;
    await execFileAsync('/usr/bin/osascript', ['-e', script]);
    return { ok: true, output: `Aplicación "${nombre}" enfocada.` };
  } catch (error) {
    return { ok: false, output: `Error al enfocar app "${nombre}": ${error.message}` };
  }
}

/**
 * Cierra una aplicación en macOS.
 */
export async function cerrarApp(nombre) {
  try {
    const script = `tell application "${nombre.replace(/"/g, '\\"')}" to quit`;
    await execFileAsync('/usr/bin/osascript', ['-e', script]);
    return { ok: true, output: `Aplicación "${nombre}" cerrada.` };
  } catch (error) {
    return { ok: false, output: `Error al cerrar app "${nombre}": ${error.message}` };
  }
}

/**
 * Bloquea la pantalla de macOS.
 */
export async function bloquearMac() {
  try {
    // Atajo estándar de bloqueo en macOS (Cmd + Ctrl + Q) y suspender pantalla
    const script = 'tell application "System Events" to key code 12 using {control down, command down}';
    await execFileAsync('/usr/bin/osascript', ['-e', script]);
    await execFileAsync('/usr/bin/pmset', ['displaysleepnow']);
    return { ok: true, output: 'Mac bloqueada correctamente.' };
  } catch (error) {
    return { ok: false, output: `Error al bloquear Mac: ${error.message}` };
  }
}

function writeClipboardText(text) {
  return new Promise((resolve, reject) => {
    const proc = execFile('/usr/bin/pbcopy', [], (err) => {
      if (err) return reject(err);
      resolve();
    });
    proc.stdin.write(text, 'utf8');
    proc.stdin.end();
  });
}

/**
 * Escribe texto confiablemente usando pbcopy + Cmd+V para soportar acentos, ñ, y código.
 * Preserva y restaura el portapapeles previo del usuario si pbpaste tiene éxito.
 */
export async function escribirTexto(texto, presionarEnter = false) {
  let previousClipboard = null;
  let hasPreviousClipboard = false;

  try {
    const { stdout } = await execFileAsync('/usr/bin/pbpaste', [], {
      maxBuffer: 5 * 1024 * 1024
    });
    previousClipboard = stdout;
    hasPreviousClipboard = true;
  } catch {
    // Continuar sin restaurar si pbpaste falla
  }

  try {
    await writeClipboardText(texto);

    const pasteScript = 'tell application "System Events" to keystroke "v" using command down';
    await execFileAsync('/usr/bin/osascript', ['-e', pasteScript]);

    if (presionarEnter) {
      await new Promise((r) => setTimeout(r, 150));
      const enterScript = 'tell application "System Events" to key code 36';
      await execFileAsync('/usr/bin/osascript', ['-e', enterScript]);
    }

    if (hasPreviousClipboard) {
      await new Promise((r) => setTimeout(r, 300));
      try {
        await writeClipboardText(previousClipboard);
      } catch {
        // Ignorar errores al restaurar portapapeles
      }
    }

    return {
      ok: true,
      output: presionarEnter
        ? `Texto escrito (${texto.length} caracteres) con Enter.`
        : `Texto escrito (${texto.length} caracteres).`
    };
  } catch (error) {
    return { ok: false, output: `Error en escribirTexto: ${error.message}` };
  }
}

/**
 * Ejecuta atajos de teclado en macOS.
 */
export async function atajoTeclado(tecla, modificadores = []) {
  try {
    const modMap = {
      command: 'command down',
      cmd: 'command down',
      shift: 'shift down',
      option: 'option down',
      alt: 'option down',
      control: 'control down',
      ctrl: 'control down'
    };

    const parsedMods = modificadores
      .map((m) => modMap[m.toLowerCase()])
      .filter(Boolean);

    const modsClause = parsedMods.length > 0 ? ` using {${parsedMods.join(', ')}}` : '';

    const specialKeyCodes = {
      return: 36,
      enter: 36,
      escape: 53,
      esc: 53,
      tab: 48,
      space: 49,
      espacio: 49,
      delete: 51,
      backspace: 51,
      up: 126,
      down: 125,
      left: 123,
      right: 124
    };

    const lowerKey = String(tecla).toLowerCase();
    let script = '';

    if (specialKeyCodes[lowerKey] !== undefined) {
      script = `tell application "System Events" to key code ${specialKeyCodes[lowerKey]}${modsClause}`;
    } else {
      const sanitizedKey = String(tecla).replace(/"/g, '\\"');
      script = `tell application "System Events" to keystroke "${sanitizedKey}"${modsClause}`;
    }

    await execFileAsync('/usr/bin/osascript', ['-e', script]);
    return { ok: true, output: `Atajo ejecutado: ${tecla} [${modificadores.join('+')}]` };
  } catch (error) {
    return { ok: false, output: `Error en atajo de teclado: ${error.message}` };
  }
}

/**
 * Ejecuta AXPress sobre un elemento del último snapshot de percepción.
 */
export async function axPress(id) {
  const entry = getElementById(id);
  if (!entry || !Array.isArray(entry.path) || entry.path.length === 0) {
    return { ok: false, output: `Elemento "${id}" no encontrado. Ejecuta ver_pantalla_ax primero.` };
  }

  const jxaScript = `
function run(argv) {
  var path = JSON.parse(argv[0]);
  var se = Application("System Events");
  var procs = se.processes.whose({ frontmost: true });
  if (!procs || procs.length === 0) throw new Error("No hay proceso al frente");
  var node = procs[0].windows[path[0]];
  for (var i = 1; i < path.length; i++) {
    node = node.uiElements[path[i]];
  }
  try {
    node.actions.byName("AXPress").perform();
  } catch (e) {
    node.click();
  }
  return "OK";
}
`;

  try {
    await execFileAsync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', jxaScript, JSON.stringify(entry.path)], {
      timeout: 4000
    });
    return { ok: true, output: `Acción AXPress ejecutada sobre elemento "${id}".` };
  } catch (error) {
    return { ok: false, output: `Error en axPress("${id}"): ${error.message}` };
  }
}

/**
 * Establece el valor de un campo editable AX del último snapshot.
 * Rechaza siempre campos de contraseña (secure_field / AXSecureTextField).
 */
export async function axSetValue(id, texto) {
  const entry = getElementById(id);
  if (!entry || !Array.isArray(entry.path) || entry.path.length === 0) {
    return { ok: false, output: `Elemento "${id}" no encontrado. Ejecuta ver_pantalla_ax primero.` };
  }

  if (entry.role === 'secure_field' || entry.role === 'AXSecureTextField') {
    return { ok: false, output: 'Campo de contraseña: acción prohibida' };
  }

  const jxaScript = `
function run(argv) {
  var path = JSON.parse(argv[0]);
  var value = String(argv[1] || "");
  var se = Application("System Events");
  var procs = se.processes.whose({ frontmost: true });
  if (!procs || procs.length === 0) throw new Error("No hay proceso al frente");
  var node = procs[0].windows[path[0]];
  for (var i = 1; i < path.length; i++) {
    node = node.uiElements[path[i]];
  }
  if (String(node.role()) === "AXSecureTextField") {
    return "SECURE_FORBIDDEN";
  }
  try {
    node.focused = true;
  } catch (e) {}
  node.value = value;
  return "OK";
}
`;

  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', jxaScript, JSON.stringify(entry.path), String(texto ?? '')],
      { timeout: 4000 }
    );
    if (stdout.trim() === 'SECURE_FORBIDDEN') {
      return { ok: false, output: 'Campo de contraseña: acción prohibida' };
    }
    return { ok: true, output: `Valor asignado en elemento "${id}" (${String(texto ?? '').length} caracteres).` };
  } catch (error) {
    return { ok: false, output: `Error en axSetValue("${id}"): ${error.message}` };
  }
}

/**
 * Desplaza la vista activa en una dirección usando osascript (PageUp/PageDown/flechas).
 */
export async function desplazar(direccion, cantidad = 3) {
  const keyMap = {
    up: 116, // Page Up
    down: 121, // Page Down
    left: 123, // Flecha izquierda
    right: 124 // Flecha derecha
  };

  const dir = String(direccion || '').toLowerCase();
  const keyCode = keyMap[dir];
  if (!keyCode) {
    return { ok: false, output: 'Dirección inválida. Usa "up", "down", "left" o "right".' };
  }

  const steps = Math.max(1, Math.min(20, Math.round(Number(cantidad) || 3)));
  const appleScript = `on run argv
  set kc to (item 1 of argv) as integer
  set n to (item 2 of argv) as integer
  tell application "System Events"
    repeat n times
      key code kc
      delay 0.05
    end repeat
  end tell
end run`;

  try {
    await execFileAsync('/usr/bin/osascript', ['-e', appleScript, String(keyCode), String(steps)], {
      timeout: 5000
    });
    return { ok: true, output: `Desplazamiento "${dir}" ejecutado (${steps} veces).` };
  } catch (error) {
    return { ok: false, output: `Error al desplazar (${dir}): ${error.message}` };
  }
}

/**
 * Hace clic en coordenadas específicas de pantalla usando cliclick.
 * Soporta coordenadas normalizadas (xNorm e yNorm de 0 a 1000) o coordenadas directas en píxeles (x, y).
 */
export async function clicEnCoordenadas(x, y, tipo = 'left', xNorm = null, yNorm = null) {
  const hasCliclick = await isCliclickAvailable();
  if (!hasCliclick) {
    return {
      ok: false,
      output: "cliclick no está instalado en tu Mac. Por favor ejecuta 'brew install cliclick' en Terminal para habilitar clics por coordenadas."
    };
  }

  const { width, height } = await obtenerDimensionesPantalla();

  let targetX = x;
  let targetY = y;

  // Si se reciben coordenadas normalizadas (0 a 1000), convertirlas automáticamente a píxeles reales
  if (xNorm !== undefined && xNorm !== null && yNorm !== undefined && yNorm !== null) {
    targetX = Math.round((Number(xNorm) / 1000) * width);
    targetY = Math.round((Number(yNorm) / 1000) * height);
  } else if (targetX !== undefined && targetY !== undefined && targetX !== null && targetY !== null) {
    targetX = Math.round(Number(targetX));
    targetY = Math.round(Number(targetY));
  } else {
    return {
      ok: false,
      output: 'Coordenadas no válidas: se requiere (xNorm, yNorm) de 0 a 1000 o (x, y) en píxeles.'
    };
  }

  let clickCommand = `c:${targetX},${targetY}`;
  if (tipo === 'double' || tipo === 'dc') {
    clickCommand = `dc:${targetX},${targetY}`;
  } else if (tipo === 'right' || tipo === 'rc') {
    clickCommand = `rc:${targetX},${targetY}`;
  }

  try {
    await execFileAsync(cliclickPathCache, [clickCommand]);
    const normInfo = (xNorm !== null && xNorm !== undefined) ? ` [normalizado: ${xNorm}, ${yNorm}]` : '';
    return {
      ok: true,
      output: `Clic (${tipo}) realizado en (${targetX}, ${targetY})${normInfo} en resolución ${width}x${height}.`,
      x: targetX,
      y: targetY,
      screenWidth: width,
      screenHeight: height
    };
  } catch (error) {
    return { ok: false, output: `Error al hacer clic: ${error.message}` };
  }
}

/**
 * Obtiene las dimensiones lógicas de la pantalla principal en puntos usando NSScreen.
 */
export async function obtenerDimensionesPantalla() {
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', [
      '-l',
      'JavaScript',
      '-e',
      'ObjC.import("AppKit"); var f=$.NSScreen.mainScreen.frame; JSON.stringify({w:f.size.width,h:f.size.height})'
    ]);
    const parsed = JSON.parse(stdout.trim());
    if (Number.isFinite(parsed?.w) && Number.isFinite(parsed?.h) && parsed.w > 0 && parsed.h > 0) {
      return { width: Math.round(parsed.w), height: Math.round(parsed.h) };
    }
  } catch {
    // Fallback
  }
  return { width: 1440, height: 900 };
}

/**
 * Rota la carpeta server/tmp/shots/ dejando solo las N capturas más recientes.
 */
async function rotateShotsDirectory(maxFiles = MAX_STORED_SHOTS) {
  try {
    const entries = await fs.promises.readdir(shotsDir);
    const jpgFiles = entries.filter((name) => name.endsWith('.jpg'));
    if (jpgFiles.length <= maxFiles) return;

    const withStats = await Promise.all(
      jpgFiles.map(async (name) => {
        const fullPath = path.join(shotsDir, name);
        const stat = await fs.promises.stat(fullPath).catch(() => null);
        return stat ? { fullPath, mtimeMs: stat.mtimeMs } : null;
      })
    );

    const sorted = withStats.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs);
    const toDelete = sorted.slice(maxFiles);
    await Promise.all(toDelete.map((item) => fs.promises.unlink(item.fullPath).catch(() => {})));
  } catch {
    // Ignorar errores de rotación
  }
}

/**
 * Devuelve la ruta de la captura de pantalla más reciente disponible.
 */
export async function getLatestScreenshotPath() {
  if (latestScreenshotPath && fs.existsSync(latestScreenshotPath)) {
    return latestScreenshotPath;
  }

  try {
    const entries = await fs.promises.readdir(shotsDir);
    const jpgFiles = entries.filter((name) => name.endsWith('.jpg'));
    if (jpgFiles.length > 0) {
      const withStats = await Promise.all(
        jpgFiles.map(async (name) => {
          const fullPath = path.join(shotsDir, name);
          const stat = await fs.promises.stat(fullPath).catch(() => null);
          return stat ? { fullPath, mtimeMs: stat.mtimeMs } : null;
        })
      );
      const sorted = withStats.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs);
      if (sorted[0]) {
        latestScreenshotPath = sorted[0].fullPath;
        return latestScreenshotPath;
      }
    }
  } catch {
    // Ignorar y pasar al fallback
  }

  const legacyPath = path.join(tmpDir, 'screen.jpg');
  return fs.existsSync(legacyPath) ? legacyPath : null;
}

/**
 * Toma una captura de pantalla optimizada (máx. 1024px, JPEG 75%) y la guarda en server/tmp/shots/<id>.jpg.
 * Si cropToActiveWindow=true y Yabai devuelve el frame de la ventana enfocada, recorta solo esa región.
 * Si no hay recorte Yabai, captura solo la pantalla principal (-D 1).
 */
export async function tomarCaptura({
  cropToActiveWindow = false,
  maxWidth = 1024,
  quality = 75
} = {}) {
  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  const id = crypto.randomUUID();
  const shotPath = path.join(shotsDir, `${id}.jpg`);
  let cropped = false;
  let croppedFrame = null;

  try {
    const captureArgs = ['-t', 'jpg', '-x'];

    if (cropToActiveWindow) {
      const focused = await getFocusedWindow();
      if (focused?.frame && focused.frame.w > 50 && focused.frame.h > 50) {
        const { x, y, w, h } = focused.frame;
        captureArgs.push('-R', `${x},${y},${w},${h}`);
        cropped = true;
        croppedFrame = focused.frame;
      }
    }

    if (!cropped) {
      captureArgs.push('-D', '1');
    }

    captureArgs.push(shotPath);
    await execFileAsync('/usr/sbin/screencapture', captureArgs);

    // Redimensionar a máximo maxWidth (1024px) y comprimir a JPEG quality (75%)
    try {
      await execFileAsync('/usr/bin/sips', [
        '-Z',
        String(maxWidth),
        '-s',
        'formatOptions',
        String(quality),
        shotPath
      ]);
    } catch {
      // Continuar si sips falla
    }

    latestScreenshotPath = shotPath;
    await rotateShotsDirectory(MAX_STORED_SHOTS);

    const { width, height } = await obtenerDimensionesPantalla();

    return {
      ok: true,
      output: cropped
        ? `Captura recortada a la ventana activa (${croppedFrame.w}x${croppedFrame.h}, máx ${maxWidth}px, JPEG ${quality}%).`
        : `Captura de pantalla realizada (máx ${maxWidth}px, JPEG ${quality}%).`,
      id,
      image: `/api/screenshot/${id}`,
      filePath: shotPath,
      width,
      height,
      cropped,
      croppedFrame
    };
  } catch (error) {
    return {
      ok: false,
      output: `Error al tomar captura de pantalla: ${error.message}`
    };
  }
}

/**
 * Lee las últimas líneas de logs locales (logs/*.log o logs/actions.jsonl) para diagnóstico en texto primero.
 */
export async function leerLogsRecientes(lineas = 30) {
  const safeLines = Math.min(100, Math.max(5, Number(lineas) || 30));
  const projectRoot = path.resolve(__dirname, '..');
  const logsDir = path.join(projectRoot, 'logs');

  try {
    if (!fs.existsSync(logsDir)) {
      return {
        ok: true,
        output: 'No hay archivos de log en logs/ todavía.'
      };
    }

    const files = (await fs.promises.readdir(logsDir))
      .filter((f) => f.endsWith('.log') || f.endsWith('.jsonl') || f.endsWith('.txt'))
      .sort();

    if (files.length === 0) {
      return { ok: true, output: 'La carpeta logs/ está vacía.' };
    }

    const latestFile = path.join(logsDir, files[files.length - 1]);
    const content = await fs.promises.readFile(latestFile, 'utf8');
    const tail = content.trim().split('\n').slice(-safeLines).join('\n');

    return {
      ok: true,
      output: `[${files[files.length - 1]} - últimas ${safeLines} líneas]\n${tail || '(vacío)'}`
    };
  } catch (error) {
    return {
      ok: false,
      output: `Error al leer logs recientes: ${error.message}`
    };
  }
}

function extractAntigravityChatText(snap) {
  const elements = Array.isArray(snap?.elements) ? snap.elements : [];
  const textEls = elements.filter((el) => {
    if (el.role !== 'AXStaticText' && el.role !== 'AXTextArea') return false;
    const content = String(el.value || el.title || '').trim();
    return content.length > 0;
  });

  const rightPanelEls = textEls.filter((el) => Number(el.frameNorm?.x) >= 500);
  const chosen = rightPanelEls.length > 0 ? rightPanelEls : textEls;

  return chosen
    .map((el) => String(el.value || el.title || '').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Automatiza el envío de un prompt a Antigravity IDE con verificación de foco AX y espera por estabilidad.
 */
export async function enviarPromptAntigravity(prompt, esperarSegundos = 20) {
  try {
    // 1. Enfocar Antigravity por bundleId y esperar 600ms
    await abrirAppPorBundle('com.google.antigravity-ide');
    await new Promise((r) => setTimeout(r, 600));

    // 2. Pulsar Cmd + ANTIGRAVITY_CHAT_SHORTCUT y esperar 400ms
    const shortcutKey = process.env.ANTIGRAVITY_CHAT_SHORTCUT || 'l';
    await atajoTeclado(shortcutKey, ['command']);
    await new Promise((r) => setTimeout(r, 400));

    // 3. Verificar mediante AX que Antigravity esté al frente con foco en AXTextArea o AXTextField
    let snap = null;
    try {
      snap = await snapshot();
    } catch {
      snap = null;
    }

    const hasChatFocus =
      snap?.app?.bundleId === 'com.google.antigravity-ide' &&
      (snap.elements || []).some(
        (el) => el.focused === true && (el.role === 'AXTextArea' || el.role === 'AXTextField')
      );

    if (!hasChatFocus) {
      const cap = await tomarCaptura({ cropToActiveWindow: true, maxWidth: 1024, quality: 75 });
      return {
        ok: false,
        output: 'No pude enfocar el chat de Antigravity. Abre el panel de chat y reintenta.',
        image: cap.image,
        filePath: cap.filePath,
        width: cap.width,
        height: cap.height
      };
    }

    // 4. Escribir prompt y presionar Enter
    const writeRes = await escribirTexto(prompt, true);
    if (!writeRes.ok) {
      return writeRes;
    }

    // 5. Esperar estabilidad: cada 1500ms comparar texto del panel hasta dos snapshots iguales o timeout
    const maxWaitMs = Math.max(2, Number(esperarSegundos) || 20) * 1000;
    const deadline = Date.now() + maxWaitMs;
    let prevText = null;
    let cycles = 0;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      cycles++;
      let curText = '';
      try {
        const curSnap = await snapshot();
        curText = extractAntigravityChatText(curSnap);
      } catch {
        curText = '';
      }
      if (cycles >= 2 && curText === prevText) {
        break;
      }
      prevText = curText;
    }

    // 6. Tomar captura final optimizada
    const cap = await tomarCaptura({ cropToActiveWindow: true, maxWidth: 1024, quality: 75 });

    return {
      ok: true,
      output: 'Prompt enviado a Antigravity.',
      image: cap.image,
      filePath: cap.filePath,
      width: cap.width,
      height: cap.height
    };
  } catch (error) {
    return { ok: false, output: `Error al enviar prompt a Antigravity: ${error.message}` };
  }
}

/**
 * Lee los últimos 1500 caracteres del panel de chat de Antigravity IDE usando el árbol AX.
 */
export async function leerRespuestaAntigravity() {
  try {
    let snap = null;
    try {
      snap = await snapshot();
    } catch {
      snap = null;
    }

    if (snap?.app?.bundleId !== 'com.google.antigravity-ide') {
      await abrirAppPorBundle('com.google.antigravity-ide');
      await new Promise((r) => setTimeout(r, 350));
      snap = await snapshot();
    }

    const texto = extractAntigravityChatText(snap);
    return {
      ok: true,
      output: texto.slice(-1500) || '(No se detectó texto en el panel de chat de Antigravity)'
    };
  } catch (error) {
    return {
      ok: false,
      output: `Error al leer respuesta de Antigravity: ${error.message}`
    };
  }
}

/**
 * Ejecuta un comando dentro del directorio de proyectos configurado.
 * Requiere confirmación 2-step previa.
 */
export async function ejecutarComandoProyecto(comando, subcarpeta = '') {
  try {
    const baseDir = path.resolve(process.env.PROJECTS_BASE_DIR || path.join(process.env.HOME || '/Users', 'Projects'));
    const targetDir = path.resolve(baseDir, subcarpeta || '.');

    // Prevención estricta de Path Traversal
    if (!targetDir.startsWith(baseDir)) {
      return {
        ok: false,
        output: `Acceso denegado: el directorio destino (${targetDir}) está fuera de PROJECTS_BASE_DIR (${baseDir}).`
      };
    }

    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const { stdout, stderr } = await execFileAsync('/bin/zsh', ['-c', comando], {
      cwd: targetDir,
      timeout: 30000,
      maxBuffer: 1024 * 1024
    });

    const combinedOutput = [
      stdout ? `STDOUT:\n${stdout.slice(0, 4000)}` : '',
      stderr ? `STDERR:\n${stderr.slice(0, 4000)}` : ''
    ].filter(Boolean).join('\n\n') || '(Comando ejecutado sin salida en consola)';

    return {
      ok: true,
      output: combinedOutput
    };
  } catch (error) {
    const errOutput = (error.stdout || error.stderr || error.message || '').slice(0, 4000);
    return {
      ok: false,
      output: `Error al ejecutar comando: ${errOutput}`
    };
  }
}

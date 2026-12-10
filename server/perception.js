// server/perception.js
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  obtenerDimensionesPantalla,
  tomarCaptura,
  getLatestScreenshotPath
} from './macBridge.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const axdumpPath = path.join(__dirname, 'ax', 'axdump.js');
const shotsDir = path.join(__dirname, 'tmp', 'shots');

const MAX_ELEMENTS = 150;
const MAX_VALUE_LEN = 80;
const MAX_TITLE_LEN = 120;

// Mapa en memoria id -> { path, role } del último snapshot
let lastElementMap = new Map();

function clamp01000(val) {
  return Math.max(0, Math.min(1000, Math.round(val)));
}

function getPriorityRank(item) {
  if (item.focused) return 0;
  const isStatic = item.role === 'AXStaticText';
  if (!isStatic && item.title) return 1;
  if (!isStatic) return 2;
  return 3;
}

function normalizeAndPrioritize(rawElements, screenSize, maxElements = MAX_ELEMENTS) {
  if (!Array.isArray(rawElements) || rawElements.length === 0) {
    return [];
  }

  const screenW = Number(screenSize?.width) > 0 ? Number(screenSize.width) : 1440;
  const screenH = Number(screenSize?.height) > 0 ? Number(screenSize.height) : 900;

  const filtered = [];
  for (let i = 0; i < rawElements.length; i++) {
    const el = rawElements[i];
    const frame = el?.frame;
    if (!frame) continue;

    const x = Number(frame.x);
    const y = Number(frame.y);
    const w = Number(frame.w);
    const h = Number(frame.h);

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
      continue;
    }
    if (w <= 0 || h <= 0) continue;

    // Descartar elementos completamente fuera de la pantalla principal
    if (x + w <= 0 || y + h <= 0 || x >= screenW || y >= screenH) {
      continue;
    }

    const rawRole = String(el.role || '');
    const isSecure = rawRole === 'AXSecureTextField' || rawRole === 'secure_field';
    const role = isSecure ? 'secure_field' : rawRole;

    const title = typeof el.title === 'string' ? el.title.trim().slice(0, MAX_TITLE_LEN) : '';

    let value = null;
    if (!isSecure && el.value !== null && el.value !== undefined) {
      const strVal = String(el.value);
      value = strVal.length > MAX_VALUE_LEN ? strVal.slice(0, MAX_VALUE_LEN) : strVal;
    }

    const normX = clamp01000((x / screenW) * 1000);
    const normY = clamp01000((y / screenH) * 1000);
    const normRight = clamp01000(((x + w) / screenW) * 1000);
    const normBottom = clamp01000(((y + h) / screenH) * 1000);
    const normW = Math.max(0, normRight - normX);
    const normH = Math.max(0, normBottom - normY);
    if (normW <= 0 || normH <= 0) continue;

    filtered.push({
      _index: i,
      _path: Array.isArray(el.path) ? el.path : null,
      role,
      title,
      value,
      enabled: el.enabled === undefined ? true : Boolean(el.enabled),
      focused: Boolean(el.focused),
      frameNorm: { x: normX, y: normY, w: normW, h: normH }
    });
  }

  filtered.sort((a, b) => {
    const rankDiff = getPriorityRank(a) - getPriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    return a._index - b._index;
  });

  return filtered.slice(0, Math.max(0, maxElements)).map((item, idx) => ({
    id: `e${idx + 1}`,
    role: item.role,
    title: item.title,
    value: item.value,
    enabled: item.enabled,
    focused: item.focused,
    frameNorm: item.frameNorm,
    _path: item._path
  }));
}

/**
 * Función pura de normalización, filtrado, priorización y límite de elementos AX.
 */
export function normalizeElements(rawElements, screenSize, maxElements = MAX_ELEMENTS) {
  return normalizeAndPrioritize(rawElements, screenSize, maxElements).map(
    ({ _path, ...publicElement }) => publicElement
  );
}

/**
 * Obtiene el descriptor interno { path, role } para un ID del último snapshot.
 */
export function getElementById(id) {
  if (typeof id !== 'string' || !id) return null;
  return lastElementMap.get(id) || null;
}

/**
 * Captura el árbol de accesibilidad resumido de la aplicación al frente.
 */
export async function snapshot({ maxElements = MAX_ELEMENTS } = {}) {
  const { stdout } = await execFileAsync(
    '/usr/bin/osascript',
    ['-l', 'JavaScript', axdumpPath],
    { timeout: 4000, maxBuffer: 4 * 1024 * 1024 }
  );

  const raw = JSON.parse(stdout.trim() || '{}');
  const screenSize = await obtenerDimensionesPantalla();
  const normalizedWithPaths = normalizeAndPrioritize(raw.elements || [], screenSize, maxElements);

  const nextMap = new Map();
  const elements = normalizedWithPaths.map(({ _path, ...el }) => {
    if (_path) {
      nextMap.set(el.id, { path: _path, role: el.role });
    }
    return el;
  });
  lastElementMap = nextMap;

  const actionableCount = elements.filter((el) => el.role !== 'AXStaticText').length;
  const axQuality = actionableCount < 5 ? 'pobre' : 'buena';

  return {
    app: raw.app || { name: '', bundleId: '' },
    windows: Array.isArray(raw.windows) ? raw.windows : [],
    elements,
    axQuality
  };
}

/**
 * Toma una captura optimizada (1024px, JPEG 75%) y devuelve también su base64 efímero.
 */
export async function screenshotForModel(options = {}) {
  const result = await tomarCaptura({
    maxWidth: 1024,
    quality: 75,
    ...options
  });

  if (!result.ok || !result.filePath || !fs.existsSync(result.filePath)) {
    return { ok: false, output: result.output || 'Error al tomar captura.' };
  }

  const buffer = await fs.promises.readFile(result.filePath);
  return {
    ok: true,
    id: result.id,
    filePath: result.filePath,
    base64: buffer.toString('base64'),
    width: result.width,
    height: result.height,
    image: result.image
  };
}

/**
 * Recorta una región normalizada (0–1000) de la última captura usando AppKit (NSImage/NSBitmapImageRep)
 * y la escala a máx. 1024 px JPEG 75% en server/tmp/shots/zoom_<uuid>.jpg.
 */
export async function zoom({ x0, y0, x1, y1 } = {}) {
  const nx0 = Number(x0);
  const ny0 = Number(y0);
  const nx1 = Number(x1);
  const ny1 = Number(y1);

  if (
    !Number.isFinite(nx0) ||
    !Number.isFinite(ny0) ||
    !Number.isFinite(nx1) ||
    !Number.isFinite(ny1) ||
    nx0 < 0 ||
    ny0 < 0 ||
    nx1 > 1000 ||
    ny1 > 1000 ||
    nx1 - nx0 < 5 ||
    ny1 - ny0 < 5
  ) {
    return {
      ok: false,
      output: 'Coordenadas de zoom inválidas: usa x0, y0, x1, y1 en rango 0–1000 con x0 < x1 y y0 < y1.'
    };
  }

  const latestPath = await getLatestScreenshotPath();
  if (!latestPath || !fs.existsSync(latestPath)) {
    return {
      ok: false,
      output: 'No hay ninguna captura previa disponible para hacer zoom.'
    };
  }

  if (!fs.existsSync(shotsDir)) {
    fs.mkdirSync(shotsDir, { recursive: true });
  }

  const id = `zoom_${crypto.randomUUID()}`;
  const outPath = path.join(shotsDir, `${id}.jpg`);

  const jxaCropScript = `
ObjC.import("AppKit");
ObjC.import("Foundation");
function run(argv) {
  var srcPath = argv[0];
  var dstPath = argv[1];
  var x0 = Number(argv[2]);
  var y0 = Number(argv[3]);
  var x1 = Number(argv[4]);
  var y1 = Number(argv[5]);

  var src = $.NSImage.alloc.initWithContentsOfFile(srcPath);
  if (!src || src.representations.count === 0) {
    throw new Error("No se pudo abrir la captura origen");
  }
  var srcRep = src.representations.objectAtIndex(0);
  var pw = Number(srcRep.pixelsWide);
  var ph = Number(srcRep.pixelsHigh);
  if (!(pw > 0 && ph > 0)) {
    throw new Error("Dimensiones de imagen inválidas");
  }

  srcRep.setSize($.NSMakeSize(pw, ph));

  var cropX = Math.max(0, Math.floor((x0 / 1000) * pw));
  var cropY = Math.max(0, Math.floor((y0 / 1000) * ph));
  var cropW = Math.max(1, Math.min(pw - cropX, Math.ceil(((x1 - x0) / 1000) * pw)));
  var cropH = Math.max(1, Math.min(ph - cropY, Math.ceil(((y1 - y0) / 1000) * ph)));
  var flippedY = ph - cropY - cropH;

  var dstRep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
    $(), cropW, cropH, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0
  );
  var ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(dstRep);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext(ctx);
  srcRep.drawInRectFromRectOperationFractionRespectFlippedHints(
    $.NSMakeRect(0, 0, cropW, cropH),
    $.NSMakeRect(cropX, flippedY, cropW, cropH),
    $.NSCompositingOperationCopy,
    1.0,
    false,
    $.NSDictionary.dictionary
  );
  $.NSGraphicsContext.restoreGraphicsState;

  var props = $.NSDictionary.dictionaryWithObjectForKey($(0.85), $.NSImageCompressionFactor);
  var jpgData = dstRep.representationUsingTypeProperties($.NSBitmapImageFileTypeJPEG, props);
  var written = jpgData.writeToFileAtomically(dstPath, true);
  return JSON.stringify({ ok: Boolean(written), cropW: cropW, cropH: cropH });
}
`;

  try {
    await execFileAsync(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', jxaCropScript, latestPath, outPath, String(nx0), String(ny0), String(nx1), String(ny1)],
      { timeout: 5000 }
    );

    if (!fs.existsSync(outPath)) {
      return { ok: false, output: 'Error al guardar el recorte de zoom.' };
    }

    await execFileAsync(
      '/usr/bin/sips',
      ['-Z', '1024', '-s', 'formatOptions', '75', outPath],
      { timeout: 5000 }
    );

    const buffer = await fs.promises.readFile(outPath);
    return {
      ok: true,
      id,
      filePath: outPath,
      base64: buffer.toString('base64'),
      image: `/api/screenshot/${id}`,
      output: `Zoom realizado en región (${nx0},${ny0})–(${nx1},${ny1}) a máx 1024px JPEG 75%.`
    };
  } catch (error) {
    return {
      ok: false,
      output: `Error al hacer zoom: ${error.message}`
    };
  }
}

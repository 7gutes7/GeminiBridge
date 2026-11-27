// server/screenDiff.js
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tmpDir = path.join(__dirname, 'tmp');

const GRID_SIZE = 64;
const PIXEL_NOISE_THRESHOLD = 12; // Ignora ruido mínimo de compresión JPEG (0-255)

let previousHash = null;
let previousLuma = null;

/**
 * Convierte una imagen a una miniatura BMP 64x64 y extrae luminancia en escala de grises.
 */
async function extractLumaGrid(imagePath) {
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }

  const thumbPath = path.join(tmpDir, `diff_thumb_${process.pid}.bmp`);
  try {
    await execFileAsync(
      '/usr/bin/sips',
      ['-s', 'format', 'bmp', '-z', String(GRID_SIZE), String(GRID_SIZE), imagePath, '--out', thumbPath],
      { timeout: 3000 }
    );

    const buf = await fs.promises.readFile(thumbPath);
    if (buf.length < 54 || buf[0] !== 0x42 || buf[1] !== 0x4d) {
      return null;
    }

    const pixelOffset = buf.readUInt32LE(10);
    const width = Math.abs(buf.readInt32LE(18));
    const height = Math.abs(buf.readInt32LE(22));
    const bpp = buf.readUInt16LE(28);
    const bytesPerPixel = Math.floor(bpp / 8);

    if (bytesPerPixel < 3 || width === 0 || height === 0) {
      return null;
    }

    const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
    const luma = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      const rowStart = pixelOffset + y * rowStride;
      for (let x = 0; x < width; x++) {
        const idx = rowStart + x * bytesPerPixel;
        if (idx + 2 >= buf.length) continue;
        const b = buf[idx];
        const g = buf[idx + 1];
        const r = buf[idx + 2];
        // Luminancia estándar Rec.601
        luma[y * width + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
    }

    return luma;
  } catch {
    return null;
  } finally {
    fs.promises.unlink(thumbPath).catch(() => {});
  }
}

/**
 * Compara una captura contra la anterior usando hash SHA-256 + diferencia de píxeles (64x64).
 * Aborta el envío a Gemini cuando el cambio es menor al umbral (por defecto 2%).
 */
export async function compareScreenshot(imagePath, { thresholdPercent = 2.0 } = {}) {
  const imageBuffer = await fs.promises.readFile(imagePath);
  const hash = crypto.createHash('sha256').update(imageBuffer).digest('hex');

  if (previousHash && hash === previousHash) {
    return {
      changed: false,
      diffPercent: 0,
      hash,
      reason: 'hash_identico'
    };
  }

  const currentLuma = await extractLumaGrid(imagePath);

  if (!previousLuma || !currentLuma || previousLuma.length !== currentLuma.length) {
    previousHash = hash;
    previousLuma = currentLuma;
    return {
      changed: true,
      diffPercent: 100,
      hash,
      reason: 'primera_captura_o_cambio_dimensiones'
    };
  }

  let changedPixels = 0;
  const totalPixels = currentLuma.length;

  for (let i = 0; i < totalPixels; i++) {
    if (Math.abs(currentLuma[i] - previousLuma[i]) > PIXEL_NOISE_THRESHOLD) {
      changedPixels++;
    }
  }

  const diffPercent = Number(((changedPixels / totalPixels) * 100).toFixed(2));
  const changed = diffPercent >= thresholdPercent;

  if (changed) {
    previousHash = hash;
    previousLuma = currentLuma;
  }

  return {
    changed,
    diffPercent,
    hash,
    reason: changed ? 'cambio_visual_detectado' : `cambio_menor_al_${thresholdPercent}%`
  };
}

/**
 * Reinicia el estado de comparación visual.
 */
export function resetScreenDiff() {
  previousHash = null;
  previousLuma = null;
}

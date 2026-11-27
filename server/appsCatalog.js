// server/appsCatalog.js
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const iconsDir = path.join(__dirname, 'tmp', 'icons');

const CATALOG_TTL_MS = 5 * 60 * 1000; // 5 minutos
const BUNDLE_ID_RE = /^[A-Za-z0-9.\-]+$/;

let catalogCache = null;
let catalogCachedAt = 0;

function isTruthyFlag(val) {
  return val === true || val === 1 || val === '1' || val === 'true';
}

async function readAppMetadata(appPath) {
  if (!appPath || !appPath.endsWith('.app') || appPath.includes('/Contents/')) {
    return null;
  }

  const infoPlistPath = path.join(appPath, 'Contents', 'Info.plist');
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/plutil',
      ['-convert', 'json', '-o', '-', infoPlistPath],
      { maxBuffer: 1024 * 1024 }
    );
    const plist = JSON.parse(stdout);
    const bundleId = typeof plist.CFBundleIdentifier === 'string' ? plist.CFBundleIdentifier.trim() : '';
    if (!bundleId) return null;
    if (isTruthyFlag(plist.LSUIElement) || isTruthyFlag(plist.LSBackgroundOnly)) {
      return null;
    }

    const fallbackName = path.basename(appPath, '.app');
    const rawName = plist.CFBundleDisplayName || plist.CFBundleName || fallbackName;
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name) return null;

    const iconFile = typeof plist.CFBundleIconFile === 'string' ? plist.CFBundleIconFile.trim() : '';

    return {
      bundleId,
      name,
      path: appPath,
      iconFile
    };
  } catch {
    return null;
  }
}

async function loadBaseCatalog() {
  if (catalogCache && Date.now() - catalogCachedAt < CATALOG_TTL_MS) {
    return catalogCache;
  }

  const userAppsDir = path.join(os.homedir(), 'Applications');
  const { stdout } = await execFileAsync(
    '/usr/bin/mdfind',
    [
      '-onlyin',
      '/Applications',
      '-onlyin',
      '/System/Applications',
      '-onlyin',
      userAppsDir,
      "kMDItemContentType == 'com.apple.application-bundle'"
    ],
    { maxBuffer: 4 * 1024 * 1024 }
  );

  const appPaths = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.app') && !line.includes('/Contents/'));

  const byBundleId = new Map();
  const batchSize = 12;

  for (let i = 0; i < appPaths.length; i += batchSize) {
    const batch = appPaths.slice(i, i + batchSize);
    const items = await Promise.all(batch.map((p) => readAppMetadata(p)));
    for (const item of items) {
      if (!item) continue;
      const existing = byBundleId.get(item.bundleId);
      if (!existing || item.path.length < existing.path.length) {
        byBundleId.set(item.bundleId, item);
      }
    }
  }

  catalogCache = Array.from(byBundleId.values());
  catalogCachedAt = Date.now();
  return catalogCache;
}

async function getRunningBundleIds() {
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', [
      '-e',
      'tell application "System Events" to get bundle identifier of (every process whose background only is false)'
    ]);
    const list = stdout
      .split(', ')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== 'missing value');
    return new Set(list);
  } catch {
    return new Set();
  }
}

/**
 * Devuelve el catálogo de aplicaciones de macOS con bundleId, nombre, ruta y estado en ejecución.
 * El catálogo base se cachea 5 minutos; las apps en ejecución se recalculan siempre.
 */
export async function getCatalog() {
  const [baseApps, runningSet] = await Promise.all([
    loadBaseCatalog(),
    getRunningBundleIds()
  ]);

  return baseApps
    .map((app) => ({
      bundleId: app.bundleId,
      name: app.name,
      path: app.path,
      running: runningSet.has(app.bundleId)
    }))
    .sort((a, b) => {
      if (a.running !== b.running) {
        return a.running ? -1 : 1;
      }
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
}

/**
 * Obtiene y cachea en disco (64px PNG) el icono de una aplicación dado su bundleId.
 * Devuelve la ruta del PNG o null si no existe.
 */
export async function getIcon(bundleId) {
  if (typeof bundleId !== 'string' || !BUNDLE_ID_RE.test(bundleId)) {
    return null;
  }

  if (!fs.existsSync(iconsDir)) {
    fs.mkdirSync(iconsDir, { recursive: true });
  }

  const destPath = path.join(iconsDir, `${bundleId}.png`);
  if (fs.existsSync(destPath)) {
    return destPath;
  }

  const baseApps = await loadBaseCatalog();
  const app = baseApps.find((entry) => entry.bundleId === bundleId);
  if (!app || !app.iconFile) {
    return null;
  }

  const iconFileName = path.extname(app.iconFile) ? app.iconFile : `${app.iconFile}.icns`;
  const icnsPath = path.join(app.path, 'Contents', 'Resources', iconFileName);
  if (!fs.existsSync(icnsPath)) {
    return null;
  }

  try {
    await execFileAsync('/usr/bin/sips', [
      '-s',
      'format',
      'png',
      '-Z',
      '64',
      icnsPath,
      '--out',
      destPath
    ]);
    return fs.existsSync(destPath) ? destPath : null;
  } catch {
    return null;
  }
}

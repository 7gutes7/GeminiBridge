// server/push.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as webpush from 'web-push';

const DEFAULT_SUBJECT = 'mailto:contacto@vectorinside.com';

let webpushImpl = webpush;
let storePath = path.join(os.homedir(), '.mac-remote-ai', 'push-subscriptions.json');
let warnedMissingVapid = false;
let configuredKey = null;

function getVapidEnv() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || DEFAULT_SUBJECT).trim() || DEFAULT_SUBJECT;
  return { publicKey, privateKey, subject };
}

function ensureConfigured() {
  const { publicKey, privateKey, subject } = getVapidEnv();
  if (!publicKey || !privateKey) {
    if (!warnedMissingVapid) {
      warnedMissingVapid = true;
      console.warn('[push] VAPID no configurado: notificaciones deshabilitadas');
    }
    return false;
  }

  const keySignature = `${subject}|${publicKey}|${privateKey}`;
  if (configuredKey !== keySignature) {
    if (typeof webpushImpl?.setVapidDetails === 'function') {
      webpushImpl.setVapidDetails(subject, publicKey, privateKey);
    }
    configuredKey = keySignature;
  }
  return true;
}

export function isEnabled() {
  return ensureConfigured();
}

export function getPublicKey() {
  if (!ensureConfigured()) return null;
  return getVapidEnv().publicKey;
}

export function truncateBody(str, max = 120) {
  if (str === null || str === undefined) return '';
  const text = String(str);
  if (text.length <= max) return text;
  if (max <= 3) return text.slice(0, Math.max(0, max));
  return `${text.slice(0, max - 3)}...`;
}

function readSubscriptions() {
  try {
    if (!fs.existsSync(storePath)) return [];
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubscriptions(list) {
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(storePath, JSON.stringify(list, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(storePath, 0o600);
  } catch {
    // ignorar si el FS no soporta chmod
  }
}

export function listSubscriptions() {
  return readSubscriptions();
}

export function addSubscription(sub) {
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;

  if (
    typeof endpoint !== 'string' ||
    !endpoint.startsWith('https://') ||
    typeof p256dh !== 'string' ||
    p256dh.trim().length === 0 ||
    typeof auth !== 'string' ||
    auth.trim().length === 0
  ) {
    throw new Error('Suscripcion invalida');
  }

  const normalized = {
    endpoint,
    expirationTime: sub.expirationTime ?? null,
    keys: {
      p256dh,
      auth
    }
  };

  const list = readSubscriptions().filter((item) => item?.endpoint !== endpoint);
  list.push(normalized);
  writeSubscriptions(list);
  return normalized;
}

export function removeSubscription(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint) return false;
  const current = readSubscriptions();
  const next = current.filter((item) => item?.endpoint !== endpoint);
  if (next.length !== current.length) {
    writeSubscriptions(next);
    return true;
  }
  return false;
}

export async function notify({ title, body, url, tag } = {}) {
  if (!ensureConfigured()) {
    return { sent: 0, removed: 0, enabled: false };
  }

  const subs = readSubscriptions();
  if (subs.length === 0) {
    return { sent: 0, removed: 0, enabled: true };
  }

  const payload = JSON.stringify({
    title: typeof title === 'string' && title.trim() ? title : 'Next Bridge',
    body: truncateBody(body ?? '', 120),
    url: typeof url === 'string' && url.trim() ? url : '/',
    tag: typeof tag === 'string' && tag.trim() ? tag : undefined
  });

  let sent = 0;
  const toRemove = new Set();

  for (const sub of subs) {
    try {
      await webpushImpl.sendNotification(sub, payload);
      sent++;
    } catch (err) {
      const code = err?.statusCode ?? err?.status;
      if (code === 404 || code === 410) {
        if (sub?.endpoint) {
          toRemove.add(sub.endpoint);
        }
      } else {
        console.warn('[push] Error enviando notificacion:', err?.message || err);
      }
    }
  }

  if (toRemove.size > 0) {
    const remaining = readSubscriptions().filter((item) => !toRemove.has(item?.endpoint));
    writeSubscriptions(remaining);
  }

  return { sent, removed: toRemove.size, enabled: true };
}

export function _setWebPush(mock) {
  webpushImpl = mock || webpush;
  configuredKey = null;
}

export function _setStorePath(newPath) {
  storePath =
    newPath || path.join(os.homedir(), '.mac-remote-ai', 'push-subscriptions.json');
}

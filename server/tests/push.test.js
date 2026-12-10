// server/tests/push.test.js
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  isEnabled,
  getPublicKey,
  addSubscription,
  listSubscriptions,
  notify,
  truncateBody,
  _setWebPush,
  _setStorePath
} from '../push.js';

describe('server/push.js', () => {
  let tmpDir;
  let tmpStore;
  const savedEnv = {};

  beforeEach(() => {
    savedEnv.VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
    savedEnv.VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
    savedEnv.VAPID_SUBJECT = process.env.VAPID_SUBJECT;

    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;

    tmpDir = path.join(os.tmpdir(), `next-bridge-push-test-${crypto.randomUUID()}`);
    tmpStore = path.join(tmpDir, 'push-subscriptions.json');
    _setStorePath(tmpStore);
    _setWebPush(null);
  });

  afterEach(() => {
    if (savedEnv.VAPID_PUBLIC_KEY === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = savedEnv.VAPID_PUBLIC_KEY;

    if (savedEnv.VAPID_PRIVATE_KEY === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = savedEnv.VAPID_PRIVATE_KEY;

    if (savedEnv.VAPID_SUBJECT === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = savedEnv.VAPID_SUBJECT;

    _setWebPush(null);
    _setStorePath(null);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignorar
    }
  });

  it('sin llaves VAPID isEnabled() es false, getPublicKey() es null y notify no lanza', async () => {
    assert.equal(isEnabled(), false);
    assert.equal(getPublicKey(), null);
    const res = await notify({ title: 'Test', body: 'Hola', url: '/', tag: 't1' });
    assert.equal(res.enabled, false);
    assert.equal(res.sent, 0);
  });

  it('dedupe por endpoint: agregar dos veces el mismo endpoint deja 1 suscripcion', () => {
    const endpoint = 'https://push.example.test/sub/abc';
    addSubscription({
      endpoint,
      keys: { p256dh: 'key-1', auth: 'auth-1' }
    });
    addSubscription({
      endpoint,
      keys: { p256dh: 'key-2', auth: 'auth-2' }
    });

    const list = listSubscriptions();
    assert.equal(list.length, 1);
    assert.equal(list[0].endpoint, endpoint);
    assert.equal(list[0].keys.p256dh, 'key-2');
    assert.equal(list[0].keys.auth, 'auth-2');
  });

  it('truncateBody recorta a 120 caracteres incluyendo "..."', () => {
    const short = 'Mensaje corto';
    assert.equal(truncateBody(short), short);

    const long = 'a'.repeat(200);
    const truncated = truncateBody(long);
    assert.equal(truncated.length, 120);
    assert.ok(truncated.endsWith('...'));
    assert.equal(truncated, `${'a'.repeat(117)}...`);
  });

  it('con mock _setWebPush que lanza 410 elimina la suscripcion del almacenamiento', async () => {
    process.env.VAPID_PUBLIC_KEY = 'test-pub-key';
    process.env.VAPID_PRIVATE_KEY = 'test-priv-key';
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';

    const calls = [];
    _setWebPush({
      setVapidDetails() {},
      async sendNotification(sub, payload) {
        calls.push({ sub, payload });
        const err = new Error('Gone');
        err.statusCode = 410;
        throw err;
      }
    });

    const endpoint = 'https://push.example.test/sub/expired';
    addSubscription({
      endpoint,
      keys: { p256dh: 'p256-val', auth: 'auth-val' }
    });
    assert.equal(listSubscriptions().length, 1);
    assert.equal(isEnabled(), true);

    const res = await notify({ title: 'Next Bridge', body: 'Prueba', url: '/', tag: 'test' });
    assert.equal(calls.length, 1);
    assert.equal(res.removed, 1);
    assert.equal(listSubscriptions().length, 0);
  });

  it('validacion rechaza endpoint http:// y keys faltantes', () => {
    assert.throws(
      () =>
        addSubscription({
          endpoint: 'http://insecure.example.test/sub',
          keys: { p256dh: 'p256', auth: 'auth' }
        }),
      /Suscripcion invalida/
    );

    assert.throws(
      () =>
        addSubscription({
          endpoint: 'https://push.example.test/sub/no-keys',
          keys: { p256dh: 'p256' }
        }),
      /Suscripcion invalida/
    );

    assert.throws(
      () =>
        addSubscription({
          endpoint: 'https://push.example.test/sub/empty-auth',
          keys: { p256dh: '', auth: 'auth' }
        }),
      /Suscripcion invalida/
    );
  });
});

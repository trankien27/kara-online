import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSignal } from '../netlify/functions/mic-online.mjs';
import { signalMic, waitMicAnswer } from '../public/mic-online.js';

const origin = 'https://kara.example';
const offer = { type: 'offer', sdp: 'test offer' };
const answer = { type: 'answer', sdp: 'test answer' };

function pairingStore() {
  const records = new Map();
  let version = 0;
  return {
    getWithMetadata: async (key) => records.get(key) ?? null,
    get: async (key) => records.get(key)?.data ?? null,
    delete: async (key) => records.delete(key),
    async setJSON(key, data, options) {
      if (options?.onlyIfMatch && records.get(key)?.etag !== options.onlyIfMatch) {
        return { modified: false };
      }
      records.set(key, { data, etag: String(++version) });
      return { modified: true };
    },
  };
}

function send(store, action, data = {}) {
  return handleSignal(new Request(`${origin}/api/mic-online`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ action, ...data }),
  }), store);
}

test('accepts a retried answer from the same phone and rejects a different answer', async () => {
  const store = pairingStore();
  const created = await send(store, 'create', { sdp: offer });
  assert.equal(created.status, 201);
  const { id, host, remainingMs } = await created.json();
  assert.ok(remainingMs > 0 && remainingMs <= 120_000);
  assert.deepEqual(await (await send(store, 'offer', { id })).json(), { offer });

  const responses = await Promise.all([
    send(store, 'answer', { id, sdp: answer }),
    send(store, 'answer', { id, sdp: answer }),
  ]);
  assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
  assert.equal((await send(store, 'answer', { id, sdp: { ...answer, sdp: 'second phone' } })).status, 409);
  assert.deepEqual(await (await send(store, 'poll', { id, host })).json(), { answer });
});

test('an answer finishing after close cannot recreate a room', async () => {
  const store = pairingStore();
  const { id, host } = await (await send(store, 'create', { sdp: offer })).json();
  const stopBeforeWrite = store.setJSON.bind(store);
  store.setJSON = async (key, data, options) => {
    if (options?.onlyIfMatch) assert.equal((await send(store, 'close', { id, host })).status, 200);
    return stopBeforeWrite(key, data, options);
  };

  assert.equal((await send(store, 'answer', { id, sdp: answer })).status, 409);
  assert.equal((await send(store, 'offer', { id })).status, 404);
  assert.equal(await store.get(`${id}/room`), null);
});

test('two phones pair independently and closing one leaves the other active', async () => {
  const store = pairingStore();
  const first = await (await send(store, 'create', { sdp: offer })).json();
  const second = await (await send(store, 'create', { sdp: offer })).json();
  const secondAnswer = { ...answer, sdp: 'second microphone' };
  assert.notEqual(first.id, second.id);
  assert.equal((await send(store, 'answer', { id: first.id, sdp: answer })).status, 200);
  assert.equal((await send(store, 'answer', { id: second.id, sdp: secondAnswer })).status, 200);
  assert.equal((await send(store, 'close', { id: first.id, host: first.host })).status, 200);
  assert.equal((await send(store, 'poll', { id: first.id, host: first.host })).status, 404);
  assert.deepEqual(await (await send(store, 'poll', { id: second.id, host: second.host })).json(), { answer: secondAnswer });
});

test('legacy rooms can read their answer and delete both records on expiry', async () => {
  const store = pairingStore();
  const id = 'a'.repeat(24);
  const host = 'b'.repeat(24);
  await store.setJSON(`${id}/room`, { host, offer, expires: Date.now() + 60_000 });
  await store.setJSON(`${id}/answer`, answer);
  assert.deepEqual(await (await send(store, 'poll', { id, host })).json(), { answer });

  await store.setJSON(`${id}/room`, { host, offer, expires: Date.now() - 1 });
  assert.equal((await send(store, 'poll', { id, host })).status, 404);
  assert.equal(await store.get(`${id}/room`), null);
  assert.equal(await store.get(`${id}/answer`), null);
});

test('polling retries a transient failure and stops immediately when cancelled', async (t) => {
  const controller = new AbortController();
  let calls = 0;
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 2) controller.abort();
    return Response.json({ error: 'thử lại' }, { status: 503 });
  });
  await assert.rejects(waitMicAnswer({ id: 'room', host: 'host', remainingMs: 5000 }, controller.signal), {
    name: 'AbortError',
  });
  assert.equal(fetch.mock.callCount(), 2);
});

test('expired or invalid QR errors do not retry', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Mã đã hết hạn.' }, { status: 404 }));
  await assert.rejects(signalMic('poll', {}), { message: 'Mã đã hết hạn.', status: 404 });
  assert.equal(fetch.mock.callCount(), 1);
});

test('Netlify caches only successful searches and varies by query and page', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [] }));
  const originalKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'local-test-key';
  t.after(() => {
    if (originalKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = originalKey;
  });

  const { default: api } = await import('../netlify/functions/api.mjs');
  const search = await api(new Request(`${origin}/api/videos?q=karaoke&pageToken=second`));
  assert.equal(search.status, 200);
  assert.match(search.headers.get('Netlify-CDN-Cache-Control'), /durable.*s-maxage=300/);
  assert.equal(search.headers.get('Netlify-Vary'), 'query=q|pageToken');
  assert.equal(search.headers.get('Cache-Control'), 'no-store');

  const invalidQuery = await api(new Request(`${origin}/api/videos?q=${'a'.repeat(161)}`));
  assert.equal(invalidQuery.status, 400);
  assert.equal(invalidQuery.headers.get('Netlify-CDN-Cache-Control'), null);
  const config = await api(new Request(`${origin}/api/config`));
  assert.equal(config.headers.get('Netlify-CDN-Cache-Control'), null);
  const { microphoneModes, microphoneBridge } = await config.json();
  assert.deepEqual(microphoneModes, ['online', 'usb-direct']);
  assert.equal(microphoneBridge, 'http://127.0.0.1:38766');
});

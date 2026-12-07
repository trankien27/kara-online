import { randomBytes } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import QRCode from 'qrcode';

export const config = {
  path: '/api/mic-online',
  rateLimit: { windowLimit: 100, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

const roomLifetime = 2 * 60_000;
const tokenPattern = /^[a-zA-Z0-9_-]{24}$/;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const token = () => randomBytes(18).toString('base64url');

function description(value, type) {
  return value?.type === type && typeof value.sdp === 'string' && value.sdp.length <= 12_000
    ? { type, sdp: value.sdp }
    : null;
}

export async function handleSignal(request, store) {
  const url = new URL(request.url);
  if (request.method !== 'POST' || !request.headers.get('content-type')?.startsWith('application/json')) {
    return json({ error: 'Yêu cầu ghép nối không hợp lệ.' }, 405);
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ error: 'Hãy ghép nối từ Kara Online.' }, 403);
  let body;
  try {
    const input = await request.text();
    if (input.length > 16_000) return json({ error: 'Dữ liệu ghép nối quá dài.' }, 413);
    body = JSON.parse(input);
  } catch {
    return json({ error: 'Dữ liệu ghép nối không hợp lệ.' }, 400);
  }

  const { action, id, host, sdp } = body ?? {};
  if (action === 'create') {
    const offer = description(sdp, 'offer');
    if (!offer) return json({ error: 'Không tạo được mã ghép nối.' }, 400);
    const id = token();
    const host = token();
    const expires = Date.now() + roomLifetime;
    const link = new URL(`/mic-phone.html?online#${id}`, url.origin).href;
    const qr = await QRCode.toDataURL(link, { margin: 2, width: 220 });
    await store.setJSON(`${id}/room`, { offer, host, expires, answer: null });
    return json({ id, host, qr, link, expires, remainingMs: Math.max(0, expires - Date.now()) }, 201);
  }

  if (typeof id !== 'string' || !tokenPattern.test(id)) return json({ error: 'Mã ghép nối không hợp lệ.' }, 400);
  const roomKey = `${id}/room`;
  const answerKey = `${id}/answer`;
  const stored = await store.getWithMetadata(roomKey, { type: 'json' });
  const room = stored?.data;
  if (!room || room.expires <= Date.now()) {
    if (room) await deleteRoom(store, roomKey, answerKey, room);
    return json({ error: 'Mã ghép nối đã hết hạn. Hãy tạo mã mới trên máy tính.' }, 404);
  }
  if (action === 'offer') return json({ offer: room.offer });
  if (action === 'answer') {
    const answer = description(sdp, 'answer');
    if (!answer) return json({ error: 'Điện thoại chưa tạo được kết nối.' }, 400);
    if (sameAnswer(room.answer, answer)) return json({ paired: true });
    if (!room.answer) {
      if (room.answer === undefined) {
        const previous = await store.get(answerKey, { type: 'json' });
        if (sameAnswer(previous, answer)) return json({ paired: true });
        if (previous) return json({ error: 'Mã này đã được sử dụng.' }, 409);
      }
      const { modified } = await store.setJSON(roomKey, { ...room, answer }, { onlyIfMatch: stored.etag });
      if (modified) return json({ paired: true });
      const updated = await store.get(roomKey, { type: 'json' });
      if (updated?.expires > Date.now() && sameAnswer(updated.answer, answer)) return json({ paired: true });
    }
    return json({ error: 'Mã này đã được sử dụng hoặc đã đóng.' }, 409);
  }
  if (host !== room.host) return json({ error: 'Mã điều khiển không hợp lệ.' }, 403);
  if (action === 'poll') {
    return json({ answer: room.answer === undefined ? await store.get(answerKey, { type: 'json' }) : room.answer });
  }
  if (action === 'close') {
    await deleteRoom(store, roomKey, answerKey, room);
    return json({ closed: true });
  }
  return json({ error: 'Yêu cầu ghép nối không hợp lệ.' }, 400);
}

function sameAnswer(first, second) {
  return first?.type === second.type && first.sdp === second.sdp;
}

async function deleteRoom(store, roomKey, answerKey, room) {
  await store.delete(roomKey);
  if (room.answer === undefined) await store.delete(answerKey);
}

export default async (request) => {
  try {
    return await handleSignal(request, getStore({ name: 'kara-mic-pairing', consistency: 'strong' }));
  } catch {
    return json({ error: 'Không mở được dịch vụ ghép nối. Hãy thử lại.' }, 503);
  }
};

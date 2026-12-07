export async function signalMic(action, data, options) {
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch('/api/mic-online', {
    ...options,
    signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Chưa kết nối được micro. Hãy thử lại.');
  return result;
}

export async function gatherMic(peer, description, signal) {
  signal.throwIfAborted();
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        peer.removeEventListener('icegatheringstatechange', change);
        signal.removeEventListener('abort', abort);
      };
      const finish = () => { cleanup(); resolve(); };
      const change = () => { if (peer.iceGatheringState === 'complete') finish(); };
      const abort = () => { cleanup(); reject(signal.reason); };
      const timeout = setTimeout(finish, 8000);
      peer.addEventListener('icegatheringstatechange', change);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  const result = peer.localDescription.toJSON();
  if (!result.sdp.includes('a=candidate:')) {
    throw new Error('Trình duyệt chưa tìm được đường kết nối. Hãy kiểm tra mạng rồi thử lại.');
  }
  return result;
}

export async function waitMicAnswer(room, signal) {
  while (!signal.aborted && Date.now() < room.expires) {
    const { answer } = await signalMic('poll', { id: room.id, host: room.host }, { signal });
    if (answer) return answer;
    await new Promise((resolve) => setTimeout(resolve, 1600));
  }
  signal.throwIfAborted();
  throw new Error('Mã QR đã hết hạn. Hãy tạo mã mới.');
}

export function watchMicPeer(peer, onConnected, onLost) {
  let disconnected;
  let connected = false;
  const connectionTimeout = setTimeout(() => onLost('Hai thiết bị chưa kết nối được. Hãy kiểm tra chúng dùng cùng mạng.'), 15_000);
  peer.addEventListener('connectionstatechange', () => {
    clearTimeout(disconnected);
    if (peer.connectionState === 'connected') {
      clearTimeout(connectionTimeout);
      if (!connected) onConnected();
      connected = true;
    }
    if (peer.connectionState === 'disconnected') {
      disconnected = setTimeout(() => onLost('Micro đã mất kết nối.'), 3500);
    }
    if (peer.connectionState === 'failed') onLost('Hai thiết bị chưa kết nối được. Hãy kiểm tra chúng dùng cùng mạng.');
  });
  return () => {
    clearTimeout(connectionTimeout);
    clearTimeout(disconnected);
    peer.close();
  };
}

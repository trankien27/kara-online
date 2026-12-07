import { gatherMic, signalMic, waitMicAnswer, watchMicPeer } from './mic-online.js';

const panel = document.querySelector('#mic-panel');
const triggers = [...document.querySelectorAll('[data-open-mic]')];
const modes = document.querySelector('#mic-modes');
const hint = document.querySelector('#mic-hint');
const status = document.querySelector('#mic-status');
const start = document.querySelector('#mic-start');
const stop = document.querySelector('#mic-stop');
const pairing = document.querySelector('#mic-pairing');
const link = document.querySelector('#mic-link');
const qr = document.querySelector('#mic-qr');
const copy = document.querySelector('#mic-copy');
const list = document.querySelector('#mic-sessions');
const template = document.querySelector('#mic-session-template');
const maxSessions = 4;

const sessions = new Set();
let pending;
let nextNumber = 1;
let enabledModes;
const config = fetch('/api/config')
  .then((response) => response.json())
  .then(({ microphoneModes }) => microphoneModes ?? [])
  .catch(() => []);

const selectedMode = () => modes.querySelector(':checked').value;

function showStatus(message = '') {
  status.textContent = message;
  status.hidden = !message;
}

function showMode() {
  const mode = selectedMode();
  hint.textContent = {
    usb: 'Dùng cáp USB dữ liệu, bật Chia sẻ mạng qua USB và tắt Wi-Fi trên điện thoại để đi qua dây.',
    wifi: 'Điện thoại và máy tính cần ở cùng mạng Wi-Fi.',
    online: 'Dùng điện thoại cùng mạng để quét mã, sau đó cấp quyền micro.',
  }[mode];
  if (enabledModes) {
    const available = enabledModes.includes(mode);
    updateControls();
    showStatus(available ? '' : 'Chế độ này chưa được cấu hình địa chỉ mạng và HTTPS. Xem mục Micro điện thoại trong README.');
  }
}

function updateControls() {
  const count = [...sessions].filter((session) => session.connected).length;
  for (const trigger of triggers) {
    trigger.classList.toggle('mic-connected', count > 0);
    trigger.setAttribute('aria-label', count ? `Micro điện thoại (${count} đang kết nối)` : 'Micro điện thoại');
  }
  modes.disabled = Boolean(pending);
  start.hidden = Boolean(pending);
  start.disabled = !enabledModes?.includes(selectedMode()) || sessions.size >= maxSessions;
  stop.hidden = !pending;
}

function clearPairing(session) {
  if (pending !== session) return;
  pending = undefined;
  pairing.hidden = true;
  qr.removeAttribute('src');
  link.value = '';
  link.hidden = true;
}

function setConnected(session, connected) {
  if (!sessions.has(session)) return;
  session.connected = connected;
  session.state.textContent = connected ? 'Đã kết nối' : 'Đang chờ điện thoại kết nối lại';
  session.volume.disabled = !connected;
  if (!connected) session.signal.value = 0;
  if (connected && pending === session) {
    clearPairing(session);
    showStatus(sessions.size >= maxSessions ? `Đã đạt giới hạn ${maxSessions} micro.` : '');
  }
  updateControls();
}

function disconnect(session, message = '') {
  if (!sessions.delete(session)) return;
  clearPairing(session);
  session.controller.abort();
  session.socket?.close();
  session.context?.close().catch(() => {});
  session.closePeer?.();
  clearInterval(session.meter);
  closeRoom(session);
  session.audio.srcObject = null;
  session.row.remove();
  updateControls();
  if (message) showStatus(message);
}

function newSession(mode) {
  const number = nextNumber++;
  const row = template.content.firstElementChild.cloneNode(true);
  const volume = row.querySelector('input');
  const signal = row.querySelector('meter');
  const audio = row.querySelector('audio');
  const state = row.querySelector('.mic-session-state');
  const remove = row.querySelector('.mic-disconnect');
  const session = { controller: new AbortController(), row, volume, signal, audio, state };
  const label = `Micro ${number}`;
  row.querySelector('h3').textContent = label;
  state.textContent = mode === 'usb' ? 'Đang ghép qua cáp USB' : 'Đang ghép qua mạng';
  volume.setAttribute('aria-label', `Âm lượng micro ${number}`);
  signal.setAttribute('aria-label', `Tín hiệu micro ${number}`);
  audio.setAttribute('aria-label', `Phát tiếng micro ${number}`);
  remove.setAttribute('aria-label', `Ngắt kết nối micro ${number}`);
  volume.disabled = true;
  volume.addEventListener('input', () => {
    const level = Number(volume.value) / 100;
    if (session.gain) session.gain.gain.setTargetAtTime(level, session.context.currentTime, 0.01);
    if (audio.srcObject) audio.volume = level;
  });
  remove.addEventListener('click', () => disconnect(session, `Đã ngắt ${label.toLowerCase()}.`));
  list.append(row);
  return session;
}

function closeRoom(session) {
  const room = session.room;
  if (!room) return;
  session.room = null;
  signalMic('close', { id: room.id, host: room.host }, { keepalive: true }).catch(() => {});
}

function showPairing(session, data) {
  if (pending !== session) return;
  qr.src = data.qr;
  link.value = data.link;
  pairing.hidden = false;
  showStatus('Đang chờ điện thoại kết nối…');
}

async function connectOnline(session) {
  if (!window.RTCPeerConnection) throw new Error('Trình duyệt này chưa hỗ trợ kết nối micro.');
  const peer = new RTCPeerConnection({ iceServers: [] });
  session.closePeer = () => peer.close();
  const { signal: abortSignal } = session.controller;
  const { audio, volume, signal } = session;
  peer.addTransceiver('audio', { direction: 'recvonly' });
  peer.addEventListener('track', ({ track }) => {
    if (!sessions.has(session)) return;
    audio.srcObject = new MediaStream([track]);
    audio.volume = Number(volume.value) / 100;
    audio.play().catch(() => { if (sessions.has(session)) audio.hidden = false; });
  });
  const sdp = await gatherMic(peer, await peer.createOffer(), abortSignal);
  session.room = await signalMic('create', { sdp });
  if (!sessions.has(session)) {
    closeRoom(session);
    return;
  }
  showPairing(session, session.room);
  const answer = await waitMicAnswer(session.room, abortSignal);
  if (!sessions.has(session)) return;
  showStatus('Đang kết nối tới điện thoại…');
  session.closePeer = watchMicPeer(peer, () => {
    setConnected(session, true);
    let previousEnergy = 0;
    let previousDuration = 0;
    session.meter = setInterval(async () => {
      const stats = await peer.getStats().catch(() => null);
      if (!sessions.has(session)) return;
      stats?.forEach((entry) => {
        if (entry.type !== 'inbound-rtp' || (entry.kind ?? entry.mediaType) !== 'audio') return;
        const energy = entry.totalAudioEnergy ?? previousEnergy;
        const duration = entry.totalSamplesDuration ?? previousDuration;
        const rms = duration > previousDuration
          ? Math.sqrt(Math.max(0, energy - previousEnergy) / (duration - previousDuration))
          : 0;
        signal.value = Math.max(entry.audioLevel ?? 0, rms);
        previousEnergy = energy;
        previousDuration = duration;
      });
    }, 150);
  }, (message) => disconnect(session, message));
  await peer.setRemoteDescription(answer);
}

async function connect() {
  if (pending || sessions.size >= maxSessions || !enabledModes?.includes(selectedMode())) return;
  const mode = selectedMode();
  const usb = mode === 'usb';
  const session = newSession(mode);
  sessions.add(session);
  pending = session;
  updateControls();
  showStatus('Đang tạo mã ghép nối…');
  try {
    if (mode === 'online') {
      await connectOnline(session);
      return;
    }
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    session.context = context;
    await context.resume();
    await context.audioWorklet.addModule('/mic-audio.js');
    if (!sessions.has(session)) return;
    const playback = new AudioWorkletNode(context, 'mic-playback', {
      outputChannelCount: [1],
      processorOptions: { usb },
    });
    const gain = context.createGain();
    gain.gain.value = Number(session.volume.value) / 100;
    session.gain = gain;
    playback.connect(gain).connect(context.destination);
    playback.port.onmessage = ({ data }) => {
      if (session.connected && sessions.has(session)) session.signal.value = data;
    };

    const response = await fetch(`/api/mic/session?mode=${mode}`, {
      method: 'POST',
      signal: session.controller.signal,
    });
    const data = await response.json();
    if (!sessions.has(session)) return;
    if (!response.ok) {
      disconnect(session, data.error || 'Không tạo được mã ghép nối.');
      return;
    }
    const socket = new WebSocket(`ws://${location.host}/mic-socket/${data.id}`);
    session.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      showPairing(session, data);
    });
    socket.addEventListener('message', ({ data }) => {
      if (!sessions.has(session)) return;
      if (data instanceof ArrayBuffer) {
        playback.port.postMessage(data, [data]);
        return;
      }
      const { type } = JSON.parse(data);
      const connected = type === 'phone-connected';
      setConnected(session, connected);
      if (!connected) {
        playback.port.postMessage('reset');
        if (!pending) {
          pending = session;
          updateControls();
          showPairing(session, data);
        }
      }
    });
    socket.addEventListener('close', () => disconnect(session, 'Phiên micro đã đóng. Hãy tạo mã mới để kết nối lại.'));
  } catch (error) {
    disconnect(session, mode === 'online' && error.name !== 'TypeError'
      ? error.message
      : 'Không khởi tạo được âm thanh hoặc kết nối. Hãy thử lại.');
  }
}

for (const trigger of triggers) {
  trigger.addEventListener('click', async () => {
    if (panel.open) return;
    panel.showModal();
    const available = await config;
    if (panel.open && !sessions.size && available.includes('online') && selectedMode() === 'online') connect();
  });
}
modes.addEventListener('change', showMode);
start.addEventListener('click', connect);
stop.addEventListener('click', () => disconnect(pending, 'Đã hủy ghép nối.'));
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(link.value);
    showStatus('Đã sao chép liên kết ghép nối.');
  } catch {
    link.hidden = false;
    link.select();
  }
});
start.disabled = true;
showMode();
config.then((available) => {
  enabledModes = available;
  for (const option of modes.querySelectorAll('[name="mic-mode"]')) {
    option.closest('label').hidden = available.length ? !available.includes(option.value) : option.value === 'online';
  }
  modes.hidden = available.length === 1;
  if (available.length === 1) modes.querySelector(`[value="${available[0]}"]`).checked = true;
  if (!sessions.size) showMode();
});
window.addEventListener('pagehide', () => {
  for (const session of sessions) disconnect(session);
});

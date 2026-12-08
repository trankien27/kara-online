import { gatherMic, signalMic, waitMicAnswer, watchMicPeer } from './mic-online.js';

const panel = document.querySelector('#mic-panel');
const triggers = [...document.querySelectorAll('[data-open-mic]')];
const modes = document.querySelector('#mic-modes');
const hint = document.querySelector('#mic-hint');
const usbPicker = document.querySelector('#mic-usb-picker');
const usbDevice = document.querySelector('#mic-usb-device');
const usbStatus = document.querySelector('#mic-usb-status');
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
let bridgeOrigin;
let usbPoll;
let usbDevices = [];
let usbError = '';
const config = fetch('/api/config')
  .then((response) => response.json())
  .catch(() => ({}));

const selectedMode = () => modes.querySelector(':checked').value;

function showStatus(message = '') {
  status.textContent = message;
  status.hidden = !message;
}

function showMode() {
  const mode = selectedMode();
  hint.textContent = {
    'usb-direct': 'Cắm cáp dữ liệu, bật gỡ lỗi USB trên Android rồi chọn điện thoại.',
    usb: 'Dùng cáp USB dữ liệu, bật Chia sẻ mạng qua USB và tắt Wi-Fi trên điện thoại để đi qua dây.',
    wifi: 'Điện thoại và máy tính cần ở cùng mạng Wi-Fi.',
    online: 'Dùng điện thoại cùng mạng để quét mã, sau đó cấp quyền micro.',
  }[mode];
  if (mode === 'usb-direct' && bridgeOrigin) {
    hint.textContent = 'Chạy cầu nối USB trên PC, cắm Android rồi cho phép Chrome kết nối với thiết bị cục bộ nếu được hỏi.';
  }
  if (enabledModes) {
    const available = enabledModes.includes(mode);
    updateControls();
    showStatus(available ? '' : 'Chế độ này chưa được cấu hình địa chỉ mạng và HTTPS. Xem mục Micro điện thoại trong README.');
  }
}

function postMic(path, { direct = false, signal } = {}) {
  const bridge = direct && bridgeOrigin;
  return fetch(`${bridge || ''}${path}`, {
    method: 'POST', signal,
    ...(bridge && { targetAddressSpace: 'loopback', credentials: 'omit' }),
  });
}

function bridgeMessage() {
  return `Không kết nối được cầu nối USB. Chạy npm run bridge -- ${location.origin} trên PC rồi cho phép Chrome truy cập thiết bị cục bộ.`;
}

function updateUsbControls() {
  const visible = enabledModes?.includes('usb-direct') && selectedMode() === 'usb-direct';
  usbPicker.hidden = !visible;
  const message = usbError || (!usbDevices.length ? 'Chưa thấy điện thoại. Kiểm tra cáp và bật gỡ lỗi USB.' : '');
  if (usbStatus.textContent !== message) usbStatus.textContent = message;
  usbStatus.hidden = !visible || !message;
  usbDevice.disabled = Boolean(pending) || !usbDevices.length;

  if (panel.open && visible) {
    usbPoll ??= setInterval(refreshUsbDevices, 1500);
  } else {
    clearInterval(usbPoll);
    usbPoll = undefined;
  }
}

function renderUsbDevices(devices) {
  if (JSON.stringify(devices) === JSON.stringify(usbDevices)) return;
  const selected = usbDevice.value;
  usbDevices = devices;
  const options = devices.map(({ id, name, state }) => {
    const suffix = { unauthorized: ' · Chờ xác nhận trên điện thoại', offline: ' · Ngoại tuyến' }[state] ?? '';
    const option = new Option(`${name}${suffix}`, id);
    option.disabled = state !== 'device';
    return option;
  });
  usbDevice.replaceChildren(...(options.length ? options : [new Option('Chưa có thiết bị', '')]));
  if (options.some((option) => option.value === selected && !option.disabled)) usbDevice.value = selected;
  else if (usbDevice.selectedIndex === -1) usbDevice.selectedIndex = 0;
}

let discoveringUsb = false;
async function refreshUsbDevices() {
  if (discoveringUsb || !panel.open || usbPicker.hidden) return;
  discoveringUsb = true;
  try {
    const response = await postMic('/api/mic/usb-devices', { direct: true });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    usbError = '';
    renderUsbDevices(data.devices);
    for (const session of sessions) {
      if (session.device && !data.devices.some(({ id, state }) => id === session.device && state === 'device')) {
        disconnect(session, 'Đã mất kết nối USB. Cắm lại cáp rồi bấm Kết nối.');
      }
    }
  } catch (error) {
    usbError = error instanceof TypeError
      ? (bridgeOrigin ? bridgeMessage() : 'Không tìm được thiết bị USB. Kiểm tra Kara Online trên máy tính.')
      : error.message;
    renderUsbDevices([]);
  } finally {
    discoveringUsb = false;
    updateControls();
  }
}

function selectedUsbPhone() {
  return usbDevices.find(({ id, state }) => id === usbDevice.value && state === 'device');
}

function updateControls() {
  const count = [...sessions].filter((session) => session.connected).length;
  for (const trigger of triggers) {
    trigger.classList.toggle('mic-connected', count > 0);
    trigger.setAttribute('aria-label', count ? `Micro điện thoại (${count} đang kết nối)` : 'Micro điện thoại');
  }
  modes.disabled = Boolean(pending);
  start.hidden = Boolean(pending);
  const mode = selectedMode();
  const direct = mode === 'usb-direct';
  const device = direct && selectedUsbPhone();
  start.textContent = direct ? 'Kết nối' : (mode === 'online' && !sessions.size ? 'Tạo mã QR' : 'Thêm micro');
  start.disabled = !enabledModes?.includes(mode) || sessions.size >= maxSessions
    || (direct && (!device || [...sessions].some((session) => session.device === device.id)));
  stop.hidden = !pending;
  updateUsbControls();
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

function newSession(mode, device) {
  const number = nextNumber++;
  const row = template.content.firstElementChild.cloneNode(true);
  const volume = row.querySelector('input');
  const signal = row.querySelector('meter');
  const audio = row.querySelector('audio');
  const state = row.querySelector('.mic-session-state');
  const remove = row.querySelector('.mic-disconnect');
  const session = { controller: new AbortController(), row, volume, signal, audio, state, device: device?.id };
  const label = device?.name ?? `Micro ${number}`;
  row.querySelector('h3').textContent = label;
  state.textContent = mode.startsWith('usb') ? 'Đang ghép qua cáp USB' : 'Đang ghép qua mạng';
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
  const direct = mode === 'usb-direct';
  const usb = mode.startsWith('usb');
  const device = direct ? selectedUsbPhone() : undefined;
  if (direct && !device) return;
  const session = newSession(mode, device);
  sessions.add(session);
  pending = session;
  updateControls();
  showStatus(direct ? 'Đang kết nối qua cáp USB…' : 'Đang tạo mã ghép nối…');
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

    const query = new URLSearchParams({ mode });
    if (device) query.set('device', device.id);
    const response = await postMic(`/api/mic/session?${query}`, {
      direct,
      signal: session.controller.signal,
    });
    const data = await response.json();
    if (!sessions.has(session)) return;
    if (!response.ok) {
      disconnect(session, data.error || 'Không tạo được mã ghép nối.');
      return;
    }
    const origin = direct && bridgeOrigin ? bridgeOrigin : location.origin;
    const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/mic-socket/${data.id}`);
    session.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      if (!direct) showPairing(session, data);
    });
    socket.addEventListener('message', ({ data: message }) => {
      if (!sessions.has(session)) return;
      if (message instanceof ArrayBuffer) {
        playback.port.postMessage(message, [message]);
        return;
      }
      const { type } = JSON.parse(message);
      if (type === 'usb-ready') {
        if (pending === session) showStatus('Đã mở trang micro trên Android. Cấp quyền micro nếu được hỏi.');
        return;
      }
      if (type === 'usb-error') {
        disconnect(session, 'Không mở được micro qua USB. Mở khóa Android, kiểm tra cáp rồi thử lại.');
        return;
      }
      const connected = type === 'phone-connected';
      setConnected(session, connected);
      if (!connected) {
        playback.port.postMessage('reset');
        if (!pending) {
          pending = session;
          updateControls();
          if (direct) showStatus('Bật lại micro trên điện thoại để tiếp tục.');
          else showPairing(session, data);
        }
      }
    });
    socket.addEventListener('error', () => {
      if (direct && bridgeOrigin && socket.readyState !== WebSocket.OPEN && pending === session) {
        disconnect(session, bridgeMessage());
      }
    });
    socket.addEventListener('close', () => disconnect(session, direct
      ? 'Phiên USB đã đóng. Bấm Kết nối để thử lại.'
      : 'Phiên micro đã đóng. Hãy tạo mã mới để kết nối lại.'));
  } catch (error) {
    disconnect(session, mode === 'online' && error.name !== 'TypeError' ? error.message
      : direct && bridgeOrigin && error instanceof TypeError ? bridgeMessage()
      : 'Không khởi tạo được âm thanh hoặc kết nối. Hãy thử lại.');
  }
}

for (const trigger of triggers) {
  trigger.addEventListener('click', async () => {
    if (panel.open) return;
    panel.showModal();
    await config;
    updateControls();
    refreshUsbDevices();
    if (panel.open && !sessions.size && enabledModes.length === 1 && selectedMode() === 'online') connect();
  });
}
panel.addEventListener('close', updateControls);
modes.addEventListener('change', () => {
  showMode();
  refreshUsbDevices();
});
usbDevice.addEventListener('change', updateControls);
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
config.then(({ microphoneModes: available = [], microphoneBridge }) => {
  enabledModes = available;
  bridgeOrigin = microphoneBridge;
  for (const option of modes.querySelectorAll('[name="mic-mode"]')) {
    option.closest('label').hidden = available.length ? !available.includes(option.value) : option.value === 'online';
  }
  modes.hidden = available.length === 1;
  if (available.length) modes.querySelector(`[value="${available[0]}"]`).checked = true;
  if (!sessions.size) showMode();
});
window.addEventListener('pagehide', () => {
  for (const session of sessions) disconnect(session);
});

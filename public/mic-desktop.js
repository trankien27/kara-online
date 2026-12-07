const panel = document.querySelector('#mic-panel');
const triggers = [...document.querySelectorAll('[data-open-mic]')];
const modes = document.querySelector('#mic-modes');
const hint = document.querySelector('#mic-hint');
const status = document.querySelector('#mic-status');
const start = document.querySelector('#mic-start');
const stop = document.querySelector('#mic-stop');
const pairing = document.querySelector('#mic-pairing');
const levels = document.querySelector('#mic-levels');
const volume = document.querySelector('#mic-volume');
const signal = document.querySelector('#mic-signal');
const link = document.querySelector('#mic-link');
const qr = document.querySelector('#mic-qr');
const copy = document.querySelector('#mic-copy');

let active;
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
  const usb = selectedMode() === 'usb';
  hint.textContent = usb
    ? 'Dùng cáp USB dữ liệu, bật Chia sẻ mạng qua USB và tắt Wi-Fi trên điện thoại để đi qua dây.'
    : 'Điện thoại và máy tính cần ở cùng mạng Wi-Fi.';
  if (enabledModes) {
    const available = enabledModes.includes(selectedMode());
    start.disabled = !available;
    showStatus(available ? '' : 'Chế độ này chưa được cấu hình địa chỉ mạng và HTTPS. Xem mục Micro điện thoại trong README.');
  }
}

function setConnected(connected) {
  for (const trigger of triggers) trigger.classList.toggle('mic-connected', connected);
  levels.hidden = !connected;
  if (!connected) signal.value = 0;
}

function disconnect(session, message = '') {
  if (active !== session) return;
  active = null;
  session.controller.abort();
  session.socket?.close();
  session.context?.close().catch(() => {});
  setConnected(false);
  modes.disabled = false;
  start.hidden = false;
  stop.hidden = true;
  pairing.hidden = true;
  qr.removeAttribute('src');
  link.value = '';
  link.hidden = true;
  showMode();
  if (message) showStatus(message);
}

async function connect() {
  if (active) return;
  const mode = selectedMode();
  const usb = mode === 'usb';
  const session = { controller: new AbortController() };
  active = session;
  start.hidden = true;
  stop.hidden = false;
  modes.disabled = true;
  showStatus('Đang tạo mã ghép nối…');
  try {
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    session.context = context;
    await context.resume();
    await context.audioWorklet.addModule('/mic-audio.js');
    const playback = new AudioWorkletNode(context, 'mic-playback', {
      outputChannelCount: [1],
      processorOptions: { usb },
    });
    const gain = context.createGain();
    gain.gain.value = Number(volume.value) / 100;
    session.gain = gain;
    playback.connect(gain).connect(context.destination);
    playback.port.onmessage = ({ data }) => { if (active === session) signal.value = data; };

    const response = await fetch(`/api/mic/session?mode=${mode}`, {
      method: 'POST',
      signal: session.controller.signal,
    });
    const data = await response.json();
    if (active !== session) return;
    if (!response.ok) {
      disconnect(session, data.error || 'Không tạo được mã ghép nối.');
      return;
    }
    const socket = new WebSocket(`ws://${location.host}/mic-socket/${data.id}`);
    session.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      qr.src = data.qr;
      link.value = data.link;
      pairing.hidden = false;
      showStatus('Đang chờ điện thoại kết nối…');
    });
    socket.addEventListener('message', ({ data }) => {
      if (active !== session) return;
      if (data instanceof ArrayBuffer) {
        playback.port.postMessage(data, [data]);
        return;
      }
      const { type } = JSON.parse(data);
      const connected = type === 'phone-connected';
      setConnected(connected);
      pairing.hidden = connected;
      if (!connected) playback.port.postMessage('reset');
      showStatus(connected
        ? `Đã kết nối micro qua ${usb ? 'cáp USB' : 'Wi-Fi'}.`
        : 'Điện thoại đã ngắt. Bạn có thể kết nối lại bằng mã này.');
    });
    socket.addEventListener('close', () => disconnect(session, 'Phiên micro đã đóng. Hãy tạo mã mới để kết nối lại.'));
  } catch {
    disconnect(session, 'Không khởi tạo được âm thanh hoặc kết nối. Hãy thử lại.');
  }
}

for (const trigger of triggers) {
  trigger.addEventListener('click', () => {
    if (!panel.open) panel.showModal();
  });
}
modes.addEventListener('change', showMode);
start.addEventListener('click', connect);
stop.addEventListener('click', () => disconnect(active, 'Đã ngắt kết nối micro.'));
volume.addEventListener('input', () => {
  if (active?.gain) active.gain.gain.setTargetAtTime(Number(volume.value) / 100, active.context.currentTime, 0.01);
});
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
  if (available.length === 1) modes.querySelector(`[value="${available[0]}"]`).checked = true;
  if (!active) showMode();
});

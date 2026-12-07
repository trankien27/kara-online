const start = document.querySelector('#phone-start');
const stop = document.querySelector('#phone-stop');
const status = document.querySelector('#phone-status');
const token = location.hash.slice(1);
let active;

function disconnect(session, message) {
  if (active !== session) return;
  active = null;
  session.stream?.getTracks().forEach((track) => track.stop());
  session.socket?.close();
  session.context?.close().catch(() => {});
  start.disabled = false;
  start.hidden = false;
  stop.hidden = true;
  status.textContent = message;
}

start.addEventListener('click', async () => {
  if (active) return;
  start.disabled = true;
  status.textContent = 'Đang bật micro…';
  const session = {};
  active = session;
  try {
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    session.context = context;
    const ready = context.resume();
    ready.catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (active !== session) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    session.stream = stream;
    await ready;
    await context.audioWorklet.addModule('/mic-audio.js');
    if (active !== session) return;

    const socket = new WebSocket(`wss://${location.host}/mic-socket/${token}`);
    session.socket = socket;
    socket.addEventListener('close', () => disconnect(session, 'Đã mất kết nối. Hãy kiểm tra máy tính và mã QR.'));
    socket.addEventListener('open', () => {
      const source = context.createMediaStreamSource(stream);
      const capture = new AudioWorkletNode(context, 'mic-capture');
      const silent = context.createGain();
      silent.gain.value = 0;
      source.connect(capture).connect(silent).connect(context.destination);
      capture.port.onmessage = ({ data }) => {
        if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096) socket.send(data);
      };
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => disconnect(session, 'Điện thoại đã ngừng cấp tín hiệu micro.'));
      }
      status.textContent = 'Micro đang bật. Bạn có thể bắt đầu hát.';
      start.hidden = true;
      stop.hidden = false;
    });
  } catch (error) {
    disconnect(session, error.name === 'NotAllowedError'
      ? 'Hãy cấp quyền micro cho trang này rồi thử lại.'
      : 'Không mở được micro. Hãy kiểm tra trình duyệt và thiết bị.');
  }
});

stop.addEventListener('click', () => disconnect(active, 'Micro đã tắt. Bạn có thể bật lại.'));
window.addEventListener('pagehide', () => {
  if (active) disconnect(active, 'Micro đã tắt. Bạn có thể bật lại.');
});

if (!/^[a-zA-Z0-9_-]{24}$/.test(token)) {
  start.disabled = true;
  status.textContent = 'Hãy mở trang này bằng mã QR từ Kara Online trên máy tính.';
} else if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
  start.disabled = true;
  status.textContent = 'Trang micro cần HTTPS được điện thoại tin cậy và trình duyệt có hỗ trợ thu âm.';
}

const start = document.querySelector('#phone-start');
const stop = document.querySelector('#phone-stop');
const status = document.querySelector('#phone-status');
const token = location.hash.slice(1);
const online = new URLSearchParams(location.search).has('online');
const usbDirect = !online && location.protocol === 'http:';
let active;

function disconnect(session, message) {
  if (!session || active !== session) return;
  active = null;
  session.stream?.getTracks().forEach((track) => track.stop());
  session.socket?.close();
  session.context?.close().catch(() => {});
  session.abort?.abort();
  session.closePeer?.();
  start.disabled = false;
  start.hidden = false;
  stop.hidden = true;
  status.textContent = message;
}

function markConnected(stream, session) {
  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => disconnect(session, 'Điện thoại đã ngừng cấp tín hiệu micro.'));
  }
  status.textContent = 'Micro đang bật. Bạn có thể bắt đầu hát.';
  start.hidden = true;
  stop.hidden = false;
}

async function connectOnline(session) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  if (active !== session) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  session.stream = stream;
  const { gatherMic, signalMic, watchMicPeer } = await import('./mic-online.js');
  if (active !== session) return;
  session.abort = new AbortController();
  const { signal } = session.abort;
  const { offer } = await signalMic('offer', { id: token }, { signal });
  if (active !== session) return;
  const peer = new RTCPeerConnection({ iceServers: [] });
  session.closePeer = watchMicPeer(peer, () => markConnected(stream, session), (message) => disconnect(session, message));
  for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
  await peer.setRemoteDescription(offer);
  const sdp = await gatherMic(peer, await peer.createAnswer(), signal);
  await signalMic('answer', { id: token, sdp }, { signal });
}

async function connect({ automatic = false } = {}) {
  if (active) return;
  start.disabled = true;
  status.textContent = 'Đang bật micro…';
  const session = {};
  active = session;
  try {
    if (online) {
      await connectOnline(session);
      return;
    }
    const createContext = () => new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    if (!automatic) session.context = createContext();
    let ready = session.context?.resume();
    ready?.catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (active !== session) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    session.stream = stream;
    if (automatic) {
      session.context = createContext();
      ready = session.context.resume();
      if (session.context.state !== 'running') {
        start.disabled = false;
        status.textContent = 'Bấm bật micro nếu trình duyệt yêu cầu thao tác trên điện thoại.';
      }
    }
    const context = session.context;
    await ready;
    if (active !== session) return;
    start.disabled = true;
    await context.audioWorklet.addModule('/mic-audio.js');
    if (active !== session) return;

    const protocol = usbDirect ? 'ws:' : 'wss:';
    const socket = new WebSocket(`${protocol}//${location.host}/mic-socket/${token}`);
    session.socket = socket;
    socket.addEventListener('close', () => disconnect(session, usbDirect
      ? 'Đã mất kết nối. Kiểm tra cáp USB và bấm Kết nối trên máy tính.'
      : 'Đã mất kết nối. Hãy kiểm tra máy tính và mã QR.'));
    socket.addEventListener('open', () => {
      const source = context.createMediaStreamSource(stream);
      const capture = new AudioWorkletNode(context, 'mic-capture');
      const silent = context.createGain();
      silent.gain.value = 0;
      source.connect(capture).connect(silent).connect(context.destination);
      capture.port.onmessage = ({ data }) => {
        if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096) socket.send(data);
      };
      markConnected(stream, session);
    });
  } catch (error) {
    disconnect(session, error.name === 'NotAllowedError'
      ? 'Hãy cấp quyền micro cho trang này rồi thử lại.'
      : online && error.name === 'Error' ? error.message : 'Không mở được micro. Hãy kiểm tra trình duyệt và thiết bị.');
  }
}

start.addEventListener('click', () => {
  if (!active) connect();
  else active.context?.resume().catch(() => {});
});

stop.addEventListener('click', () => disconnect(active, 'Micro đã tắt. Bạn có thể bật lại.'));
window.addEventListener('pagehide', () => {
  if (active) disconnect(active, 'Micro đã tắt. Bạn có thể bật lại.');
});

if (!/^[a-zA-Z0-9_-]{24}$/.test(token)) {
  start.disabled = true;
  status.textContent = 'Hãy mở trang này bằng mã QR từ Kara Online trên máy tính.';
} else if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia
  || (online ? !window.RTCPeerConnection : !window.AudioWorkletNode)) {
  start.disabled = true;
  status.textContent = 'Hãy mở trang micro trong trình duyệt có hỗ trợ thu âm, như Chrome.';
} else if (usbDirect) {
  connect({ automatic: true });
}

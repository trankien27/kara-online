import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { isIPv4 } from 'node:net';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { closeUsbPhone, forwardUsbPhone, listUsbPhones, openUsbPhone, usbDiscoveryError, usbPhonePort } from './usb-microphone.mjs';

const securePort = Number(process.env.MIC_PORT || 3443);
const waitingTime = 5 * 60 * 1000;
const packetBytes = 1024;
const modes = ['wifi', 'usb'];
const rooms = new Map();
const usbConnections = new Map();
const websocket = new WebSocketServer({
  noServer: true,
  maxPayload: packetBytes,
  perMessageDeflate: false,
});
const phoneFiles = new Map([
  ['/mic', ['mic-phone.html', 'text/html; charset=utf-8']],
  ['/mic-phone.js', ['mic-phone.js', 'text/javascript; charset=utf-8']],
  ['/mic-audio.js', ['mic-audio.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);

function readOrigin(mode) {
  const value = process.env[`MIC_${mode.toUpperCase()}_ORIGIN`]?.trim();
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !isIPv4(url.hostname) || url.username || url.password
    || url.pathname !== '/' || url.search || url.hash || Number(url.port || 443) !== securePort) {
    throw new Error('Địa chỉ micro cần là một HTTPS origin với IPv4 và cổng MIC_PORT.');
  }
  return url;
}

function localAddress(socket) {
  return socket?.localAddress?.replace(/^::ffff:/, '');
}

export function desktopRequestAllowed(request, webOrigin) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
    && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(request.headers.host ?? '')
    && request.headers.origin === (webOrigin ?? `http://${request.headers.host}`);
}

function transmit(socket, message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function removeRoom(room) {
  if (!rooms.delete(room.id)) return;
  room.desktop?.close(1000);
  room.phone?.close(1000);
  if (room.usbTask) {
    room.usbTask.finally(async () => {
      if (room.usbForwarded) await closeUsbPhone(room.device).catch(() => {});
      usbConnections.delete(room.device);
    });
  }
}

async function launchUsb(room) {
  try {
    await forwardUsbPhone(room.device, room.localPort);
    room.usbForwarded = true;
    if (!rooms.has(room.id)) return;
    await openUsbPhone(room.device, room.link);
    transmit(room.desktop, { type: 'usb-ready' });
  } catch {
    transmit(room.desktop, { type: 'usb-error' });
    removeRoom(room);
  }
}

const maintenance = setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.phone && room.expires <= Date.now()) removeRoom(room);
    for (const socket of [room.desktop, room.phone]) {
      if (!socket || socket.readyState !== WebSocket.OPEN) continue;
      if (!socket.alive) socket.terminate();
      else {
        socket.alive = false;
        socket.ping();
      }
    }
  }
}, 15_000);
maintenance.unref();

function acceptSocket(socket, room, role) {
  room[role] = socket;
  socket.alive = true;
  socket.on('pong', () => { socket.alive = true; });
  socket.on('error', () => socket.terminate());
  if (role === 'phone') transmit(room.desktop, { type: 'phone-connected' });
  if (role === 'desktop' && room.device) {
    room.expires = Date.now() + waitingTime;
    usbConnections.set(room.device, room);
    room.usbTask = launchUsb(room);
  }
  socket.on('message', (packet, binary) => {
    if (role !== 'phone' || !binary || packet.length !== packetBytes) {
      socket.close(1008);
      return;
    }
    if (room.desktop?.readyState === WebSocket.OPEN && room.desktop.bufferedAmount < room.maxBuffered) {
      room.desktop.send(packet, { binary: true });
    }
  });
  socket.on('close', () => {
    if (room[role] !== socket) return;
    if (role === 'desktop') {
      removeRoom(room);
    } else {
      room.phone = null;
      room.expires = Date.now() + waitingTime;
      transmit(room.desktop, { type: 'phone-disconnected' });
    }
  });
}

function upgrade(role, request, socket, head, desktopServer, phoneProtocol) {
  const match = /^\/mic-socket\/([a-zA-Z0-9_-]{24})$/.exec(request.url);
  const room = match && rooms.get(match[1]);
  const source = role === 'desktop'
    ? desktopRequestAllowed(request, room?.webOrigin)
    : room?.origin.protocol === phoneProtocol && localAddress(request.socket) === room.origin.hostname
      && request.headers.origin === room.origin.origin;
  if (!room || room.desktopServer !== desktopServer || !source || room[role]
    || (role === 'phone' && room.desktop?.readyState !== WebSocket.OPEN)
    || (role === 'desktop' && usbConnections.has(room.device))
    || (!room.phone && room.expires <= Date.now())) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  websocket.handleUpgrade(request, socket, head, (connection) => acceptSocket(connection, room, role));
}

function servePhone(acceptRequest) {
  return async (request, response) => {
    const filename = phoneFiles.get(request.url);
    if (request.method !== 'GET' || !filename || !acceptRequest(request)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const [file, type] = filename;
      const body = await readFile(new URL(`./public/${file}`, import.meta.url));
      response.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Permissions-Policy': 'microphone=(self)',
      }).end(body);
    } catch {
      response.writeHead(500).end();
    }
  };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
}

export async function startMicrophone(desktopServer, { webOrigin } = {}) {
  const origins = new Map();
  const usbOrigin = new URL(`http://127.0.0.1:${usbPhonePort}`);
  const usbServer = createServer(servePhone((request) => request.headers.host === usbOrigin.host));
  usbServer.on('upgrade', (request, socket, head) => upgrade('phone', request, socket, head, desktopServer, 'http:'));
  await listen(usbServer, 0, '127.0.0.1');
  usbServer.unref();
  desktopServer.once('close', () => usbServer.close());
  desktopServer.on('upgrade', (request, socket, head) => upgrade('desktop', request, socket, head, desktopServer));
  try {
    const settings = webOrigin ? [] : modes.map((mode) => [mode, readOrigin(mode)]).filter(([, origin]) => origin);
    if (settings.length) {
      const interfaces = settings.map(([, origin]) => origin.hostname);
      if (new Set(interfaces).size !== interfaces.length) {
        throw new Error('Wi-Fi và USB cần hai địa chỉ IP khác nhau.');
      }
      const [key, cert] = await Promise.all([
        readFile(process.env.MIC_TLS_KEY || ''),
        readFile(process.env.MIC_TLS_CERT || ''),
      ]);
      const phoneServer = createSecureServer({ key, cert }, servePhone((request) => interfaces.includes(localAddress(request.socket))));
      phoneServer.on('upgrade', (request, socket, head) => upgrade('phone', request, socket, head, desktopServer, 'https:'));
      await listen(phoneServer, securePort, '0.0.0.0');
      desktopServer.once('close', () => phoneServer.close());
      for (const [mode, origin] of settings) origins.set(mode, origin);
      console.log(`Micro điện thoại đang dùng HTTPS trên cổng ${securePort}.`);
    }
  } catch (error) {
    console.warn(`Micro điện thoại chưa bật được. Kiểm tra cổng, địa chỉ và chứng chỉ HTTPS (${error.code || error.name}).`);
  }

  let discovery;
  function discover() {
    discovery ??= listUsbPhones().finally(() => { discovery = undefined; });
    return discovery;
  }

  return {
    getModes: () => ['usb-direct', ...origins.keys()],
    async getUsbDevices(request) {
      if (!desktopRequestAllowed(request, webOrigin)) return [403, { error: 'Hãy mở Kara Online trên máy tính.' }];
      try {
        return [200, { devices: await discover() }];
      } catch (error) {
        return [503, { error: usbDiscoveryError(error) }];
      }
    },
    async createRoom(request, url) {
      if (!desktopRequestAllowed(request, webOrigin)) {
        return [403, { error: 'Hãy mở Kara Online trên máy tính để tạo mã ghép nối.' }];
      }
      const mode = url.searchParams.get('mode');
      const id = randomBytes(18).toString('base64url');
      if (mode === 'usb-direct') {
        const device = url.searchParams.get('device');
        let devices;
        try {
          devices = await discover();
        } catch (error) {
          return [503, { error: usbDiscoveryError(error) }];
        }
        if (!devices.some(({ id, state }) => id === device && state === 'device')) {
          return [409, { error: 'Điện thoại đã rút cáp hoặc chưa cho phép gỡ lỗi USB.' }];
        }
        if (usbConnections.has(device)) return [409, { error: 'Điện thoại này đang kết nối micro.' }];
        if (rooms.size >= 16) return [429, { error: 'Đã có quá nhiều phiên micro. Hãy thử lại sau.' }];
        const link = new URL(`/mic#${id}`, usbOrigin).href;
        rooms.set(id, {
          id, device, link, origin: usbOrigin, desktopServer, webOrigin, localPort: usbServer.address().port,
          expires: Date.now() + 10_000, maxBuffered: 4096,
        });
        return [201, { id }];
      }
      const origin = origins.get(mode);
      if (!origin) return [503, { error: 'Chế độ này cần địa chỉ mạng và chứng chỉ HTTPS của máy tính.' }];
      if (rooms.size >= 16) return [429, { error: 'Đã có quá nhiều phiên micro. Hãy thử lại sau.' }];
      const link = new URL(`/mic#${id}`, origin).href;
      const qr = await QRCode.toDataURL(link, { margin: 2, width: 220 });
      rooms.set(id, { id, origin, desktopServer, expires: Date.now() + waitingTime, maxBuffered: mode === 'usb' ? 4096 : 16384 });
      return [201, { id, link, qr }];
    },
  };
}

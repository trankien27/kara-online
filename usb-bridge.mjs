import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { desktopRequestAllowed, startMicrophone } from './microphone.mjs';
import { usbBridgeHost, usbBridgeOrigin, usbBridgePort } from './usb-bridge-address.mjs';

export async function createUsbBridge(site) {
  const web = URL.canParse(site) ? new URL(site) : null;
  if (!web || web.protocol !== 'https:' || web.pathname !== '/' || web.search || web.hash || web.username || web.password) {
    throw new Error('Nhập địa chỉ HTTPS của website, ví dụ npm run bridge -- https://ten-site.netlify.app.');
  }
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (!desktopRequestAllowed(request, web.origin)) return response.writeHead(403).end();

    response.setHeader('Access-Control-Allow-Origin', web.origin);
    if (!URL.canParse(request.url, usbBridgeOrigin)) return response.writeHead(400).end();
    const url = new URL(request.url, usbBridgeOrigin);
    const { pathname, searchParams } = url;
    if (pathname !== '/api/mic/usb-devices'
      && (pathname !== '/api/mic/session' || searchParams.get('mode') !== 'usb-direct')) {
      return response.writeHead(404).end();
    }
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'POST');
      return response.writeHead(204).end();
    }
    if (request.method !== 'POST') return response.writeHead(405, { Allow: 'POST, OPTIONS' }).end();

    const [status, body] = pathname === '/api/mic/usb-devices'
      ? await microphone.getUsbDevices(request)
      : await microphone.createRoom(request, url);
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  });
  const microphone = await startMicrophone(server, { webOrigin: web.origin });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const site = process.argv[2] || process.env.MIC_WEB_ORIGIN?.trim();
  try {
    const server = await createUsbBridge(site);
    server.once('error', (error) => {
      console.error(error.code === 'EADDRINUSE' ? `Cổng ${usbBridgePort} đang được dùng. Kiểm tra cầu nối đã chạy chưa.` : error.message);
      process.exitCode = 1;
    });
    server.listen(usbBridgePort, usbBridgeHost, () => {
      console.log(`Cầu nối USB đang chạy tại ${usbBridgeOrigin} cho ${new URL(site).origin}. Giữ cửa sổ này mở khi hát.`);
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

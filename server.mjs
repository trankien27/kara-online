import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { hasYouTubeKey, videoSearch } from './youtube.mjs';
import { startMicrophone } from './microphone.mjs';

const port = Number(process.env.PORT || 3000);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/device-mode.js', ['device-mode.js', 'text/javascript; charset=utf-8']],
  ['/tv-remote.js', ['tv-remote.js', 'text/javascript; charset=utf-8']],
  ['/catalog.js', ['catalog.js', 'text/javascript; charset=utf-8']],
  ['/queue.js', ['queue.js', 'text/javascript; charset=utf-8']],
  ['/mic-desktop.js', ['mic-desktop.js', 'text/javascript; charset=utf-8']],
  ['/mic-online.js', ['mic-online.js', 'text/javascript; charset=utf-8']],
  ['/mic-audio.js', ['mic-audio.js', 'text/javascript; charset=utf-8']],
]);

function json(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const url = new URL(request.url, 'http://localhost');
    const { pathname, searchParams } = url;
    if (pathname === '/api/mic/usb-devices' && request.method === 'POST') {
      const [status, result] = await microphone.getUsbDevices(request);
      return json(response, status, result);
    }
    if (pathname === '/api/mic/session' && request.method === 'POST') {
      const [status, result] = await microphone.createRoom(request, url);
      return json(response, status, result);
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', pathname === '/api/mic/session' || pathname === '/api/mic/usb-devices' ? 'POST' : 'GET');
      return json(response, 405, { error: 'Phương thức không được hỗ trợ.' });
    }
    if (pathname === '/api/config') {
      return json(response, 200, { youtubeSearch: hasYouTubeKey, microphoneModes: microphone.getModes() });
    }
    if (pathname === '/api/videos') {
      const { status, data } = await videoSearch(searchParams);
      return json(response, status, data);
    }

    const asset = assets.get(pathname);
    if (!asset) return json(response, 404, { error: 'Không tìm thấy trang.' });
    const [filename, type] = asset;
    const body = await readFile(new URL(`./public/${filename}`, import.meta.url));
    response.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
    });
    response.end(body);
  } catch (error) {
    json(response, error.status ?? 502, {
      error: error.status ? error.message : 'Không tải được dữ liệu. Hãy thử lại.',
    });
  }
});

const microphone = await startMicrophone(server);
server.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`Kara Online đang chạy tại http://localhost:${server.address().port}`);
});

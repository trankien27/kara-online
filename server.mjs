import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { videoIdPattern } from './public/catalog.js';
import { startMicrophone } from './microphone.mjs';

const port = Number(process.env.PORT || 3000);
const apiKey = process.env.YOUTUBE_API_KEY?.trim();
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/catalog.js', ['catalog.js', 'text/javascript; charset=utf-8']],
  ['/queue.js', ['queue.js', 'text/javascript; charset=utf-8']],
  ['/mic-desktop.js', ['mic-desktop.js', 'text/javascript; charset=utf-8']],
  ['/mic-audio.js', ['mic-audio.js', 'text/javascript; charset=utf-8']],
  ['/assets/karaoke-stage.png', ['assets/karaoke-stage.png', 'image/png']],
]);
const cache = new Map();
const pending = new Map();
const cacheTime = 15 * 60 * 1000;

function json(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

function youtubeError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function fetchVideos(query, pageToken) {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    relevanceLanguage: 'vi',
    maxResults: '16',
    q: query,
    fields: 'nextPageToken,items(id/videoId,snippet(title,channelTitle,thumbnails))',
  });
  if (pageToken) params.set('pageToken', pageToken);

  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
    headers: { 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json();
  if (!response.ok) {
    const reason = data.error?.errors?.[0]?.reason;
    if (response.status === 429 || ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(reason)) {
      throw youtubeError(429, 'Đã chạm giới hạn lượt tìm kiếm YouTube. Hãy thử lại sau.');
    }
    if ([401, 403].includes(response.status) || reason === 'keyInvalid') {
      throw youtubeError(503, 'YouTube từ chối yêu cầu. Hãy kiểm tra cấu hình khóa API.');
    }
    throw youtubeError(502, 'YouTube chưa trả được kết quả. Hãy thử lại.');
  }

  const items = (data.items ?? [])
    .filter(({ id }) => videoIdPattern.test(id?.videoId ?? ''))
    .map(({ id, snippet }) => ({
      id: id.videoId,
      title: snippet.title,
      channel: snippet.channelTitle,
      thumbnail: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url,
    }));
  return { items, nextPageToken: data.nextPageToken ?? '' };
}

async function searchVideos(query, pageToken) {
  const key = JSON.stringify([query, pageToken]);
  const previous = cache.get(key);
  if (previous?.expires > Date.now()) return previous.data;
  if (pending.has(key)) return pending.get(key);

  const search = fetchVideos(query, pageToken).then((data) => {
    cache.delete(key);
    if (cache.size >= 150) cache.delete(cache.keys().next().value);
    cache.set(key, { data, expires: Date.now() + cacheTime });
    return data;
  }).finally(() => pending.delete(key));
  pending.set(key, search);
  return search;
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const url = new URL(request.url, 'http://localhost');
    const { pathname, searchParams } = url;
    if (pathname === '/api/mic/session' && request.method === 'POST') {
      const [status, result] = await microphone.createRoom(request, url);
      return json(response, status, result);
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', pathname === '/api/mic/session' ? 'POST' : 'GET');
      return json(response, 405, { error: 'Phương thức không được hỗ trợ.' });
    }
    if (pathname === '/api/config') {
      return json(response, 200, { youtubeSearch: Boolean(apiKey), microphoneModes: microphone.getModes() });
    }
    if (pathname === '/api/videos') {
      const query = searchParams.get('q')?.trim() || 'karaoke nhạc Việt';
      const pageToken = searchParams.get('pageToken') ?? '';
      if (query.length > 160 || pageToken.length > 512) {
        return json(response, 400, { error: 'Thông tin tìm kiếm quá dài.' });
      }
      if (!apiKey) return json(response, 503, { error: 'Chưa cấu hình khóa YouTube Data API.' });
      return json(response, 200, await searchVideos(query, pageToken));
    }

    const asset = assets.get(pathname);
    if (!asset) return json(response, 404, { error: 'Không tìm thấy trang.' });
    const [filename, type] = asset;
    const body = await readFile(new URL(`./public/${filename}`, import.meta.url));
    response.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache',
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

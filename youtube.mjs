import { videoIdPattern } from './public/catalog.js';

const apiKey = process.env.YOUTUBE_API_KEY?.trim();
export const hasYouTubeKey = Boolean(apiKey);
const cache = new Map();
const pending = new Map();
const cacheTime = 15 * 60 * 1000;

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

export async function videoSearch(searchParams) {
  const query = searchParams.get('q')?.trim() || 'karaoke nhạc Việt';
  const pageToken = searchParams.get('pageToken') ?? '';
  if (query.length > 160 || pageToken.length > 512) {
    return { status: 400, data: { error: 'Thông tin tìm kiếm quá dài.' } };
  }
  if (!hasYouTubeKey) {
    return { status: 503, data: { error: 'Chưa cấu hình khóa YouTube Data API.' } };
  }
  try {
    return { status: 200, data: await searchVideos(query, pageToken) };
  } catch (error) {
    return {
      status: error.status ?? 502,
      data: { error: error.status ? error.message : 'Không tải được dữ liệu. Hãy thử lại.' },
    };
  }
}

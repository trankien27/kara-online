import { hasYouTubeKey, videoSearch } from '../../youtube.mjs';

export const config = {
  path: ['/api/config', '/api/videos'],
};

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export default async (request) => {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Phương thức không được hỗ trợ.' }, {
      status: 405,
      headers: { ...headers, Allow: 'GET' },
    });
  }
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/api/config') {
    return Response.json({ youtubeSearch: hasYouTubeKey, microphoneModes: ['online'] }, { headers });
  }
  const { status, data } = await videoSearch(searchParams);
  return Response.json(data, { status, headers });
};

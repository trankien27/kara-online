import { hasYouTubeKey, videoSearch } from '../../youtube.mjs';
import { usbBridgeOrigin } from '../../usb-bridge-address.mjs';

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
    return Response.json({
      youtubeSearch: hasYouTubeKey,
      microphoneModes: ['online', 'usb-direct'],
      microphoneBridge: usbBridgeOrigin,
    }, { headers });
  }
  const { status, data } = await videoSearch(searchParams);
  const searchHeaders = status === 200 && pathname === '/api/videos' ? {
    ...headers,
    'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=300',
    'Netlify-Vary': 'query=q|pageToken',
  } : headers;
  return Response.json(data, { status, headers: searchHeaders });
};

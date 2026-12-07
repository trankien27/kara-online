import { catalog, thumbnailFor, videoIdPattern } from './catalog.js';

const searchForm = document.querySelector('#search-form');
const searchInput = document.querySelector('#search-input');
const libraryTitle = document.querySelector('#library-title');
const description = document.querySelector('#library-description');
const status = document.querySelector('#status');
const grid = document.querySelector('#videos');
const template = document.querySelector('#video-card');
const loadMore = document.querySelector('#load-more');
const player = document.querySelector('#player');
const playerFrame = document.querySelector('#player-frame');
const categoryButtons = [...document.querySelectorAll('[data-category]')];
const searchNav = document.querySelector('.nav-item[data-focus-search]');

const categoryQueries = {
  '': 'karaoke nhạc Việt',
  'Nhạc trẻ': 'karaoke nhạc trẻ Việt Nam',
  'Nhạc trữ tình': 'karaoke nhạc trữ tình Việt Nam',
  Acoustic: 'karaoke acoustic guitar nhạc Việt',
  'Tone nam': 'karaoke nhạc Việt tone nam',
  'Tone nữ': 'karaoke nhạc Việt tone nữ',
};
const sampleDescription = 'Danh sách mẫu • Thêm khóa API để tìm thêm video trên YouTube.';
const config = fetch('/api/config')
  .then((response) => {
    if (!response.ok) throw new Error('Không đọc được cấu hình.');
    return response.json();
  })
  .catch(() => ({ youtubeSearch: false }));

let activeRequest;
let firstVideo = catalog[0];
let nextPageToken = '';

function setStatus(message = '') {
  status.hidden = !message;
  status.textContent = message;
}

function normalize(value) {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}

const htmlEntities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
function decodeTitle(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (entity, code) => {
    if (!code.startsWith('#')) return htmlEntities[code.toLowerCase()] ?? entity;
    const value = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : entity;
  });
}

function renderCards(items, append) {
  if (!append) grid.replaceChildren();
  const displayed = new Set([...grid.children].map((button) => button.dataset.videoId));
  const fragment = document.createDocumentFragment();
  for (const video of items) {
    if (displayed.has(video.id)) continue;
    displayed.add(video.id);
    const button = template.content.firstElementChild.cloneNode(true);
    button.dataset.videoId = video.id;
    const title = decodeTitle(video.title);
    const channel = decodeTitle(video.channel);
    button.querySelector('.video-title').textContent = title;
    button.querySelector('.video-channel').textContent = channel;
    button.title = title;
    const thumbnail = button.querySelector('img');
    thumbnail.addEventListener('error', () => { thumbnail.hidden = true; }, { once: true });
    thumbnail.src = video.thumbnail || thumbnailFor(video.id);
    button.addEventListener('click', () => openPlayer(video));
    fragment.append(button);
  }

  const firstNewCard = fragment.firstElementChild;
  grid.append(fragment);
  return firstNewCard;
}

async function showVideos({ category = '', search = '', append = false, move = false } = {}) {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  const token = append ? nextPageToken : '';
  loadMore.hidden = true;
  grid.setAttribute('aria-busy', 'true');

  if (!append) {
    for (const button of categoryButtons) {
      const selected = !search && button.dataset.category === category;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('is-active', selected);
    }
    searchNav.classList.toggle('is-active', Boolean(search));
    libraryTitle.textContent = search ? `Kết quả cho “${search}”` : category || 'Gợi ý cho bạn';
    grid.replaceChildren();
    nextPageToken = '';
  }
  if (move) {
    libraryTitle.focus({ preventScroll: true });
    libraryTitle.scrollIntoView({ block: 'nearest' });
  }

  setStatus('Đang tải video…');
  const { youtubeSearch } = await config;
  if (controller.signal.aborted) return;
  description.textContent = youtubeSearch ? 'Video karaoke từ YouTube' : sampleDescription;

  try {
    let items;
    nextPageToken = '';
    if (youtubeSearch) {
      const query = search
        ? (/karaoke/i.test(search) ? search : `karaoke ${search}`).slice(0, 160)
        : categoryQueries[category];
      const params = new URLSearchParams({ q: query, pageToken: token });
      const response = await fetch(`/api/videos?${params}`, { signal: controller.signal });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setStatus(data.error || 'Không tải được video. Hãy thử lại.');
        if (!category && !search && !append) {
          description.textContent = 'Danh sách mẫu';
          renderCards(catalog, false);
        }
        if (append) enableNextPage(token, category, search);
        return;
      }
      items = data.items;
      nextPageToken = data.nextPageToken;
    } else {
      const words = normalize(search).split(/\s+/).filter((word) => word && word !== 'karaoke');
      items = catalog.filter((video) => {
        const text = normalize([video.title, video.channel, ...video.tags].join(' '));
        return (!category || video.tags.includes(category)) && words.every((word) => text.includes(word));
      });
    }

    const firstNewCard = renderCards(items, append);
    if (!category && !search && !append && items.length) firstVideo = items[0];
    setStatus(items.length ? '' : 'Không tìm thấy video phù hợp. Hãy thử từ khóa khác.');
    enableNextPage(nextPageToken, category, search);
    if (append) (firstNewCard ?? (nextPageToken ? loadMore : libraryTitle)).focus();
  } catch {
    if (controller.signal.aborted) return;
    setStatus('Không tải được video. Hãy thử lại.');
    if (!category && !search && !append) {
      description.textContent = 'Danh sách mẫu';
      renderCards(catalog, false);
    }
    if (append) enableNextPage(token, category, search);
  } finally {
    if (!controller.signal.aborted) grid.removeAttribute('aria-busy');
  }
}

function enableNextPage(token, category, search) {
  nextPageToken = token;
  loadMore.hidden = !token;
  loadMore.onclick = () => showVideos({ category, search, append: true });
}

function youtubeId(input) {
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const [, route, pathId] = url.pathname.split('/');
    const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
    if (host === 'youtu.be') return route;
    if (host === 'youtube.com' && route === 'watch') return url.searchParams.get('v');
    if (host === 'youtube.com' && ['embed', 'shorts', 'live'].includes(route)) return pathId;
  } catch {
    return '';
  }
  return '';
}

function openPlayer(video) {
  const title = decodeTitle(video.title);
  document.querySelector('#player-title').textContent = title;
  document.querySelector('#player-channel').textContent = decodeTitle(video.channel);
  document.querySelector('#player-link').href = `https://www.youtube.com/watch?v=${video.id}`;

  const iframe = document.createElement('iframe');
  iframe.src = `https://www.youtube.com/embed/${video.id}?autoplay=1&playsinline=1&rel=0`;
  iframe.title = `Trình phát YouTube – ${title}`;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  playerFrame.replaceChildren(iframe);
  player.showModal();
}

player.addEventListener('close', () => {
  if (!player.open) playerFrame.replaceChildren();
});
player.addEventListener('click', (event) => {
  if (event.target !== player) return;
  const box = player.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right
    || event.clientY < box.top || event.clientY > box.bottom) player.close();
});

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const search = searchInput.value.trim();
  if (!search) return;
  const id = youtubeId(search);
  if (videoIdPattern.test(id ?? '')) {
    openPlayer(catalog.find((video) => video.id === id) ?? { id, title: 'Video YouTube', channel: 'YouTube' });
  } else if (/^(?:https?:\/\/|(?:www\.|m\.|music\.)?(?:youtu\.be|youtube\.com)(?:\/|$))/i.test(search)) {
    searchInput.setCustomValidity('Hãy nhập liên kết đến một video YouTube.');
    searchInput.reportValidity();
  } else {
    showVideos({ search, move: true });
  }
});

searchInput.addEventListener('input', () => searchInput.setCustomValidity(''));
for (const button of document.querySelectorAll('[data-focus-search]')) {
  button.addEventListener('click', () => {
    searchInput.focus();
    searchInput.select();
  });
}
for (const button of categoryButtons) {
  button.addEventListener('click', () => {
    searchInput.value = '';
    searchInput.setCustomValidity('');
    showVideos({ category: button.dataset.category, move: true });
  });
}
document.querySelector('[data-play-first]').addEventListener('click', () => openPlayer(firstVideo));

showVideos();

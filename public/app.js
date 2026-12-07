import { catalog, thumbnailFor, videoIdPattern } from './catalog.js';
import { setupQueue } from './queue.js';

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
const playerTitle = document.querySelector('#player-title');
const playerStatus = document.querySelector('#player-status');
const playerNext = document.querySelector('#player-next');
const tvPlayback = document.querySelector('#tv-playback');
const watchForm = document.querySelector('#watch-form');
const watchInput = document.querySelector('#watch-input');
const watchResults = document.querySelector('#watch-results');
const watchStatus = document.querySelector('#watch-status');
const watchMore = document.querySelector('#watch-more');
const watchViews = document.querySelectorAll('.watch-view');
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
let nextPageToken = '';
let youtubeApi;
let playback;
let libraryVideos = catalog;
let watchRequest;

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

function renderCards(items, append, target = grid) {
  if (!append) target.replaceChildren();
  const displayed = new Set([...target.children].map((card) => card.dataset.videoId));
  const added = [];
  const fragment = document.createDocumentFragment();
  for (const video of items) {
    if (displayed.has(video.id)) continue;
    displayed.add(video.id);
    added.push(video);
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.videoId = video.id;
    const title = decodeTitle(video.title);
    const channel = decodeTitle(video.channel);
    card.querySelector('.video-title').textContent = title;
    card.querySelector('.video-channel').textContent = channel;
    const play = card.querySelector('.video-play');
    play.title = title;
    play.setAttribute('aria-label', `Hát ngay: ${title}`);
    const thumbnail = card.querySelector('img');
    thumbnail.addEventListener('error', () => { thumbnail.hidden = true; }, { once: true });
    thumbnail.src = video.thumbnail || thumbnailFor(video.id);
    play.addEventListener('click', () => {
      openPlayer(video);
      if (target === watchResults && matchMedia('(max-width: 740px)').matches) {
        playerFrame.scrollIntoView({ block: 'nearest' });
      }
    });
    const add = card.querySelector('.card-add');
    add.setAttribute('aria-label', `Thêm vào hàng chờ: ${title}`);
    add.addEventListener('click', () => queue.add(video));
    fragment.append(card);
  }

  const firstNewCard = fragment.querySelector('.video-play');
  target.append(fragment);
  if (target === grid) libraryVideos = append ? [...libraryVideos, ...added] : added;
  return firstNewCard;
}

async function findVideos({ category = '', search = '', token = '', signal, youtubeSearch }) {
  if (!youtubeSearch) {
    const words = normalize(search).split(/\s+/).filter((word) => word && word !== 'karaoke');
    const items = catalog.filter((video) => {
      const text = normalize([video.title, video.channel, ...video.tags].join(' '));
      return (!category || video.tags.includes(category)) && words.every((word) => text.includes(word));
    });
    return { items, nextPageToken: '' };
  }

  const query = search
    ? (/karaoke/i.test(search) ? search : `karaoke ${search}`).slice(0, 160)
    : categoryQueries[category];
  const params = new URLSearchParams({ q: query, pageToken: token });
  const response = await fetch(`/api/videos?${params}`, { signal });
  const data = await response.json();
  if (!response.ok) return { error: data.error || 'Không tải được video. Hãy thử lại.' };
  return data;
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
    const result = await findVideos({ category, search, token, signal: controller.signal, youtubeSearch });
    if (controller.signal.aborted) return;
    nextPageToken = '';
    if (result.error) {
      setStatus(result.error);
      if (!category && !search && !append) {
        description.textContent = 'Danh sách mẫu';
        renderCards(catalog, false);
      }
      if (append) enableNextPage(token, category, search);
      return;
    }
    const { items, nextPageToken: more } = result;
    const firstNewCard = renderCards(items, append);
    setStatus(items.length ? '' : 'Không tìm thấy video phù hợp. Hãy thử từ khóa khác.');
    enableNextPage(more, category, search);
    if (append) (firstNewCard ?? (more ? loadMore : libraryTitle)).focus();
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

function setWatchStatus(message = '') {
  watchStatus.textContent = message;
  watchStatus.hidden = !message;
}

function selectWatchView(selected) {
  for (const view of watchViews) {
    view.setAttribute('aria-pressed', String(view === selected));
    document.getElementById(view.getAttribute('aria-controls')).hidden = view !== selected;
  }
}

async function searchWatch(search, token = '') {
  watchRequest?.abort();
  const controller = new AbortController();
  watchRequest = controller;
  watchMore.hidden = true;
  if (!token) watchResults.replaceChildren();
  setWatchStatus('Đang tìm video…');
  try {
    const { youtubeSearch } = await config;
    const result = await findVideos({ search, token, signal: controller.signal, youtubeSearch });
    if (controller.signal.aborted) return;
    if (result.error) {
      setWatchStatus(result.error);
      watchMore.hidden = !token;
      return;
    }
    const first = renderCards(result.items, Boolean(token), watchResults);
    setWatchStatus(result.items.length ? '' : 'Không tìm thấy bài phù hợp.');
    watchMore.hidden = !result.nextPageToken;
    watchMore.onclick = () => searchWatch(search, result.nextPageToken);
    if (token) (first ?? (watchMore.hidden ? watchInput : watchMore)).focus();
  } catch {
    if (controller.signal.aborted) return;
    setWatchStatus('Không tải được video. Hãy thử lại.');
    watchMore.hidden = !token;
  }
}

for (const view of watchViews) view.addEventListener('click', () => selectWatchView(view));
watchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const search = watchInput.value.trim();
  if (search) searchWatch(search);
});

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

function setPlayerStatus(message = '') {
  playerStatus.textContent = message;
  playerStatus.hidden = !message;
}

function setTvPlayback(playing, available = true) {
  tvPlayback.disabled = !available;
  tvPlayback.textContent = playing ? 'Tạm dừng' : 'Phát';
}

tvPlayback.addEventListener('click', () => {
  const controller = playback?.controller;
  if (!controller || tvPlayback.disabled) return;
  if (controller.getPlayerState() === window.YT.PlayerState.PLAYING) controller.pauseVideo();
  else controller.playVideo();
});

function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!youtubeApi) {
    youtubeApi = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error('Không tải được YouTube IFrame API.'));
      };
      const timeout = setTimeout(fail, 10_000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timeout);
        resolve(window.YT);
      };
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = fail;
      document.head.append(script);
    }).catch((error) => {
      youtubeApi = undefined;
      throw error;
    });
  }
  return youtubeApi;
}

function attachPlayer(session) {
  loadYouTubeAPI().then((api) => {
    if (playback !== session || !player.open) return;
    session.controller = new api.Player(session.iframe, {
      events: {
        onReady({ target }) {
          if (playback === session && player.open) {
            const playing = target.getPlayerState() === api.PlayerState.PLAYING;
            session.started ||= playing;
            setTvPlayback(playing);
          }
        },
        onStateChange({ data }) {
          if (playback !== session || !player.open) return;
          if (data === api.PlayerState.PLAYING) {
            session.started = true;
            setTvPlayback(true);
            setPlayerStatus();
          }
          if (data === api.PlayerState.PAUSED) setTvPlayback(false);
          if (data === api.PlayerState.ENDED && session.started) {
            setTvPlayback(false);
            session.started = false;
            queue.playNext();
          }
        },
        onAutoplayBlocked() {
          if (playback === session && player.open) {
            setPlayerStatus(document.documentElement.dataset.deviceMode === 'tv'
              ? 'Chọn Phát để bắt đầu.'
              : 'Bấm nút phát trong video để bắt đầu.');
          }
        },
        onError() {
          if (playback === session && player.open) setPlayerStatus('Video này chưa phát được. Bạn có thể chuyển bài hoặc mở trên YouTube.');
        },
      },
    });
  }).catch(() => {
    if (playback === session && player.open) setPlayerStatus('Tự chuyển bài chưa khả dụng. Bạn vẫn có thể bấm Bài tiếp theo.');
  });
}

function clearPlayback() {
  playback?.controller?.destroy();
  playback = undefined;
  setTvPlayback(false, false);
  playerFrame.replaceChildren();
}

function openPlayer(video) {
  const restoreFocus = document.activeElement === playerNext;
  queue.remove(video.id);
  setPlayerStatus();
  const title = decodeTitle(video.title);
  playerTitle.textContent = title;
  document.querySelector('#player-channel').textContent = decodeTitle(video.channel);
  document.querySelector('#player-link').href = `https://www.youtube.com/watch?v=${video.id}`;

  clearPlayback();
  const iframe = document.createElement('iframe');
  const params = new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0', enablejsapi: '1', origin: location.origin });
  iframe.src = `https://www.youtube.com/embed/${video.id}?${params}`;
  iframe.title = `Trình phát YouTube – ${title}`;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  if (document.documentElement.dataset.deviceMode === 'tv') iframe.tabIndex = -1;
  playerFrame.replaceChildren(iframe);
  if (!player.open) {
    queue.mount(player);
    watchForm.reset();
    selectWatchView(watchViews[0]);
    setWatchStatus();
    watchMore.hidden = true;
    renderCards(libraryVideos.length ? libraryVideos : catalog, false, watchResults);
    player.showModal();
  }
  if (restoreFocus && playerNext.hidden) player.querySelector('.close-button').focus();
  playback = { iframe };
  attachPlayer(playback);
}

player.addEventListener('close', () => {
  if (player.open) return;
  watchRequest?.abort();
  queue.mount(null);
  clearPlayback();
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
const queue = setupQueue({ play: openPlayer, titleFor: (video) => decodeTitle(video.title) });
showVideos();

const key = 'kara-online.device-mode';
const panel = document.querySelector('#device-panel');
const title = document.querySelector('#device-title');
const tip = document.querySelector('#device-description');
const close = document.querySelector('#device-close');
const player = document.querySelector('#player');
const toggle = document.querySelector('.tv-watch-toggle');
const choices = [...panel.querySelectorAll('[data-device-choice]')];
let current;

function select(mode, persist = false) {
  if (!choices.some((choice) => choice.dataset.deviceChoice === mode)) return false;
  current = mode;
  document.documentElement.dataset.deviceMode = mode;
  close.hidden = false;
  title.textContent = 'Chế độ thiết bị';
  tip.textContent = 'Bạn có thể đổi chế độ bất cứ lúc nào.';
  for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.deviceChoice === mode));
  if (persist) {
    try { localStorage.setItem(key, mode); } catch { /* Apply for the current tab. */ }
  }
  return true;
}

function setTvSidebar(show) {
  player.classList.toggle('tv-sidebar-open', show);
  toggle.setAttribute('aria-expanded', String(show));
  toggle.textContent = show ? 'Ẩn tìm bài và hàng chờ' : 'Tìm bài và hàng chờ';
}

for (const choice of choices) choice.addEventListener('click', () => {
  if (select(choice.dataset.deviceChoice, true)) panel.close();
});

for (const trigger of document.querySelectorAll('[data-open-device-mode]')) {
  trigger.addEventListener('click', () => {
    if (!panel.open) panel.showModal();
  });
}

panel.addEventListener('cancel', (event) => {
  if (!current) event.preventDefault();
});
panel.addEventListener('close', () => {
  if (current !== 'tv' || document.querySelector('dialog[open]')) return;
  const target = document.querySelector('#videos .video-play') ?? document.querySelector('.nav-item[data-category=""]');
  target?.focus({ preventScroll: true });
});
toggle.addEventListener('click', () => setTvSidebar(!player.classList.contains('tv-sidebar-open')));
player.addEventListener('close', () => {
  if (!player.open) setTvSidebar(false);
});

let storedMode;
try { storedMode = localStorage.getItem(key); } catch { /* Show the selector. */ }
if (!select(storedMode)) panel.showModal();

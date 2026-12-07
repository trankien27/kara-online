import { videoIdPattern } from './catalog.js';

const storageKey = 'kara-online.queue.v1';
const actions = { up: 'Đưa lên', down: 'Đưa xuống', remove: 'Xóa' };

function readQueue(value) {
  try {
    const entries = JSON.parse(value);
    if (!Array.isArray(entries)) return [];
    const unique = new Map();
    for (const entry of entries) {
      if (typeof entry?.id === 'string' && videoIdPattern.test(entry.id)
        && typeof entry.title === 'string' && typeof entry.channel === 'string' && !unique.has(entry.id)) {
        unique.set(entry.id, { id: entry.id, title: entry.title, channel: entry.channel });
      }
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

export function setupQueue({ play, titleFor }) {
  const panel = document.querySelector('#queue-panel');
  const list = document.querySelector('#queue-list');
  const queueBody = list.parentElement;
  const inlineQueue = document.querySelector('#watch-queue');
  const inlineTab = document.querySelector('[data-queue-count]');
  const template = document.querySelector('#queue-entry');
  const announcement = document.querySelector('#queue-announcement');
  const summary = document.querySelector('#queue-summary');
  const empty = document.querySelector('#queue-empty');
  const next = document.querySelector('#player-next');
  const triggers = document.querySelectorAll('[data-open-queue]');
  const desktopAnnouncement = announcement.parentElement;
  let entries = [];
  let announcementTimer;
  try {
    entries = readQueue(localStorage.getItem(storageKey));
  } catch {
    // Keep the queue available in this tab if the browser blocks storage.
  }

  function render() {
    const count = entries.length;
    summary.textContent = count ? `${count} bài đang chờ` : '';
    empty.hidden = count > 0;
    next.hidden = count === 0;
    for (const trigger of triggers) {
      trigger.querySelector('.queue-count').textContent = count;
      trigger.setAttribute('aria-label', `Hàng chờ (${count} bài)`);
    }
    inlineTab.querySelector('.queue-count').textContent = count;
    inlineTab.setAttribute('aria-label', `Hàng chờ (${count} bài)`);

    const fragment = document.createDocumentFragment();
    for (const [index, entry] of entries.entries()) {
      const row = template.content.firstElementChild.cloneNode(true);
      const title = titleFor(entry);
      const track = row.querySelector('.queue-track');
      track.querySelector('span').textContent = title;
      track.title = title;
      track.setAttribute('aria-label', `Hát ngay: ${title}`);
      track.addEventListener('click', () => {
        if (panel.open) panel.close();
        play(entry);
        if (inlineQueue.contains(queueBody)) inlineTab.focus({ preventScroll: true });
      });
      for (const button of row.querySelectorAll('[data-action]')) {
        const action = button.dataset.action;
        button.setAttribute('aria-label', `${actions[action]}: ${title}`);
        button.disabled = (action === 'up' && index === 0) || (action === 'down' && index === count - 1);
        button.addEventListener('click', () => {
          if (action === 'remove') {
            entries.splice(index, 1);
            save();
            const newRow = list.children[Math.min(index, entries.length - 1)];
            const fallback = panel.open ? panel.querySelector('.close-button') : inlineTab;
            (newRow?.querySelector('[data-action="remove"]') ?? fallback).focus();
            return;
          }
          const destination = index + (action === 'up' ? -1 : 1);
          [entries[index], entries[destination]] = [entries[destination], entries[index]];
          save();
          const movedRow = list.children[destination];
          const sameAction = movedRow.querySelector(`[data-action="${action}"]`);
          (sameAction.disabled ? movedRow.querySelector('.queue-track') : sameAction).focus();
        });
      }
      fragment.append(row);
    }
    list.replaceChildren(fragment);
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(entries));
    } catch {
      // The in-memory queue remains usable.
    }
    render();
  }

  function playNext() {
    if (!entries.length) return false;
    play(entries[0]);
    return true;
  }

  function announce(message) {
    clearTimeout(announcementTimer);
    announcement.textContent = message;
    announcementTimer = setTimeout(() => { announcement.textContent = ''; }, 2500);
  }

  next.addEventListener('click', playNext);
  for (const trigger of triggers) trigger.addEventListener('click', () => panel.showModal());
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    entries = readQueue(event.newValue);
    render();
  });
  render();

  return {
    mount(player) {
      (player ? inlineQueue : panel).append(queueBody);
      (player ?? desktopAnnouncement).append(announcement);
    },
    add({ id, title, channel }) {
      const name = titleFor({ title });
      if (entries.some((entry) => entry.id === id)) {
        announce(`${name} đã có trong hàng chờ.`);
        return;
      }
      entries.push({ id, title, channel });
      save();
      announce(`Đã thêm ${name} vào hàng chờ.`);
    },
    remove(id) {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      entries.splice(index, 1);
      save();
    },
    playNext,
  };
}

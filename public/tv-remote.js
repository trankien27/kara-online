const directions = {
  ArrowLeft: ['x', -1],
  ArrowRight: ['x', 1],
  ArrowUp: ['y', -1],
  ArrowDown: ['y', 1],
};

const keyCodes = {
  13: 'Enter',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
  461: 'Back',
  10009: 'Back',
};

const controls = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex="0"]';

function visibleControl(element) {
  return !element.matches(':disabled')
    && element.getClientRects().length > 0
    && getComputedStyle(element).visibility === 'visible'
    && !element.closest('[inert], [hidden]');
}

function nearestControl(origin, candidates, [axis, sign]) {
  const horizontal = axis === 'x';
  const primary = horizontal ? 'left' : 'top';
  const primarySize = horizontal ? 'width' : 'height';
  const cross = horizontal ? 'top' : 'left';
  const crossSize = horizontal ? 'height' : 'width';
  const rect = origin.getBoundingClientRect();
  const center = rect[primary] + rect[primarySize] / 2;
  const crossCenter = rect[cross] + rect[crossSize] / 2;
  let best;
  let bestScore = Infinity;

  for (const element of candidates) {
    if (element === origin) continue;
    const target = element.getBoundingClientRect();
    const forward = sign * (target[primary] + target[primarySize] / 2 - center);
    if (forward <= 1) continue;

    const offset = Math.abs(target[cross] + target[crossSize] / 2 - crossCenter);
    const gap = Math.max(0, offset - (rect[crossSize] + target[crossSize]) / 2);
    const score = forward + offset * 2 + gap * 3;
    if (score < bestScore) {
      best = element;
      bestScore = score;
    }
  }
  return best;
}

function closeDialog(dialog) {
  if (dialog.requestClose) dialog.requestClose();
  else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
}

function handleKey(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const active = document.activeElement;
  const dialog = active?.closest('dialog[open]') ?? [...document.querySelectorAll('dialog[open]')].pop();
  const tv = document.documentElement.dataset.deviceMode === 'tv';
  if (!tv && dialog?.id !== 'device-panel') return;

  const key = keyCodes[event.keyCode] ?? event.key;
  if (['Back', 'BrowserBack', 'GoBack', 'Escape'].includes(key)) {
    if (dialog) {
      event.preventDefault();
      if (!event.repeat) closeDialog(dialog);
    }
    return;
  }

  if (key === 'Enter' || key === 'OK' || key === 'Select') {
    if (active?.matches('button, a[href]') && visibleControl(active)) {
      event.preventDefault();
      if (!event.repeat) active.click();
    }
    return;
  }

  const direction = directions[key];
  if (!direction) return;
  if (active?.matches('select, textarea, [contenteditable="true"]')) return;
  if (direction[0] === 'x' && active?.matches('input[type="search"], input[type="text"], input[type="range"]')) return;
  if (active?.matches('input[type="radio"]')) return;

  event.preventDefault();
  const scope = dialog ?? document;
  const candidates = [...scope.querySelectorAll(controls)].filter(visibleControl);
  const hasOrigin = active !== document.body && scope.contains(active) && active.getClientRects().length;
  const target = hasOrigin ? nearestControl(active, candidates, direction) : candidates[0];
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

document.addEventListener('keydown', handleKey);

export const $ = (selector, root = document) => root.querySelector(selector);
export const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const emit = (name, detail) => window.dispatchEvent(new CustomEvent('jio:' + name, { detail }));
export const listen = (name, fn) => window.addEventListener('jio:' + name, (event) => fn(event.detail));
export function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('jio.' + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function write(key, value) {
  try {
    localStorage.setItem('jio.' + key, JSON.stringify(value));
  } catch {}
}
export const esc = (text) =>
  String(text ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c]
  );
export const httpUrl = (value) => {
  if (!value) return '';
  try {
    const url = new URL(value, location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};
export const apiBase =
  $('meta[name="jio-api"]')?.content ||
  (['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '4000'
    ? location.protocol + '//' + location.hostname + ':3000'
    : location.origin);

const paths = {
  studio:
    'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M18 3a2.12 2.12 0 0 1 3 3L11 16l-4 1 1-4L18 3zm-2 2 3 3',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  close: 'M5 5l14 14M19 5L5 19',
  minimize: 'M4 12h16',
  send: 'M3 3l18 9-18 9 4-9zM7 12h14',
  play: 'M6 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  next: 'M5 5l11 7-11 7zM19 5v14',
  prev: 'M19 5L8 12l11 7zM5 5v14',
  music: 'M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  volume: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3l-3-3m3 3-3 3M3 18h2c2 0 3-2 5-4M14 9q2-3 5-3h2l-3-3m3 3-3 3',
  repeat: 'M4 11v-2a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M20 13v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1',
  refresh: 'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3M4 13a8 8 0 0 0 15 3',
  code: 'M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18',
  tag: 'M3 4h9l10 10-8 8L3 11zM8 8h.5',
  tv: 'M8 3l4 4 4-4M2 7h20v14H2zM8 12v2m8-2v2M10 17q2 2 4 0',
  heart: 'M12 21C-8 8 7-1 12 7 17-1 32 8 12 21z',
  arrow: 'M5 19 19 5M9 5h10v10M5 9l10 10',
  ball: 'M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0M2 12h20M12 2v20M6 4q8 8 0 16M18 4q-8 8 0 16',
  game: 'M7 6h10c6 0 8 19 1 12l-3-3H9l-3 3C-1 25 1 6 7 6zM6 11h4M8 9v4m7-1h.1M18 10h.1',
  steam:
    'M3 9a9 9 0 1 1 0 6M2 12l7 3 5-6M13 9a3 3 0 1 1 6 0 3 3 0 1 1-6 0M12 16a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};
export function icon(name) {
  return `<svg class="jio-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
export function action(name, label, glyph = name) {
  return `<button type="button" class="jio-action" data-action="${name}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`;
}

// Keep the element measurable through its exit. A second click reverses the
// same timeline, without leaving a stale timer that can hide a reopened panel.
const transitions = new WeakMap();
export function reveal(element, show, motion, immediate = false) {
  const running = transitions.get(element);
  element.inert = !show;
  if (immediate || reduced.matches || !element.animate) {
    running?.animation.cancel();
    transitions.delete(element);
    element.hidden = !show;
    return;
  }
  if (running) {
    if (running.show !== show) {
      running.show = show;
      running.animation.reverse();
    }
    return;
  }
  if (element.hidden === !show) return;
  element.hidden = false;
  const animation = element.animate(
    [
      { opacity: 0, transform: motion },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 230, easing: 'cubic-bezier(.2,.76,.32,1)', fill: 'both' }
  );
  const entry = { animation, show };
  transitions.set(element, entry);
  if (!show) animation.reverse();
  animation.onfinish = () => {
    if (transitions.get(element) !== entry) return;
    element.hidden = !entry.show;
    transitions.delete(element);
    animation.cancel();
  };
}

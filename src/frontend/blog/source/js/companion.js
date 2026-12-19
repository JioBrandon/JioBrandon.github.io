import { $, read, write, listen, emit, reveal, reduced } from './core.js';
import { loadVideoFish, tricks } from './fish-video.js';

const base = '/assets/jio/fish/';
const at = (value, min, max) => Math.max(min, Math.min(value, max));

export function initCompanion() {
  const root = document.createElement('aside');
  root.className = 'jio-overlay companion';
  root.setAttribute('aria-label', '博客看板娘');
  root.hidden = true;
  root.innerHTML = `<button class="mascot" type="button" aria-label="大肥鱼互动" aria-controls="fish-menu" aria-expanded="false" title="点击互动 · 拖动换位置 · 聚焦后按 + / − 缩放，Home 复位">
      <img alt="" draggable="false" class="fish-still"></button>
    <button class="return-companion" title="显示大肥鱼" aria-label="显示大肥鱼" hidden>✦</button>
    <section id="fish-menu" aria-label="大肥鱼互动选项" hidden>
      <div class="fish-controls">
        <button data-action="pet">摸摸头</button>
        <button data-action="tricks" aria-expanded="false" aria-controls="fish-tricks">动作</button>
        <button data-action="hide">隐藏</button>
      </div>
      <div id="fish-tricks" hidden>${Object.entries(tricks)
        .map(([id, name]) => `<button data-trick="${id}">${name}</button>`)
        .join('')}</div>
    </section>`;
  document.body.append(root);
  const get = (selector) => $(selector, root);
  const actor = get('.mascot'),
    still = get('.fish-still'),
    restore = get('.return-companion');
  const menu = get('#fish-menu'),
    tray = get('#fish-tricks'),
    toggle = get('[data-action=tricks]');
  const prefs = read('companion', {});
  const persist = () => write('companion', prefs);
  const rootStyle = document.documentElement.style;
  const compact = () => innerWidth <= 760;
  let fish,
    drag,
    started = false,
    opened = false,
    active = false,
    editing = false,
    frame = 0,
    hidden = !!prefs.hidden,
    dragged = false;
  function placeMenu() {
    const r = actor.getBoundingClientRect(),
      h = menu.offsetHeight,
      w = menu.offsetWidth;
    const above = r.top >= h + 18 || r.top > innerHeight - r.bottom;
    menu.style.top = at(above ? r.top - h - 10 : r.bottom + 10, 8, innerHeight - h - 8) + 'px';
    menu.style.left = at(r.left + (r.width - w) / 2, 8, innerWidth - w - 8) + 'px';
    menu.style.transformOrigin = above ? 'bottom' : 'top';
    menu.classList.toggle('above', above);
  }
  function expand(show) {
    tray.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    if (opened) placeMenu();
  }
  function open(show) {
    opened = show;
    actor.setAttribute('aria-expanded', String(show));
    if (show) {
      emit('panel', 'companion');
      expand(false);
    }
    reveal(menu, show, 'scale(.94)', !active || editing || hidden);
    if (show) placeMenu();
  }
  function layout() {
    frame = 0;
    root.hidden = !active || editing;
    actor.hidden = hidden;
    restore.hidden = !hidden;
    const margin = 12;
    const rightEdge = document.documentElement.clientWidth;
    const height = innerHeight;
    const safeBottom = parseFloat(getComputedStyle(root).paddingBottom) || 0;
    const bottom = height - margin - safeBottom;
    const content = $('.jio-bento') || $('.jio-about') || $('#board');
    const free = rightEdge - (content?.getBoundingClientRect().right || rightEdge);
    const aspect = 650 / 840;
    const automatic = compact() ? 96 : at((free - margin) / aspect, 84, 180);
    const size = Math.min(prefs.height || automatic, height * 0.45, (rightEdge * 0.5) / aspect);
    const width = size * aspect;
    let left = rightEdge - width - margin,
      top = bottom - size;
    if (prefs.position) {
      left = margin + prefs.position[0] * (rightEdge - width - 2 * margin);
      top = margin + prefs.position[1] * (bottom - size - margin);
    }
    const pinned = !!prefs.position;
    const touchHeight = 48;
    // Avoid tapping through a progress label or button. Try a nearby position
    // first; an explicitly dragged placement always takes precedence.
    let mini = false;
    if (!pinned && !hidden && active && !editing && width > free - margin) {
      const blockers = [
        ...document.querySelectorAll(
          'main a,main button,main input,main progress,main .anime-item small,main .jio-facts,main .hobby,main .steam-item,main .tech-stack,main .toc-body,main .sound-main,main .gallery-bar,main .jio-jumps'
        ),
      ]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width && r.right > left && r.top < height && r.bottom > 0);
      const overlap = (y) => blockers.some((r) => r.top < y + size && r.bottom > y);
      if (overlap(top)) {
        const found = [top - 52, top - 110, top - 170].find((y) => y > 70 && !overlap(y));
        if (found) top = found;
        else if (!prefs.height) mini = true;
      }
    }
    actor.classList.toggle('mini-face', mini);
    if (mini) {
      left = rightEdge - touchHeight - 3;
      top = bottom - touchHeight;
      // Snap to the nearest free patch in the gutter without changing content width.
      const blocks = [
        ...document.querySelectorAll(
          'main progress,main .anime-item small,main a,main button,main input'
        ),
      ]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.right > left && r.bottom > 0);
      for (let y = top; y > Math.max(80, top - 260); y -= 12) {
        if (!blocks.some((r) => r.top < y + touchHeight && r.bottom > y)) {
          top = y;
          break;
        }
      }
    }
    actor.style.width = (mini ? touchHeight : width) + 'px';
    actor.style.height = (mini ? touchHeight : size) + 'px';
    actor.style.left = Math.round(left) + 'px';
    actor.style.top = Math.round(top) + 'px';
    rootStyle.setProperty(
      '--jio-top-offset',
      (active && !hidden && !editing && left + width > rightEdge - 70 && top > height / 2
        ? height - top + 8
        : 18) + 'px'
    );
    const visible = !root.hidden && !actor.hidden && !document.hidden;
    if (visible && !started) {
      started = true;
      still.src = base + 'hd_still.webp';
      loadVideoFish(actor, still, base)
        .then((player) => {
          fish = player;
          layout();
        })
        .catch(() => {
          /* Keep the static pose if media decoding fails. */
        });
    }
    fish?.update(visible, dragged && !!drag);
    if (opened) placeMenu();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(layout);
  }
  function rememberPosition(left, top) {
    const r = actor.getBoundingClientRect();
    prefs.position = [
      at((left - 12) / Math.max(1, document.documentElement.clientWidth - r.width - 24), 0, 1),
      at(
        (top - 12) /
          Math.max(
            1,
            innerHeight - r.height - 24 - (parseFloat(getComputedStyle(root).paddingBottom) || 0)
          ),
        0,
        1
      ),
    ];
  }
  actor.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    dragged = false;
    const r = actor.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top };
    actor.setPointerCapture(e.pointerId);
  };
  actor.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    if (!dragged) {
      open(false);
      fish?.drag(true);
    }
    dragged = true;
    actor.classList.add('dragging');
    rememberPosition(drag.left + dx, drag.top + dy);
    schedule();
  };
  actor.onlostpointercapture = () => {
    drag = null;
    actor.classList.remove('dragging');
    if (dragged) {
      fish?.drag(false);
      persist();
    }
  };
  actor.onkeydown = (e) => {
    if (['+', '=', '-', 'Home'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Home') {
        delete prefs.position;
        delete prefs.height;
      } else prefs.height = at(actor.offsetHeight + (e.key === '-' ? -12 : 12), 64, 252);
      persist();
      schedule();
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const r = actor.getBoundingClientRect();
    rememberPosition(
      r.left + ({ ArrowLeft: -16, ArrowRight: 16 }[e.key] || 0),
      r.top + ({ ArrowUp: -16, ArrowDown: 16 }[e.key] || 0)
    );
    persist();
    schedule();
  };

  actor.onclick = (e) => {
    if (dragged && e.detail) {
      dragged = false;
      return;
    }
    open(!opened);
    if (opened && !e.detail) get('[data-action=pet]').focus({ preventScroll: true });
  };
  actor.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') fish?.hover();
  });
  menu.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { action, trick } = btn.dataset;
    if (action === 'tricks') return expand(tray.hidden);
    if (action === 'hide') {
      hidden = prefs.hidden = true;
      persist();
    } else fish?.react(trick || 'pet');
    open(false);
    layout();
    (hidden ? restore : actor).focus({ preventScroll: true });
  };
  restore.onclick = () => {
    hidden = prefs.hidden = false;
    persist();
    layout();
    actor.focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', (e) => {
    if (opened && !root.contains(e.target)) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !opened) return;
    if (!tray.hidden) {
      expand(false);
      toggle.focus();
    } else {
      open(false);
      actor.focus({ preventScroll: true });
    }
  });
  listen('panel', (name) => {
    if (name !== 'companion' && opened) open(false);
  });
  listen('page', () => open(false));
  listen('visibility', (show) => {
    active = show;
    if (!show) open(false);
    layout();
  });
  listen('editing', (show) => {
    editing = show;
    if (show) open(false);
    layout();
  });
  document.addEventListener('visibilitychange', layout);
  reduced.addEventListener('change', () => fish?.restart());
  window.addEventListener('resize', schedule);
  listen('gallery-change', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
}

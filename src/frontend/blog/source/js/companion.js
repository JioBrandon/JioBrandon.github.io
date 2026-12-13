import { $, action, icon, read, write, listen, emit, reveal } from './core.js';
import { portrait } from './portrait.js';

const names = { maid: '大肥鱼', dragon: 'GPT 龙娘' };
const at = (value, min, max) => Math.max(min, Math.min(value, max));
const face = (role) =>
  `<span class="chat-avatar"><img alt="${names[role]}" src="/assets/jio/${role}.webp"></span>`;
const questions = new Set([
  '这个博客是谁做的',
  '谁帮jio改的博客',
  '这个博客是谁做的呀',
  '博客是谁做的',
  '谁帮你做的博客',
  '这个网站是谁做的',
]);
const normalize = (text) =>
  text
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/[?？!！。.]+$/, '');

export function initCompanion() {
  const root = document.createElement('aside');
  root.className = 'jio-overlay companion';
  root.setAttribute('aria-label', '博客看板娘');
  root.hidden = true;
  root.innerHTML = `<button class="mascot" type="button" aria-label="打开看板娘对话" title="点我聊天 · 拖动换位置">
      <canvas aria-hidden="true"></canvas></button>
    <button class="return-companion" title="显示看板娘" aria-label="显示看板娘" hidden>✦</button>
    <section class="companion-chat" role="dialog" aria-label="看板娘对话" hidden>
      <header><div class="chat-person"></div>
        <button class="jio-action" data-action="options" aria-expanded="false" aria-label="看板娘设置" title="看板娘设置">···</button>
        ${action('close', '收起对话', 'minimize')}</header>
      <section class="chat-settings" hidden>
        <label>角色大小<input type="range" min="64" max="252" step="4"><output></output></label>
        <div><button data-action="auto">自动适配</button><button data-action="reset">恢复位置</button>
        <button data-action="hide">隐藏角色</button><button data-action="clear">清空对话</button>
        <button data-action="swap" hidden></button></div>
      </section>
      <div class="chat-history" role="log" aria-live="polite"></div>
      <div class="chat-choices"></div>
      <form><input autocomplete="off" aria-label="对话内容" maxlength="300" required>
      ${action('send', '发送消息', 'send')}</form>
      <small>本地互动 · 暂未接入大模型</small>
    </section>`;
  document.body.append(root);
  const get = (s) => $(s, root);
  const actor = get('.mascot'),
    canvas = get('canvas'),
    restore = get('.return-companion');
  const chat = get('.companion-chat'),
    settings = get('.chat-settings'),
    slider = get('input[type="range"]');
  const transcript = get('.chat-history'),
    choices = get('.chat-choices'),
    form = get('form'),
    field = $('input', form);
  const swap = get('[data-action=swap]'),
    art = portrait(canvas);
  const prefs = read('companion', {});
  let role = 'maid',
    active = false,
    editing = false,
    frame = 0,
    hidden = !!prefs.hidden,
    switching = false;
  let drag = null,
    dragged = false,
    unlocked = false;
  const persist = () => write('companion', prefs);
  const rootStyle = document.documentElement.style;
  const compact = () => innerWidth <= 760;
  function layoutChat() {
    if (chat.hidden) return;
    const r = actor.getBoundingClientRect();
    const room = window.visualViewport?.height || innerHeight;
    const pad = 12;
    const maxY = room + (window.visualViewport?.offsetTop || 0) - pad;
    chat.style.maxHeight = Math.max(160, room - 2 * pad) + 'px';
    const cw = chat.offsetWidth,
      ch = chat.offsetHeight;
    let left = at(r.right - cw, pad, innerWidth - cw - pad);
    let top = r.top - ch - 12;
    if (top < 60) {
      top = at(r.bottom - ch, pad, maxY - ch);
      if (r.left > cw + 22) left = r.left - cw - 12;
      else if (innerWidth - r.right > cw + 22) left = r.right + 12;
    }
    chat.style.left = left + 'px';
    chat.style.top = at(top, maxY + pad * 2 - room, maxY - ch) + 'px';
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
    const aspect = role === 'maid' ? 2 / 3 : 561 / 638;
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
    if (!pinned && !hidden && active && !editing && width > free - margin && chat.hidden) {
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
    slider.value = Math.round(prefs.height || automatic);
    get('output').textContent = prefs.height ? Math.round(size) + 'px' : '自动';
    art.refresh();
    layoutChat();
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
    dragged = true;
    actor.classList.add('dragging');
    rememberPosition(drag.left + dx, drag.top + dy);
    schedule();
  };
  actor.onlostpointercapture = () => {
    drag = null;
    actor.classList.remove('dragging');
    if (dragged) persist();
  };
  actor.onkeydown = (e) => {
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
  function options(show) {
    settings.hidden = !show;
    get('[data-action=options]').setAttribute('aria-expanded', String(show));
    schedule();
  }
  function open(show) {
    reveal(chat, show, 'translateY(12px) scale(.94)', !active || editing);
    actor.setAttribute('aria-expanded', String(show));
    options(false);
    if (show) {
      emit('panel', 'chat');
      layout();
      transcript.scrollTop = transcript.scrollHeight;
      if (!compact()) field.focus({ preventScroll: true });
    }
  }
  actor.onclick = (e) => {
    if (dragged && e.detail) {
      dragged = false;
      return;
    }
    open(actor.getAttribute('aria-expanded') !== 'true');
  };
  function identify() {
    root.dataset.role = role;
    get('.chat-person').innerHTML = face(role) + `<strong>${names[role]}</strong>`;
    field.placeholder = '和' + names[role] + '聊聊…';
    swap.hidden = !unlocked;
    swap.textContent = role === 'maid' ? '请龙娘来换班' : '叫大肥鱼回来';
  }
  // Local text effects only. No message is sent across the network.
  let typingTask;
  function finishTyping(reveal = true) {
    if (!typingTask) return;
    const { timer, bubble, text } = typingTask;
    clearInterval(timer);
    typingTask = null;
    if (reveal) bubble.textContent = text;
    else {
      const retry = document.createElement('button');
      retry.textContent = '重试';
      retry.onclick = () => {
        retry.remove();
        typeText(bubble, text);
      };
      bubble.after(retry);
    }
    get('[data-action=send]').innerHTML = icon('send');
    get('[data-action=send]').setAttribute('aria-label', '发送消息');
    transcript.scrollTop = transcript.scrollHeight;
  }
  function typeText(bubble, text) {
    finishTyping();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bubble.textContent = text;
      return;
    }
    const chars = Array.from(text);
    bubble.textContent = '';
    const timer = setInterval(() => {
      bubble.textContent += chars.shift() || '';
      transcript.scrollTop = transcript.scrollHeight;
      if (!chars.length) finishTyping();
    }, 32);
    typingTask = { bubble, text, timer };
    get('[data-action=send]').innerHTML = '■';
    get('[data-action=send]').setAttribute('aria-label', '停止回复');
  }
  function say(text, sender = role, typed = true) {
    finishTyping();
    const line = document.createElement('div');
    line.className = 'chat-line ' + sender;
    if (sender !== 'visitor') line.innerHTML = face(sender);
    const bubble = document.createElement('p');
    bubble.textContent = text;
    line.append(bubble);
    transcript.append(line);
    if (typed && sender !== 'visitor') typeText(bubble, text);
    if (transcript.childElementCount > 64) transcript.firstElementChild.remove();
    transcript.scrollTop = transcript.scrollHeight;
    schedule();
  }
  function choose(items) {
    choices.replaceChildren();
    for (const s of items) {
      const button = document.createElement('button');
      button.textContent = s;
      button.onclick = () => send(s);
      choices.append(button);
    }
  }
  async function change(to) {
    if (switching || role === to) return;
    switching = true;
    try {
      await art.show(to);
      role = to;
      unlocked = true;
      identify();
      say(
        role === 'dragon' ? '我说的是两行，又没说改几遍。(*＾ワ＾*)' : '我回来啦，刚才那两行改完了吗？'
      );
      choose([swap.textContent]);
    } catch {
      invited = role === 'maid';
      say('她好像没听到，再试一次吧。');
      choose([invited ? '叫她来对个质' : '叫大肥鱼回来']);
    } finally {
      switching = false;
      layout();
    }
  }
  let invited = false;
  function send(value) {
    value = value.trim();
    if (!value || switching) return;
    choose([]);
    say(value, 'visitor');
    const text = normalize(value);
    if (questions.has(text) && role === 'maid') {
      invited = true;
      say('Jio 带着我和 GLM 搭起来的。');
      say('后来有条龙路过，说她就改两行 CSS……');
      choose(['叫她来对个质', '先让她歇会儿']);
    } else if ((invited && text === '叫她来对个质') || (unlocked && text === '请龙娘来换班')) {
      invited = false;
      change('dragon');
    } else if (invited && text === '先让她歇会儿') {
      invited = false;
      say('那就让她再睡一会儿吧。');
    } else if (role === 'dragon' && ['叫大肥鱼回来', '把大肥鱼叫回来'].includes(text)) change('maid');
    else {
      say('现在是本地互动模式，还不能自由聊天。');
      choose(role === 'maid' ? ['这个博客是谁做的？'] : ['叫大肥鱼回来']);
    }
  }
  function greet() {
    finishTyping();
    invited = false;
    transcript.replaceChildren();
    say(role === 'maid' ? '你好呀，欢迎来 Jio 的小窝！' : '在找那位写 CSS 的龙娘吗？', role, false);
    choose(role === 'maid' ? ['这个博客是谁做的？'] : ['叫大肥鱼回来']);
  }
  slider.oninput = () => {
    prefs.height = Number(slider.value);
    persist();
    layout();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (switching) return;
    send(field.value);
    field.value = '';
  };
  chat.addEventListener('click', (e) => {
    const action = e.target.closest('button')?.dataset.action;
    if (action === 'options') return options(settings.hidden);
    if (!action) return;
    options(false);
    switch (action) {
      case 'close':
        open(false);
        actor.focus({ preventScroll: true });
        break;
      case 'send':
        if (typingTask) finishTyping(false);
        else form.requestSubmit();
        break;
      case 'clear':
        field.value = '';
        greet();
        break;
      case 'hide':
        hidden = prefs.hidden = true;
        open(false);
        break;
      case 'swap':
        send(swap.textContent);
        break;
      case 'auto':
        delete prefs.height;
        break;
      case 'reset':
        delete prefs.position;
        break;
    }
    persist();
    schedule();
  });
  restore.onclick = () => {
    hidden = prefs.hidden = false;
    persist();
    schedule();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !chat.hidden) {
      if (!settings.hidden) options(false);
      else {
        open(false);
        actor.focus({ preventScroll: true });
      }
    }
  });
  listen('panel', (name) => {
    if (name !== 'chat' && compact()) open(false);
  });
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
  window.addEventListener('resize', schedule);
  listen('gallery-change', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
  identify();
  greet();
  art.show(role).catch(() => {
    actor.classList.add('no-art');
    actor.textContent = '聊';
  });
}

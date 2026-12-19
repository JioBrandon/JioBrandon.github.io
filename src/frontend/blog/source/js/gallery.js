import { $, all, esc, httpUrl, apiBase, icon, listen, emit } from './core.js';

const memory = new Map();
const groups = {
  steam: { recent: '最近玩过', library: '全部游戏' },
  bangumi: { doing: '在看', completed: '看过', plan: '想看' },
};
const urls = { steam: '/steamgames/', bangumi: '/bangumi.html' };
const titles = { steam: 'Steam 库', bangumi: '追番列表' };
function poster(item) {
  const name = esc(item.title);
  const premiere = item.airDate
    ? `<time datetime="${esc(item.airDate)}">${esc(item.airDate)} 开播</time>`
    : '';
  const rating = item.score
    ? `<span class="anime-rating">★ ${Number(item.score).toFixed(1)}</span>`
    : '';
  const complete = item.group === 'completed';
  const seen = complete && item.episodes ? item.episodes : item.seen;
  const progress =
    seen == null || item.group === 'plan'
      ? ''
      : `<progress value="${Number(seen)}" max="${Number(item.episodes) || 1}" aria-label="观看进度"></progress>
    <small>${Number(seen)} / ${Number(item.episodes) || '?'}</small>`;
  return `<a href="https://bgm.tv/subject/${Number(item.id)}" class="anime-item" target="_blank" rel="noopener" title="${name}">
    <div><img loading="lazy" referrerpolicy="no-referrer" src="${esc(httpUrl(item.image) || '/img/loading.gif')}" alt="${name}">${rating}</div>
    <strong>${name}</strong>${premiere}${progress}</a>`;
}
function game(item) {
  const id = Number(item.id),
    title = esc(item.title);
  const last = item.last
    ? new Date(item.last * 1000).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
    : item.recent
      ? '近期玩过'
      : '';
  return `<a href="https://store.steampowered.com/app/${id}/" target="_blank" rel="noopener" class="steam-item" title="${title}">
    <img src="https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg" loading="lazy" referrerpolicy="no-referrer" alt="">
    <strong>${title}</strong><small>${last}</small><span>${(Number(item.minutes) / 60).toFixed(1)} h</span></a>`;
}
function list(items, tab) {
  if (tab === 'recent')
    return items
      .filter((i) => i.last || i.recent)
      .sort((a, b) => b.last - a.last || b.recent - a.recent);
  if (tab === 'library') return [...items].sort((a, b) => b.minutes - a.minutes);
  return items
    .filter((i) => i.group === tab)
    .sort((a, b) => (b.airDate || '').localeCompare(a.airDate || ''));
}
function gallery(host, signal) {
  const kind = host.dataset.gallery,
    steam = kind === 'steam',
    full = host.hasAttribute('data-full');
  let data = memory.get(kind) || { items: JSON.parse($('script', host).textContent) };
  let tab,
    expanded = full,
    busy = false,
    chosen = false,
    retryAt = 0;
  const path = urls[kind];
  host.innerHTML = `<div class="gallery-bar"><h2>${icon(steam ? 'steam' : 'tv')}${titles[kind]}</h2>
    <button class="gallery-refresh" title="重新获取" aria-label="刷新${titles[kind]}">${icon('refresh')} <span></span></button></div>
    <div class="gallery-tabs"></div><p role="status" class="gallery-error" hidden></p>
    <div class="gallery-list"></div><div class="gallery-bottom"></div>`;
  const tabs = $('.gallery-tabs', host),
    box = $('.gallery-list', host),
    footer = $('.gallery-bottom', host);
  const error = $('.gallery-error', host),
    refresh = $('.gallery-refresh', host);
  function render() {
    if (!chosen) {
      tab = steam ? 'recent' : data.items.some((i) => i.group === 'doing') ? 'doing' : 'completed';
      if (steam && !list(data.items, tab).length) tab = 'library';
    }
    const items = list(data.items, tab);
    const limit = steam ? 5 : innerWidth <= 800 ? 6 : innerWidth <= 1000 ? 8 : 12;
    const oldTop = box.scrollTop;
    const last = data.updated
      ? new Date(data.updated).toLocaleString('zh-CN', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
    $('span', refresh).textContent = busy
      ? '更新中'
      : last
        ? last + ' 更新'
        : data.private
          ? '未公开'
          : '离线快照';
    refresh.disabled = busy || Date.now() < retryAt;
    host.setAttribute('aria-busy', String(busy));
    tabs.innerHTML = Object.entries(groups[kind])
      .map(
        ([id, name]) =>
          `<button data-tab="${id}" aria-pressed="${tab === id}">${name}<small>${list(data.items, id).length}</small></button>`
      )
      .join('');
    box.innerHTML = (expanded ? items : items.slice(0, limit)).map(steam ? game : poster).join('');
    if (!items.length)
      box.innerHTML = `<div class="gallery-empty">${data.private ? '该列表未公开' : busy ? '正在读取…' : error.hidden ? '还没有相关记录' : '暂时没有可展示的数据'}</div>`;
    for (const img of all('img', box))
      img.onerror = () => {
        img.onerror = () => {
          img.onerror = null;
          img.src = '/assets/jio/media-fallback.svg';
        };
        if (steam)
          img.src = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${img.closest('a').href.split('/').at(-2)}/header.jpg`;
        else img.src = '/assets/jio/media-fallback.svg';
      };
    box.scrollTop = oldTop;
    emit('gallery-change');
    footer.innerHTML =
      (items.length > limit && !full
        ? `<button class="jio-more" aria-expanded="${expanded}">${expanded ? '收起' : '展开全部'}${icon(expanded ? 'left' : 'down')}</button>`
        : '') + (full ? '<a href="/about/">返回关于页</a>' : `<a href="${path}">完整列表 ↗</a>`);
  }
  async function update() {
    if (busy || signal.aborted || Date.now() < retryAt) return;
    busy = true;
    error.hidden = true;
    render();
    try {
      const r = await fetch(apiBase + '/api/public/' + kind, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(8500)]),
        cache: 'no-store',
      });
      const result = await r.json();
      if (signal.aborted) return;
      if (!r.ok || !Array.isArray(result.items)) {
        if (result.error === 'private') {
          data = { items: [], private: true };
          memory.set(kind, data);
          return;
        }
        if (result.last?.updated > (data.updated || 0)) {
          data = result.last;
          memory.set(kind, data);
        }
        if (result.retryAt > Date.now()) {
          retryAt = result.retryAt;
          const unlock = setTimeout(() => {
            refresh.disabled = false;
            error.hidden = true;
          }, retryAt - Date.now());
          signal.addEventListener('abort', () => clearTimeout(unlock), { once: true });
        }
        throw Error(result.error || 'unavailable');
      }
      data = result;
      memory.set(kind, data);
    } catch (err) {
      if (signal.aborted) return;
      error.hidden = false;
      const reason = {
        not_configured: '同步服务尚未配置。',
        timeout: '连接超时，请稍后再试。',
        credentials: (steam ? 'Steam' : 'Bangumi') + ' 拒绝了本次同步请求，已保留上次记录。',
        limited: '请求较多，请稍后再试。',
      };
      error.textContent = reason[err.message] || '更新未成功，请稍后再试。';
    } finally {
      busy = false;
      if (!signal.aborted) render();
    }
  }
  host.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.tab) {
        tab = btn.dataset.tab;
        chosen = true;
        expanded = full;
        render();
        $('[aria-pressed="true"]', tabs).focus({ preventScroll: true });
      } else if (btn === refresh) update();
      else {
        expanded = !expanded;
        render();
        if (!expanded) host.scrollIntoView({ block: 'start' });
      }
    },
    { signal }
  );
  let previousWidth = innerWidth;
  window.addEventListener(
    'resize',
    () => {
      if (previousWidth !== innerWidth) {
        previousWidth = innerWidth;
        render();
      }
    },
    { signal }
  );
  // GitHub Pages 没有同域 API，未配置独立服务时只读内嵌快照。
  if (location.hostname.endsWith('.github.io') && apiBase === location.origin) {
    render();
    return;
  }
  window.addEventListener('jio:resume', update, { signal });
  update();
}

export function initGalleries() {
  listen('page', ({ signal }) => {
    for (const node of all('main [data-gallery]')) gallery(node, signal);
    for (const i of all('main [data-icon]')) i.innerHTML = icon(i.dataset.icon);
  });
  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-expand-tags]');
    if (!toggle) return;
    const items = all('.hobby', toggle.parentElement);
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    items.slice(4).forEach((item) => (item.hidden = !open));
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '收起' : '展开全部标签（' + items.length + '）';
  });
}

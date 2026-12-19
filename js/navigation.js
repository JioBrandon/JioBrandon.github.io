import { $, all, emit, reduced, esc } from './core.js';

// The navbar, modal and overlays are mounted once. Route-local listeners all
// share one AbortSignal, including fetches made by About and detail galleries.
const root = document.documentElement;
const search = $('#modalSearch');
const topButton = $('#scroll-top-button');
const nav = $('#navbar');
const menu = $('#mobile-grid-menu');
let mounted, route, pending, focusedURL, lastVisibility;
let current = new URL(location.href);
const localPath = (url) => url.pathname.replace(/index\.html$/, '') + url.search;

function searchInit() {
  if (!search) return;
  document.body.append(search);
  const input = $('#local-search-input'),
    list = $('#local-search-result');
  let data;
  window.addEventListener('jio:built', () => {
    data = null;
  });
  function render() {
    const query = input.value.toLowerCase().trim().split(/\s+/);
    list.replaceChildren();
    if (!query[0] || !data) return;
    for (const item of data) {
      const full = (item.title + item.content).toLowerCase();
      if (!query.every((q) => full.includes(q))) continue;
      const a = document.createElement('a');
      a.className = 'list-group-item list-group-item-action';
      a.href = item.url;
      const start = Math.max(0, item.content.toLowerCase().indexOf(query[0]) - 18);
      a.innerHTML = `<strong>${esc(item.title)}</strong><small class="d-block">${esc(item.content.slice(start, start + 88))}</small>`;
      list.append(a);
    }
    if (!list.children.length) list.textContent = '没有找到相关文章';
  }
  input.addEventListener('input', render);
  jQuery(search)
    .on('shown.bs.modal', async () => {
      input.focus();
      if (data) return render();
      list.textContent = '正在读取文章…';
      try {
        const res = await fetch('/local-search.xml');
        if (!res.ok) throw Error();
        const xml = new DOMParser().parseFromString(await res.text(), 'application/xml');
        data = all('entry', xml).map((entry) => {
          const url = new URL($('url', entry).textContent, location.href);
          return {
            title: $('title', entry).textContent,
            url: url.pathname + url.hash,
            content: ($('content', entry)?.textContent || '').replace(/<[^>]*>/g, ' '),
          };
        });
        render();
      } catch {
        list.textContent = '暂时无法搜索，请稍后重试。';
      }
    })
    .on('hidden.bs.modal', () => {
      input.value = '';
      list.replaceChildren();
    });
}

function reading(signal) {
  if ($('#toc-body')) {
    tocbot.init({
      tocSelector: '#toc-body',
      contentSelector: '.post-content .markdown-body',
      headingSelector: 'h1,h2,h3,h4,h5,h6',
      linkClass: 'tocbot-link',
      activeLinkClass: 'tocbot-active-link',
      listClass: 'tocbot-list',
      collapseDepth: 6,
      scrollSmooth: false,
      hasInnerContainers: true,
      headingsOffset: 68,
      includeTitleTags: true,
    });
    if ($('#toc-body a')) $('#toc').style.visibility = 'visible';
    all('#toc-body li:has(>ol)').forEach((li) => {
      const toggle = document.createElement('button');
      toggle.className = 'toc-toggle toc-toggle-expanded';
      toggle.setAttribute('aria-label', '展开或折叠目录');
      toggle.textContent = '›';
      toggle.onclick = () => {
        const children = $(':scope > ol', li);
        children.hidden = !children.hidden;
        toggle.classList.toggle('toc-toggle-expanded', !children.hidden);
      };
      li.prepend(toggle);
    });
    signal.addEventListener('abort', () => tocbot.destroy());
  }
  for (const h of all('main .markdown-body :is(h1,h2,h3,h4,h5,h6)[id]')) {
    if ($('.jio-anchor', h)) continue;
    const a = document.createElement('a');
    a.className = 'jio-anchor';
    a.textContent = '#';
    a.href = '#' + encodeURIComponent(h.id);
    a.setAttribute('aria-label', '跳到本节');
    h.append(a);
  }
  for (const pre of all('main .markdown-body pre:not(.gutter pre)')) {
    if ($('.jio-copy', pre)) continue;
    const btn = document.createElement('button');
    const code = pre.innerText;
    btn.className = 'jio-copy';
    btn.textContent = '复制';
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = '已复制';
      } catch {
        btn.textContent = '请手动复制';
      }
      setTimeout(() => {
        btn.textContent = '复制';
      }, 1400);
    };
    pre.style.position = 'relative';
    pre.append(btn);
  }
  for (const img of all('main .markdown-body img')) {
    if (img.closest('a')) continue;
    img.loading = 'lazy';
    if (
      img.alt &&
      img.parentElement.matches('p') &&
      img.parentElement.childElementCount === 1 &&
      !img.nextElementSibling?.matches('figcaption')
    ) {
      const caption = document.createElement('figcaption');
      caption.className = 'image-caption';
      caption.textContent = img.alt;
      img.after(caption);
    }
    img.tabIndex = 0;
    img.onclick = () => {
      const preview = document.createElement('dialog');
      preview.className = 'jio-preview';
      preview.append(img.cloneNode());
      preview.onclick = () => preview.close();
      preview.onclose = () => preview.remove();
      document.body.append(preview);
      preview.showModal();
    };
    img.onkeydown = (e) => {
      if (e.key === 'Enter') img.click();
    };
  }
}

function onScroll() {
  const { banner, bento, first } = mounted;
  const y = window.scrollY;
  const h = banner?.offsetHeight || 0;
  nav?.classList.toggle('scrolled', y >= h * 0.8);
  if (banner?.hasAttribute('parallax') && !reduced.matches) {
    banner.style.transform = `translate3d(0, ${Math.min(85, y / 5)}px, 0)`;
  }
  if (topButton) topButton.hidden = y < Math.max(h - 60, 240);
  const show = !$('#loading-screen') && (!bento || first.getBoundingClientRect().top < innerHeight);
  if (show !== lastVisibility) {
    lastVisibility = show;
    emit('visibility', show);
  }
}

function mount() {
  route = new AbortController();
  const { signal } = route;
  const bento = $('#jio-bento');
  mounted = { bento, banner: $('#banner'), first: $('.jio-bento-cell') || bento };
  const subtitle = $('#subtitle[data-typed-text]');
  if (subtitle) {
    const text = Array.from(subtitle.dataset.typedText);
    if (reduced.matches || $('#loading-screen')) subtitle.textContent = text.join('');
    else {
      const timer = setInterval(
        () => {
          subtitle.textContent += text.shift() || '';
          if (!text.length) clearInterval(timer);
        },
        bento ? 60 : 38
      );
      signal.addEventListener('abort', () => clearInterval(timer));
    }
  }
  all('#navbar .nav-link[href],#mobile-grid-menu a[href]').forEach((a) => {
    if (
      a.origin === location.origin &&
      (a.pathname === current.pathname ||
        (a.pathname !== '/' && current.pathname.startsWith(a.pathname)))
    )
      a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const down = $('.scroll-down-bar');
  if (down) {
    down.tabIndex = 0;
    down.setAttribute('role', 'button');
    down.setAttribute('aria-label', '浏览内容');
    down.onclick = () =>
      (bento || $('#board'))?.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' });
    down.onkeydown = (e) => {
      if (e.key === 'Enter') down.click();
    };
  }
  all('main img').forEach((img) => {
    if (img.hasAttribute('lazyload')) img.removeAttribute('srcset');
    img.loading = 'lazy';
  });
  reading(signal);
  emit('page', { signal, url: current });
  lastVisibility = undefined;
  onScroll();
}

function scrollToPage(url, y) {
  if (Number.isFinite(y)) return window.scrollTo(0, y);
  let id = url.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {}
  const target = document.getElementById(id);
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

function remember() {
  if (focusedURL === location.href) {
    history.replaceState({ ...history.state, jioY: window.scrollY }, '', location.href);
  }
}
function closeMenu() {
  menu?.classList.remove('show');
  document.body.classList.remove('mobile-menu-open');
  $('.animated-icon')?.classList.remove('open');
  if (search) jQuery(search).modal('hide');
}
function announceError(url) {
  const message = document.createElement('aside');
  message.id = 'jio-route-error';
  message.setAttribute('role', 'alert');
  message.innerHTML =
    '暂时无法加载页面。 <button>重试</button> <a data-native>普通跳转</a> <button aria-label="关闭">×</button>';
  $('a', message).href = url.href;
  $('button', message).onclick = () => navigate(url);
  message.lastElementChild.onclick = () => message.remove();
  document.body.append(message);
}

async function navigate(url, state = null, pop = false) {
  const same = localPath(url) === localPath(current);
  if (!window.dispatchEvent(new Event('jio:before-leave', { cancelable: true }))) {
    if (pop) {
      restoringEntry = true;
      history.go(currentIndex - (state?.index ?? currentIndex - 1) || 1);
    }
    return;
  }
  pending?.abort();
  pending = new AbortController();
  const { signal } = pending;
  $('#jio-route-error')?.remove();
  closeMenu();
  try {
    if (!same) {
      root.classList.add('jio-navigating');
      const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      if (
        !res.ok ||
        !res.headers.get('content-type')?.includes('text/html') ||
        new URL(res.url).origin !== location.origin
      )
        throw Error('无法加载');
      const next = new DOMParser().parseFromString(await res.text(), 'text/html');
      const banner = $('#banner', next),
        main = $('main', next);
      if (
        !banner ||
        !main ||
        !$('.header-inner', next) ||
        !$('footer', next) ||
        !$('#navbar', next) ||
        !$('#banner')
      )
        throw Error('页面不兼容');
      if (signal.aborted) return;
      $('#modalSearch', main)?.remove();
      $('#scroll-top-button', main)?.remove();
      if (!pop) remember();
      route.abort();
      $('#banner').replaceWith(banner);
      $('.header-inner').style.height = $('.header-inner', next).style.height;
      $('main').replaceWith(main);
      $('footer').replaceWith($('footer', next));
      root.className = next.documentElement.className;
      document.title = next.title;
      const meta =
        'meta[property^="og:"],meta[name="description"],meta[name="keywords"],link[rel="canonical"]';
      all(meta, document.head).forEach((el) => el.remove());
      document.head.append(...all(meta, next.head));
      url.pathname = new URL(res.url).pathname;
    } else if (!pop) remember();
    if (!pop) history.pushState({ index: ++currentIndex, jioY: 0 }, '', url);
    else currentIndex = state?.index ?? 0;
    focusedURL = location.href;
    current = new URL(url);
    if (!same) mount();
    else if (!pop && !url.hash && $('.jio-about')) emit('resume');
    scrollToPage(current, pop ? state?.jioY : undefined);
    onScroll();
    remember();
  } catch (error) {
    if (signal.aborted) return;
    if (pop) history.replaceState({ index: currentIndex }, '', current);
    announceError(url);
    console.warn('站内切换失败', error);
  } finally {
    if (!signal.aborted) root.classList.remove('jio-navigating');
  }
}

let currentIndex = history.state?.index || 0;
let restoringEntry = false;
export function startNavigation() {
  if (!nav || !$('#banner')) return;
  searchInit();
  if (topButton) {
    document.body.append(topButton);
    topButton.onclick = (event) => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: reduced.matches ? 'auto' : 'smooth' });
    };
  }
  // Fluid owns the mobile grid. Don't start Bootstrap's second collapse animation.
  $('#navbar-toggler-btn')?.removeAttribute('data-toggle');
  Fluid.events.registerNavbarEvent();
  menu?.addEventListener('click', (event) => {
    if (event.target.closest('#mobile-search-btn, #mobile-color-toggle-btn')) closeMenu();
  });
  history.scrollRestoration = 'manual';
  focusedURL = location.href;
  const initialY = history.state?.jioY;
  history.replaceState({ ...history.state, index: currentIndex }, '', current);
  document.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.ctrlKey ||
      event.shiftKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const a = event.target.closest('a[href]');
    if (
      !a ||
      a.matches('[download],[data-native],[data-toggle],[data-dismiss]') ||
      (a.target && a.target !== '_self') ||
      a.origin !== location.origin
    )
      return;
    const url = new URL(a.href);
    if (!/\/$|\.html$/i.test(url.pathname) || url.pathname === '/404.html') return;
    event.preventDefault();
    navigate(url);
  });
  window.addEventListener('popstate', (event) => {
    if (restoringEntry) {
      restoringEntry = false;
      return;
    }
    navigate(new URL(location.href), event.state, true);
  });
  let frame, saveTimer;
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = null;
        onScroll();
      });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(remember, 100);
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('jio:ready', schedule);
  window.addEventListener('pagehide', remember);
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      emit('resume');
      onScroll();
    }
  });
  mount();
  if (initialY || current.hash) scrollToPage(current, initialY);
}

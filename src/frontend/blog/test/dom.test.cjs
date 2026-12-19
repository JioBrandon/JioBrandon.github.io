'use strict';
// Run the actual client modules against a fresh DOM. Fake only browser primitives
// (media playback, dialog and fetch), never connect to a user account or site.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { pathToFileURL } = require('node:url');
const { setImmediate: tick } = require('node:timers/promises');

function environment(t, html, url = 'http://localhost:43918/') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jio-dom-'));
  fs.cpSync(path.join(__dirname, '../source/js'), folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  const dom = new JSDOM(html, { url });
  const w = dom.window;
  for (const key of [
    'document',
    'history',
    'location',
    'AbortSignal',
    'AbortController',
    'CustomEvent',
    'Event',
    'localStorage',
    'Audio',
    'Image',
    'DOMParser',
    'innerWidth',
    'innerHeight',
  ]) {
    global[key] = w[key];
  }
  global.window = w;
  global.matchMedia = () => ({ matches: true, addEventListener() {} });
  if (!w.AbortSignal.any) w.AbortSignal.any = (signals) => signals[0];
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event('close'));
  };
  global.requestAnimationFrame = (callback) => setImmediate(callback);
  t.after(() => {
    w.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  return {
    load: (name) => import(pathToFileURL(path.join(folder, name + '.js'))),
    q: (s) => w.document.querySelector(s),
  };
}

for (const api of ['', 'https://api.example.org']) {
  test(`GitHub Pages gallery uses ${api || 'only its embedded snapshot'}`, async (t) => {
    const { load, q } = environment(
      t,
      `<meta name="jio-api" content="${api}"><main><section data-gallery="steam">
       <script type="application/json">[{"id":1,"minutes":60,"last":1,"title":"snapshot"}]</script>
       </section></main>`,
      'https://example.github.io/about/'
    );
    const requests = [];
    global.fetch = async (url) => {
      requests.push(url);
      return Response.json({ items: [{ id: 2, minutes: 60, last: 2, title: 'live' }] });
    };
    const { emit } = await load('core');
    (await load('gallery')).initGalleries();
    emit('page', { signal: new AbortController().signal });
    await tick();
    q('[data-tab=library]').click();
    emit('resume');
    await tick();
    assert.equal(q('.steam-item strong').textContent, api ? 'live' : 'snapshot');
    assert.deepEqual(requests, api ? Array(2).fill(api + '/api/public/steam') : []);
  });
}

test('About refresh: last visit cannot overwrite a new result, independent errors, retries and private data', async (t) => {
  const page =
    '<main><section data-gallery="steam"><script type="application/json">[{"id":10,"minutes":11,"title":"old","last":10}]</script></section><section data-gallery="bangumi"><script type="application/json">[]</script></section></main>';
  const { load, q } = environment(t, page);
  const { emit } = await load('core');
  (await load('gallery')).initGalleries();
  let visits = 0,
    finish,
    shows = 0;
  global.fetch = async (url) => {
    if (url.endsWith('steam')) {
      visits++;
      if (visits === 1)
        return new Promise((r) => {
          finish = r;
        });
      if (visits === 3) return { ok: false, json: async () => ({ error: 'credentials' }) };
      if (visits === 4) return { ok: false, json: async () => ({ error: 'private' }) };
      return {
        ok: true,
        json: async () => ({
          updated: Date.now(),
          items: [
            { last: 999, id: 8, title: 'newest', minutes: 10 },
            { last: 10, id: 9, title: 'most played', minutes: 900 },
          ],
        }),
      };
    }
    shows++;
    return {
      ok: true,
      json: async () => ({
        updated: Date.now(),
        items: [{ id: 4, title: 'Series', group: 'doing', episodes: 12, seen: shows }],
      }),
    };
  };
  const first = new AbortController();
  const mount = (controller) => emit('page', { signal: controller.signal });
  mount(first);
  await tick();
  assert.equal(q('.steam-item strong').textContent, 'old');
  assert.equal(q('.anime-item small').textContent, '1 / 12');
  first.abort();
  document.body.innerHTML = page;
  mount(new AbortController());
  await tick();
  finish({ ok: true, json: async () => ({ items: [] }) });
  await tick();
  assert.equal(q('.steam-item strong').textContent, 'newest');
  assert.equal(q('.anime-item small').textContent, '2 / 12');
  q('[data-tab=library]').click();
  assert.equal(q('.steam-item strong').textContent, 'most played');
  assert.equal(visits, 2);
  q('.gallery-refresh').click();
  await tick();
  assert.equal(q('.gallery-error').hidden, false);
  assert.match(q('.gallery-error').textContent, /Steam 拒绝/);
  assert.equal(q('.steam-item strong').textContent, 'most played');
  q('.gallery-refresh').click();
  await tick();
  assert.equal(q('.steam-item'), null);
  assert.match(q('.gallery-empty').textContent, /未公开/);
  assert.equal(shows, 2);
});

test('About galleries use two-row pages, full pages retain their grid', async (t) => {
  const games = Array.from({ length: 15 }, (_, id) => ({
    id,
    last: id + 1,
    minutes: 60,
    title: 'Game',
  }));
  const section = (full) =>
    `<section data-gallery="steam" ${full}><script type="application/json">${JSON.stringify(games)}</script></section>`;
  const { load, q } = environment(
    t,
    `<main>${section('')}${section('data-full')}</main>`,
    'https://example.github.io/about/'
  );
  const { emit } = await load('core');
  (await load('gallery')).initGalleries();
  emit('page', { signal: new AbortController().signal });
  assert.equal(q('.gallery-list').children.length, 6);
  assert.equal(q('.gallery-tabs .gallery-full').pathname, '/steamgames/');
  assert.equal(q('.jio-more'), null);
  assert.equal(q('[data-full] .gallery-pager'), null);
  assert.equal(q('[data-full] .gallery-list').children.length, games.length);
  const prev = q('[data-step="-1"]');
  const next = q('[data-step="1"]');
  assert.ok(prev.disabled);
  next.click();
  assert.match(q('.steam-item').href, /app\/8\/$/);
  assert.equal(q('.gallery-pager span').textContent, '第 2 页，共 3 页');
  next.click();
  assert.ok(next.disabled);
  assert.equal(q('.gallery-list').children.length, 3);
  prev.click();
  assert.ok(!next.disabled);
  q('[data-tab=library]').click();
  assert.ok(prev.disabled);
});

test('Bangumi sorts snapshots and refreshed tabs by premiere, with unknown dates last', async (t) => {
  const items = ['completed', 'doing', 'plan'].flatMap((group) => [
    { id: 1, group, title: 'unknown', score: 10, updated: 9 },
    { id: 2, group, title: 'old', airDate: '2024-12-31', score: 9, updated: 8 },
    { id: 3, group, title: 'new', airDate: '2025-01-01', score: 2, updated: 1 },
  ]);
  const { load, q } = environment(
    t,
    '<main><section data-gallery="bangumi"><script type="application/json">' +
      JSON.stringify(items.slice(0, 3)) +
      '</script></section></main>'
  );
  global.fetch = async () => ({ ok: true, json: async () => ({ items, updated: Date.now() }) });
  const { emit } = await load('core');
  (await load('gallery')).initGalleries();
  emit('page', { signal: new AbortController().signal });
  assert.equal(q('.gallery-tabs .gallery-full').pathname, '/bangumi.html');
  assert.ok(q('.gallery-pager').hidden);
  assert.equal(q('.anime-item time').dateTime, '2025-01-01');
  await tick();
  assert.equal(q('[data-tab=all]').getAttribute('aria-pressed'), 'true');
  assert.equal(q('[data-tab=all] small').textContent, '9');
  assert.deepEqual(
    Array.from(document.querySelectorAll('.anime-item strong'), (el) => el.textContent),
    ['new', 'new', 'new', 'old', 'old', 'old', 'unknown', 'unknown', 'unknown']
  );
  for (const tab of ['doing', 'completed', 'plan']) {
    q('[data-tab=' + tab + ']').click();
    assert.deepEqual(
      Array.from(document.querySelectorAll('.anime-item strong'), (el) => el.textContent),
      ['new', 'old', 'unknown']
    );
  }
});

test('Player keeps the same node, source, manual position, volume and pause through inline and dock changes', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const { load, q } = environment(t, '<meta name="jio-playlist" content="1"><main></main>');
  const { emit } = await load('core');
  let fetched = 0;
  global.fetch = async () => {
    fetched++;
    return {
      ok: true,
      json: async () => [
        { name: 'Track A', url: '/a.mp3' },
        { name: 'Track B', url: '/b.mp3' },
      ],
    };
  };
  const media = window.HTMLMediaElement.prototype;
  Object.defineProperty(media, 'paused', {
    get() {
      return !this.active;
    },
  });
  Object.defineProperty(media, 'duration', { get: () => 240 });
  media.play = async function () {
    this.active = true;
    this.onplay?.();
  };
  media.pause = function () {
    this.active = false;
    this.onpause?.();
  };
  (await load('music')).initMusic();
  emit('page');
  emit('visibility', false);
  assert.equal(q('.sound-dock').hidden, true);
  assert.equal(fetched, 0);
  emit('visibility', true);
  await tick();
  assert.match(q('audio').src, /b\.mp3$/);
  assert.equal(q('audio').paused, true);
  assert.equal(q('[aria-current=true] b').textContent, 'Track B');
  q('.record').click();
  q('[data-action=play]').click();
  const audio = q('audio'),
    panel = q('.sound-panel');
  audio.currentTime = 32;
  const vol = q('.sound-volume input');
  vol.value = '0.25';
  vol.oninput();
  for (let i = 0; i < 12; i++) {
    q('main').innerHTML = i % 2 ? '' : '<div data-music-slot></div>';
    emit('page');
    emit('visibility', true);
    assert.equal(q('.sound-dock').hidden, i % 2 === 0);
    assert.equal(vol.getAttribute('aria-orientation'), i % 2 === 0 ? 'horizontal' : 'vertical');
    assert.equal(vol.closest('.sound-details') !== null, i % 2 === 0);
    assert.equal(q('.sound-panel'), panel);
    assert.equal(q('audio'), audio);
    assert.equal(audio.volume, 0.25);
    assert.equal(audio.paused, false);
    assert.equal(audio.currentTime, 32);
    assert.match(audio.src, /b\.mp3$/);
  }
  assert.equal(fetched, 1);
  q('.record').click();
  q('[data-action=next]').click();
  assert.match(audio.src, /a\.mp3$/);
  q('[data-action=play]').click();
  assert.equal(audio.paused, true);
  emit('visibility', false);
  emit('visibility', true);
  assert.equal(q('.sound-panel').hidden, true);
  assert.equal(audio.paused, true);
});

for (const position of [0, 35]) {
  test('Music starts paused and only restores real progress, position ' + position, async (t) => {
    const { load, q } = environment(
      t,
      '<meta name="jio-playlist" content="1"><main data-music-slot></main>'
    );
    t.mock.method(Math, 'random', () => 0.75);
    localStorage.setItem('jio.song.1', JSON.stringify({ title: 'A', position }));
    global.fetch = async () => ({
      ok: true,
      json: async () => [
        { name: 'A', url: '/a.mp3' },
        { name: 'B', url: '/b.mp3' },
      ],
    });
    const media = window.HTMLMediaElement.prototype;
    media.pause = () => {};
    Object.defineProperty(media, 'duration', { get: () => 100 });
    const { emit } = await load('core');
    (await load('music')).initMusic();
    emit('page');
    await tick();
    const audio = q('audio');
    audio.onloadedmetadata();
    assert.equal(audio.currentTime, position);
    assert.equal(audio.paused, true);
    assert.equal(q('.sound-info strong').textContent, position ? 'A' : 'B');
  });
}

test('Unsaved editor blocks navigation, prevents repeated submission and keeps drafts on save error', async (t) => {
  const { load, q } = environment(t, '<main></main>');
  const admin = await load('admin');
  admin.initAdmin();
  global.confirm = () => false;
  let saves = 0;
  const session = admin.createEditor('测试', {
    onSave: async () => {
      saves++;
      throw Error('保存失败');
    },
  });
  session.fields.innerHTML = '<textarea>草稿</textarea>';
  q('textarea').dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(window.dispatchEvent(new Event('jio:before-leave', { cancelable: true })), false);
  assert.equal(session.dirty, true);
  assert.equal(q('textarea').value, '草稿');
  q('.primary').click();
  q('.login input').value = 'local';
  global.fetch = async () => ({ ok: true, json: async () => ({ token: 'test' }) });
  q('.login form').dispatchEvent(new Event('submit', { cancelable: true }));
  await tick();
  assert.equal(saves, 1);
  assert.equal(q('textarea').value, '草稿');
  assert.equal(q('.form-error').textContent, '保存失败');
  global.confirm = () => true;
  assert.equal(window.dispatchEvent(new Event('jio:before-leave', { cancelable: true })), true);
  assert.equal(q('textarea'), null);
});

test('Cancelling an editor preserves the draft and an expired login resumes the original save', async (t) => {
  const { load, q } = environment(t, '<main></main>');
  localStorage.setItem('blog_admin_token', 'old');
  const calls = [];
  global.fetch = async (url, opts) => {
    const endpoint = new URL(url).pathname;
    calls.push(endpoint);
    if (endpoint === '/api/auth/me') return Response.json({ loggedIn: true });
    if (endpoint === '/api/auth/login') return Response.json({ token: 'new' });
    if (opts.headers.Authorization === 'Bearer old')
      return Response.json({ error: 'expired' }, { status: 401 });
    assert.equal(opts.headers.Authorization, 'Bearer new');
    assert.equal(JSON.parse(opts.body).body, '留下的文字');
    return Response.json({ success: true });
  };
  const admin = await load('admin');
  admin.initAdmin();
  await tick();
  global.confirm = () => false;
  const s = admin.createEditor('测试', {
    onSave: (state) => state.api('pages/links', { body: q('textarea').value }),
  });
  s.fields.innerHTML = '<textarea>留下的文字</textarea>';
  s.change();
  q('.cancel').click();
  assert.equal(q('textarea').value, '留下的文字');
  q('.primary').click();
  q('.primary').click();
  await tick();
  assert.equal(q('textarea').value, '留下的文字');
  q('.login input').value = 'test-only';
  q('.login form').dispatchEvent(new Event('submit', { cancelable: true }));
  await tick();
  assert.equal(q('textarea'), null);
  assert.deepEqual(calls, [
    '/api/auth/me',
    '/api/pages/links',
    '/api/auth/login',
    '/api/pages/links',
  ]);
});

test('Vertical music rail and interrupted fades preserve the listener volume', async (t) => {
  const { load, q } = environment(t, '<meta name="jio-playlist" content="1"><main></main>');
  const { emit, reduced } = await load('core');
  reduced.matches = false;
  global.fetch = async () => ({
    ok: true,
    json: async () => [{ title: 'Test', url: '/sample.mp3' }],
  });
  const media = window.HTMLMediaElement.prototype;
  Object.defineProperty(media, 'paused', {
    get() {
      return !this.active;
    },
  });
  media.play = async function () {
    this.active = true;
    this.onplay?.();
  };
  media.pause = function () {
    this.active = false;
    this.onpause?.();
  };
  let now = 0,
    sequence = 0;
  const jobs = new Map();
  t.mock.method(performance, 'now', () => now);
  t.mock.method(global, 'setInterval', (cb) => {
    jobs.set(++sequence, cb);
    return sequence;
  });
  t.mock.method(global, 'clearInterval', (id) => jobs.delete(id));
  function advance(ms) {
    now += ms;
    for (const task of [...jobs.values()]) task();
  }
  (await load('music')).initMusic();
  emit('page');
  emit('visibility', true);
  await tick();
  const cover = q('.record'),
    audio = q('audio'),
    toggle = q('[data-action=play]');
  cover.click();
  assert.deepEqual(
    Array.from(q('.sound-actions').children, (x) => x.dataset.action),
    ['prev', 'play', 'next', 'order', 'volume', 'list']
  );
  assert.ok(q('.sound-details').hidden);
  q('[data-action=list]').click();
  assert.equal(q('.sound-tracks').hidden, false);
  q('[data-action=volume]').click();
  assert.equal(q('.sound-tracks').hidden, true);
  assert.equal(q('.sound-volume').hidden, false);
  assert.ok(q('.sound-details').hidden);
  assert.equal(q('.sound-volume input').getAttribute('aria-orientation'), 'vertical');
  const target = audio.volume;
  toggle.click();
  await tick();
  advance(100);
  assert.ok(audio.volume > 0 && audio.volume < target);
  advance(150);
  assert.equal(audio.volume, target);
  toggle.click();
  advance(90);
  assert.ok(audio.volume < target && !audio.paused);
  toggle.click();
  await tick();
  advance(300);
  assert.equal(audio.paused, false);
  assert.equal(audio.volume, target);
  toggle.click();
  advance(250);
  assert.ok(audio.paused);
  assert.equal(audio.volume, target);
  assert.equal(JSON.parse(localStorage.getItem('jio.song.1')).volume, target);
  cover.click();
  assert.ok(q('.sound-panel').hidden);
});
test('A closing popover is inert and can reverse without hiding the reopened panel', async (t) => {
  const { load, q } = environment(t, '<section hidden></section>');
  const { reveal, reduced } = await load('core');
  reduced.matches = false;
  const panel = q('section');
  let rev = 0;
  const animation = {
    reverse() {
      rev++;
    },
    cancel() {},
  };
  panel.animate = () => animation;
  reveal(panel, true, 'scale(.8)');
  reveal(panel, false, 'scale(.8)');
  assert.equal(panel.inert, true);
  reveal(panel, true, 'scale(.8)');
  animation.onfinish();
  assert.equal(rev, 2);
  assert.ok(!panel.hidden && !panel.inert);
  reveal(panel, false, 'scale(.8)');
  animation.onfinish();
  assert.ok(panel.hidden);
});

test('Transparent video mascot cancels late clips and restores the still pose', async (t) => {
  const { load, q } = environment(t, '<button><canvas></canvas></button>');
  global.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.defineProperty(document, 'hidden', { value: false });
  const media = window.HTMLVideoElement.prototype;
  let lateGrab;
  media.canPlayType = () => 'probably';
  media.play = async function () {
    this.playedOnce = true;
  };
  media.pause = function () {
    this.stopped = true;
  };
  Object.defineProperty(media, 'src', {
    set(url) {
      if (url.endsWith('/grab.webm')) lateGrab = () => this.onloadeddata();
      else queueMicrotask(() => this.onloadeddata());
    },
  });
  const proto = window.HTMLCanvasElement.prototype;
  proto.getContext = () => ({
    drawImage() {},
    clearRect() {},
    getImageData: (x) => ({ data: [0, 0, 0, x ? 255 : 1] }),
  });
  proto.toDataURL = () => 'avatar';
  const { loadVideoFish } = await load('fish-video');
  const original = q('canvas');
  const fish = await loadVideoFish(q('button'), original, '/mock/');
  fish.update(true, false);
  await tick();
  assert.ok(q('video').muted && q('video').playsInline && original.hidden);
  fish.react('magic');
  await tick();
  const magic = q('video');
  assert.equal(magic.dataset.clip, 'magic');
  assert.equal(q('video'), magic);
  magic.onended();
  await tick();
  assert.equal(q('video').dataset.clip, 'idle');
  fish.drag(true);
  fish.drag(false);
  await tick();
  lateGrab();
  await tick();
  assert.equal(q('video').dataset.clip, 'tail');
  fish.update(false, true);
  assert.equal(q('video'), null);
  assert.equal(original.hidden, false);
  fish.update(true, false);
  await tick();
  assert.equal(q('video').dataset.clip, 'idle');
  fish.update(false, false);
  assert.equal(q('video'), null);
});

test('Opaque VP9 falls back to the same HD animation in WebP, including reduced motion', async (t) => {
  const { load, q } = environment(t, '<button><canvas></canvas></button>');
  const motion = { matches: false, addEventListener() {} };
  global.matchMedia = () => motion;
  const media = window.HTMLVideoElement.prototype;
  media.canPlayType = () => 'probably';
  Object.defineProperty(media, 'src', {
    set() {
      queueMicrotask(() => this.onloadeddata());
    },
  });
  window.HTMLImageElement.prototype.decode = async function () {
    Object.defineProperties(this, { naturalWidth: { value: 420 }, naturalHeight: { value: 320 } });
  };
  let source;
  window.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage(element) {
      source = element.tagName;
    },
    clearRect() {},
    getImageData(x) {
      return { data: [0, 0, 0, source === 'VIDEO' || x ? 255 : 1] };
    },
  });
  window.HTMLCanvasElement.prototype.toDataURL = () => 'portrait';
  const { loadVideoFish } = await load('fish-video');
  const fish = await loadVideoFish(q('button'), q('canvas'), '/mock/');
  t.after(() => fish.update(false, false));
  fish.update(true, false);
  await tick();
  assert.match(q('img').src, /hd_idle.webp$/);
  fish.react('radar');
  await tick();
  assert.match(q('img').src, /hd_radar.webp$/);
  motion.matches = true;
  fish.restart();
  await tick();
  assert.equal(q('img'), null);
  assert.equal(q('canvas').hidden, false);
  fish.update(false, false);
  assert.equal(q('img'), null);
});

test('Fish menu offers only three controls, dismisses, and restores without a chat', async (t) => {
  const { load, q } = environment(t, '<main></main>');
  global.getComputedStyle = window.getComputedStyle;
  const { emit } = await load('core');
  (await load('companion')).initCompanion();
  emit('visibility', true);
  const mascot = q('.mascot'),
    menu = q('#fish-menu');
  assert.equal(q('.companion input, .companion form, .companion [role=dialog]'), null);
  assert.equal(menu.hidden, true);
  mascot.click();
  assert.equal(menu.hidden, false);
  assert.deepEqual(
    [...menu.querySelectorAll('.fish-controls button')].map((b) => b.textContent),
    ['摸摸头', '动作', '隐藏']
  );
  q('[data-action=tricks]').click();
  assert.equal(q('#fish-tricks').hidden, false);
  q('[data-trick=cat]').click();
  assert.equal(menu.hidden, true);
  mascot.click();
  q('[data-action=hide]').click();
  assert.ok(mascot.hidden && !q('.return-companion').hidden);
  q('.return-companion').click();
  assert.ok(!mascot.hidden && menu.hidden);
  mascot.click();
  emit('visibility', false);
  assert.ok(q('.companion').hidden && menu.hidden);
  await tick();
});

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

function environment(t, html) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jio-dom-'));
  fs.cpSync(path.join(__dirname, '../source/js'), folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  const dom = new JSDOM(html, { url: 'http://localhost:43918/' });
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
      if (visits === 3) return { ok: false, json: async () => ({ error: 'unavailable' }) };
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
  assert.equal(q('.steam-item strong').textContent, 'most played');
  q('.gallery-refresh').click();
  await tick();
  assert.equal(q('.steam-item'), null);
  assert.match(q('.gallery-empty').textContent, /未公开/);
  assert.equal(shows, 2);
});

test('Player keeps the same node, source, manual position, volume and pause through inline and dock changes', async (t) => {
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
    assert.equal(q('.sound-panel'), panel);
    assert.equal(q('audio'), audio);
    assert.equal(audio.volume, 0.25);
    assert.equal(audio.paused, false);
    assert.equal(audio.currentTime, 32);
    assert.match(audio.src, /a.mp3$/);
  }
  assert.equal(fetched, 1);
  q('.record').click();
  q('[data-action=next]').click();
  assert.match(audio.src, /b.mp3$/);
  q('[data-action=play]').click();
  assert.equal(audio.paused, true);
  emit('visibility', false);
  emit('visibility', true);
  assert.equal(q('.sound-panel').hidden, true);
  assert.equal(audio.paused, true);
});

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

test('Local mascot choices do not use a model and keep the draft and names through navigation', async (t) => {
  const { load, q } = environment(t, '<main></main>');
  const { emit } = await load('core');
  window.HTMLCanvasElement.prototype.getContext = () => ({});
  window.HTMLImageElement.prototype.decode = async () => {};
  global.Path2D = class {};
  global.getComputedStyle = window.getComputedStyle;
  let calls = 0;
  global.fetch = () => {
    calls++;
    throw Error('unexpected request');
  };
  const timer = global.setTimeout,
    timers = [];
  global.setTimeout = (fn, ms) => {
    const t = timer(fn, ms);
    timers.push(t);
    return t;
  };
  t.after(() => {
    global.setTimeout = timer;
    timers.forEach(clearTimeout);
  });
  (await load('companion')).initCompanion();
  emit('visibility', true);
  await tick();
  q('.mascot').click();
  const text = q('form input');
  const send = (value) => {
    text.value = value;
    q('form').dispatchEvent(new Event('submit', { cancelable: true }));
  };
  send('GPT 怎么写 CSS？');
  assert.ok(!q('.chat-choices').textContent.includes('叫她来对个质'));
  send(' 谁帮 Jio 改的博客？ ');
  assert.match(q('.chat-choices').textContent, /叫她来对个质/);
  q('.chat-choices button').click();
  await tick();
  assert.equal(q('.chat-person strong').textContent, 'GPT 龙娘');
  assert.equal(q('.chat-history img').alt, '大肥鱼');
  text.value = '保留我的草稿';
  emit('visibility', false);
  emit('visibility', true);
  q('.mascot').click();
  assert.equal(text.value, '保留我的草稿');
  q('.chat-choices button').click();
  await tick();
  assert.equal(q('.chat-person strong').textContent, '大肥鱼');
  assert.equal(calls, 0);
  q('[data-action=clear]').click();
  assert.equal(q('.chat-history').children.length, 1);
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
  assert.deepEqual(calls, ['/api/auth/me', '/api/pages/links', '/api/auth/login', '/api/pages/links']);
});

test('Vertical music rail and interrupted fades preserve the listener volume', async (t) => {
  const { load, q } = environment(t, '<meta name="jio-playlist" content="1"><main></main>');
  const { emit, reduced } = await load('core');
  reduced.matches = false;
  global.fetch = async () => ({ ok: true, json: async () => [{ title: 'Test', url: '/sample.mp3' }] });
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

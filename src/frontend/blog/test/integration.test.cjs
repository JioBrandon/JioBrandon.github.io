'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { load } = require('cheerio');
const { fixture } = require('./fixture.cjs');
const { setTimeout: delay } = require('node:timers/promises');
const { once } = require('node:events');

function inspect(f) {
  const base = path.join(f.blog, 'public');
  const html = (name) => load(fs.readFileSync(path.join(base, name, 'index.html')));
  return { base, html };
}

test('Fresh UTC build keeps public routes, article text, correct dates and local assets', (t) => {
  const f = fixture();
  t.after(f.clean);
  process.env.TZ = 'UTC';
  f.build();
  const { base, html } = inspect(f);
  const $ = html('');
  assert.equal($('.jio-bento-latest-item').length, 3);
  assert.equal($('.jio-featured-badge').text(), '置顶');
  assert.ok(!$('.jio-featured-excerpt').text().includes('&gt;'));
  assert.ok(!$('.index-excerpt').text().includes('12title:'));
  assert.equal($('.jio-bento-links h3').text(), '友链');
  assert.equal(html('links')('.resource-title + .links .card').length, 3);
  for (const d of ['17', '18']) {
    const article = html('2026/05/' + d + '/Agent-智能体初识');
    assert.ok(article('.post-content').text().length > 3000);
    assert.equal(article('.jio-breadcrumb').length, 1);
    assert.ok(!article('.markdown-body').text().includes('**'));
  }
  assert.match(
    $('.index-card')
      .filter((_, el) => $(el).text().includes('智能体初识'))
      .text(),
    /2026-05-18/
  );
  assert.ok(html('about')('[data-music-slot]').length);
  const profile = JSON.parse(fs.readFileSync(path.join(f.blog, 'source/_data/profile.json'), 'utf8'));
  const about = html('about');
  const skills = about('.tech-stack > span')
    .toArray()
    .map((el) => {
      assert.equal(about(el).children('img,svg,em').length, 1);
      return about(el).clone().children().remove().end().text();
    });
  assert.deepEqual(
    skills,
    profile.tech.map((t) => t.name)
  );
  assert.ok(fs.statSync(path.join(base, 'assets/jio/hero-960.webp')).size < 500 * 1024);
  assert.ok(fs.statSync(path.join(base, 'assets/jio/hero-2160.webp')).size < 1024 * 1024);
  const files = fs.readdirSync(base, { recursive: true }).filter((n) => n.endsWith('.html'));
  assert.ok(files.length >= 39);
  const missing = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(base, file), 'utf8');
    const page = load(source);
    assert.equal(page('script[src="/js/site.js"]').length, 1, file);
    assert.ok(!source.includes('STEAM_API_KEY'));
    page('a[href],img[src],script[src],link[href]').each((_, el) => {
      const ref = page(el).attr('href') || page(el).attr('src');
      if (!ref || ref.startsWith('#')) return;
      const url = new URL(ref, 'https://jiobrandon.github.io/' + file);
      if (url.origin !== 'https://jiobrandon.github.io') return;
      const target = path.join(
        base,
        decodeURIComponent(url.pathname),
        url.pathname.endsWith('/') ? 'index.html' : ''
      );
      if (!fs.existsSync(target)) missing.push([file, ref]);
    });
  }
  assert.deepEqual(missing, []);
});

test('A local preview picks up Steam key changes without overriding process settings', (t) => {
  for (const explicit of [false, true]) {
    const f = fixture();
    t.after(f.clean);
    if (explicit) process.env.STEAM_API_KEY = 'process-key';
    else delete process.env.STEAM_API_KEY;
    const file = path.join(f.blog, '.env');
    fs.writeFileSync(file, 'STEAM_API_KEY=first');
    let feed;
    require(path.join(f.backend, 'library.js')).register = (_, config) => {
      feed = config;
    };
    f.app();
    assert.equal(feed.key, explicit ? 'process-key' : 'first');
    fs.writeFileSync(file, 'STEAM_API_KEY=second');
    assert.equal(feed.key, explicit ? 'process-key' : 'second');
    fs.writeFileSync(file, '');
    assert.equal(feed.key, explicit ? 'process-key' : undefined);
  }
});

test('Isolated authoring: login, rebuild, profiles, posts, banner, friend links, delete and logout', async (t) => {
  const f = fixture();
  t.after(f.clean);
  f.build();
  const { base, html } = inspect(f);
  const server = f.app().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  let token;
  async function request(route, body, method = body ? 'POST' : 'GET', status = 200) {
    const headers = {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const r = await fetch(origin + '/api/' + route, { method, headers, body });
    assert.equal(r.status, status, route + ' returned ' + r.status);
    return r.json();
  }
  async function update(...args) {
    const { build } = await request(...args);
    assert.ok(build);
    for (let i = 0; i < 200; i++) {
      const job = await request('builds?id=' + build);
      if (job.status === 'queued' || job.status === 'building') {
        await delay(120);
        continue;
      }
      assert.equal(job.status, 'built', job.error);
      assert.equal(job.publish, false);
      return;
    }
    throw Error('build timed out');
  }
  await request('profile', null, 'GET', 401);
  await request('auth/login', { password: 'wrong' }, 'POST', 401);
  token = (await request('auth/login', { password: 'jio-demo' })).token;
  assert.ok((await request('auth/me')).loggedIn);
  const profile = await request('profile');
  profile.name = '测试作者';
  profile.tech.push({ name: 'Docker', icon: '' });
  profile.playlist = '12345';
  const tag = {
    name: '新增兴趣',
    description: '',
    icon: '',
    cover: '',
    color: '#316ad9',
    opacity: 50,
    kind: 'tag',
    target: '明日方舟',
  };
  profile.tags.push(tag);
  await update('profile', profile);
  assert.equal(html('')('.jio-bento-about-name').text(), profile.name);
  assert.ok(html('about')('.tech-stack').text().includes('Docker'));
  assert.equal(html('about')('.hobby').length, profile.tags.length);
  assert.equal(html('')('meta[name="jio-playlist"]').attr('content'), '12345');
  const post = 'posts/temporary-test.md';
  const body = '## 第二节\n\n临时测试。';
  await update(post, {
    body,
    create: true,
    frontMatter: { title: '测试文章', date: '2026-08-12 18:12:00', tags: ['明日方舟'], extra: 'keep' },
  });
  assert.equal(html('about')('.hobby').last().is('a'), true);
  await request(post, { body, create: true, frontMatter: { title: '测试文章' } }, 'POST', 409);
  await update('post-settings', {
    changes: [{ filename: 'temporary-test.md', sticky: 2, categories: ['分类', '示例'] }],
  });
  assert.equal(html('')('.jio-featured-title').text(), '测试文章');
  await update(post, { body, frontMatter: { title: '改标题', categories: [], tags: [] } });
  const edited = await request(post);
  assert.equal(edited.frontMatter.extra, 'keep');
  assert.deepEqual(edited.frontMatter.categories, []);
  assert.equal(html('about')('.hobby').last().is('a'), false);
  const old = await request('config/banner');
  const form = new FormData();
  form.set(
    'image',
    new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="56"><rect width="64" height="56"/></svg>',
      ],
      { type: 'image/svg+xml' }
    ),
    'icon.svg'
  );
  const asset = await request('upload', form);
  assert.match(asset.url, /\.webp$/);
  assert.deepEqual(await request('config/banner'), old);
  await update('config/banner', { page: 'all', url: asset.url });
  const banners = await request('config/banner');
  assert.ok(Object.values(banners).every((url) => url === asset.url));
  assert.ok(html('about')('#banner').attr('style').includes(asset.url));
  assert.ok(html('2026/05/18/Agent-智能体初识')('#banner').attr('style').includes('ai_agent.jpg'));
  const links = await request('config/links');
  await update('config/links', {
    items: [
      ...links,
      { title: '测试友链', link: 'https://example.org', intro: '站点介绍', avatar: asset.url },
    ],
  });
  assert.ok(html('')('.jio-bento-links').text().includes('测试友链'));
  assert.ok(!html('')('.jio-bento-links').text().includes('Fluid Blog'));
  const groups = html('links')('.row.links');
  assert.equal(groups.length, 2);
  assert.equal(groups.first().find('.link-title').text(), '测试友链');
  assert.equal(groups.last().prev().text(), '主题资源');
  assert.equal(groups.last().find('.card').length, 3);
  await update(post, null, 'DELETE');
  await request(post, null, 'GET', 404);
  assert.ok(!fs.existsSync(path.join(base, '2026/08/12/temporary-test/index.html')));
  assert.ok(!html('')('main').text().includes('改标题'));
  await request('auth/logout', {});
  assert.equal(fs.existsSync(path.join(f.root, '.git')), false);
});

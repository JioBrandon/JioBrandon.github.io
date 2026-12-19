'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('cheerio');
const { steam, bangumi, publicFeed, UpstreamError } = require('../../../backend/blog/library');
const { createQueue } = require('../../../backend/blog/builds');
const { render } = require('../source/js/profile-view');
const profile = require('../source/_data/profile.json');
const { validProfile, validLinks } = require('../lib/admin-validation');
const cfg = { steamId: '123', key: 'test-only', bangumiId: '456', site: 'https://example.org' };

test('Steam requests public library including free games and merges recent entries by ID', async () => {
  const methods = [];
  const steamDispatcher = {};
  const data = await steam(
    { ...cfg, steamDispatcher },
    null,
    async (url, _signal, _headers, dispatcher) => {
      assert.equal(dispatcher, steamDispatcher);
      const u = new URL(url);
      assert.equal(u.protocol, 'https:');
      assert.equal(u.hostname, 'api.steampowered.com');
      methods.push(u.pathname);
      if (u.pathname.includes('Owned')) {
        assert.equal(u.searchParams.get('include_played_free_games'), 'true');
        return {
          response: {
            games: [
              { appid: 4, name: 'a', playtime_forever: 50 },
              { appid: 5, name: 'b' },
            ],
          },
        };
      }
      return {
        response: {
          games: [
            { appid: 5, name: 'b', playtime_2weeks: 10 },
            { appid: 8, name: 'c' },
          ],
        },
      };
    }
  );
  assert.equal(methods.length, 2);
  assert.deepEqual(
    data.map((i) => i.id),
    [4, 5, 8]
  );
  assert.equal(data[1].recent, 10);
  assert.ok(!JSON.stringify(data).includes(cfg.key));
});

test('Steam retries a stalled read once but respects access errors, limits and cancellation', async (t) => {
  const controller = new AbortController();
  let calls = 0;
  const mock = t.mock.method(global, 'fetch', async (url, { signal }) => {
    if (++calls === 1) throw new DOMException('timeout', 'TimeoutError');
    assert.equal(signal, controller.signal);
    return Response.json({ response: { game_count: 0 } });
  });
  assert.deepEqual(await steam(cfg, controller.signal), []);
  assert.equal(calls, 2);
  for (const status of [401, 403, 429]) {
    mock.mock.mockImplementation(async () => new Response(null, { status }));
    await assert.rejects(steam(cfg, controller.signal), status === 429 ? /limited/ : /credentials/);
  }
  assert.equal(mock.mock.callCount(), 5);
  mock.mock.mockImplementation(async () => {
    controller.abort();
    throw new DOMException('timeout', 'TimeoutError');
  });
  await assert.rejects(steam(cfg, controller.signal), /timeout/);
  assert.equal(mock.mock.callCount(), 6);
});

test('Private, unavailable credentials, zero games and temporary failures are distinct', async () => {
  await assert.rejects(steam({ ...cfg, key: '' }), /not_configured/);
  await assert.rejects(
    steam(cfg, null, () => ({ response: {} })),
    /private/
  );
  assert.deepEqual(await steam(cfg, null, () => ({ response: { game_count: 0 } })), []);
  let mode = 'ok',
    now = 10;
  const feed = publicFeed(
    async () => {
      if (mode === 'ok') return [{ id: 1 }];
      throw new UpstreamError(mode);
    },
    () => now
  );
  await feed();
  mode = 'credentials';
  assert.deepEqual((await feed()).last.items, [{ id: 1 }]);
  mode = 'private';
  assert.equal((await feed()).last, null);
});

test('Bangumi groups mixed pages, ignores private, duplicate and paused entries', async () => {
  const offsets = [];
  const rows = [3, 3, 2, 2, 1, 1, 4, 5, 1].map((type, i) => ({
    subject_id: i + 1,
    type,
    subject: { name: 'demo', eps: 12, score: 8, date: i ? '2025-02-29' : '2024-02-29' },
    ep_status: 6,
    private: i === 8,
  }));
  rows.push(rows[0]);
  const data = await bangumi(cfg, null, async (url, _, headers) => {
    assert.match(headers['User-Agent'], /JioBrandon/);
    const params = new URL(url).searchParams;
    assert.equal(params.get('subject_type'), '2');
    assert.equal(params.get('limit'), '50');
    assert.equal(params.has('type'), false);
    const offset = Number(params.get('offset'));
    offsets.push(offset);
    return { total: rows.length, data: rows.slice(offset, offset + 4) };
  });
  assert.deepEqual(offsets, [0, 4, 8]);
  assert.deepEqual(
    data.map((i) => i.group),
    ['doing', 'doing', 'completed', 'completed', 'plan', 'plan']
  );
  assert.equal(data[0].score, 8);
  assert.equal(data[0].airDate, '2024-02-29');
  assert.equal(data[1].airDate, null);
  assert.equal(data[0].seen, 6);
  await assert.rejects(
    bangumi(cfg, null, () => ({ total: 3, data: [] })),
    /upstream/
  );
});
test('Concurrent visits share one in-flight request, never the previous success', async () => {
  let count = 0;
  const feed = publicFeed(async () => [++count]);
  const [a, b] = await Promise.all([feed(), feed()]);
  assert.equal(a, b);
  assert.deepEqual((await feed()).items, [2]);
});
test('Rate limiting preserves timestamp and respects retry time', async () => {
  let n = 0,
    now = 100;
  const feed = publicFeed(
    async () => {
      n++;
      if (n === 2) throw new UpstreamError('limited', 10);
      return [n];
    },
    () => now
  );
  const first = await feed();
  now++;
  assert.equal((await feed()).last, first);
  now = 101;
  assert.equal((await feed()).retryAt, 10101);
  assert.equal(n, 2);
  now = 10102;
  assert.deepEqual((await feed()).items, [3]);
});
test('Tag grid can grow and fall back to a non-link, unknown technologies remain visible', () => {
  for (const count of [2, 3, 4, 6]) {
    const p = structuredClone(profile);
    while (p.tags.length < count) p.tags.push({ ...p.tags[0], name: '新标签' + p.tags.length });
    p.tech.push({ name: 'ExampleAI', icon: '' });
    assert.ok(validProfile(p));
    const $ = load(render(p, { routes: { 'tag:Minecraft': '/tags/Minecraft/' }, icons: ['python'] }));
    assert.equal($('.hobby:not([hidden])').length, Math.min(4, count));
    assert.equal($('.hobby').length, count);
    assert.equal($('.hobby').eq(1).attr('href'), undefined);
    assert.equal($('.tech-stack span').last().find('em').text(), 'E');
    assert.equal($('[data-expand-tags]').length, Number(count > 4));
  }
  assert.ok(!validLinks([{ link: '', title: 'no URL' }]));
});
test('Build queue reports failure and supports retry without publishing in development', async () => {
  let n = 0;
  const q = createQueue('/tmp/mock/src/frontend/blog', {
    execute: async (cmd, args) => {
      assert.equal(cmd, process.execPath);
      assert.ok(args.includes('generate'));
      if (!n++) throw Error();
      return { stdout: '', stderr: '' };
    },
  });
  const id = q.enqueue(['post.md']);
  await q.done();
  assert.equal(q.find(id).status, 'build_failed');
  q.retry(id);
  await q.done();
  assert.equal(q.find(id).status, 'built');
  assert.equal(q.retry(id), null);
});
test('Production push retry reuses its commit, with scoped staging and no real Git commands', async () => {
  const calls = [];
  const q = createQueue('/mock/src/frontend/blog', {
    publish: true,
    execute: async (cmd, args) => {
      calls.push(args);
      if (args[0] === 'push' && calls.filter((a) => a[0] === 'push').length === 1)
        throw Error('offline');
      return {
        stdout: { branch: 'master', diff: 'changed', 'rev-parse': 'abc' }[args[0]] || '',
        stderr: '',
      };
    },
  });
  const id = q.enqueue(['/mock/src/frontend/blog/source/about/index.md']);
  await q.done();
  assert.equal(q.find(id).status, 'push_failed');
  assert.deepEqual(
    calls.find((a) => a[0] === 'add'),
    ['add', '--', 'src/frontend/blog/source/about/index.md']
  );
  q.retry(id);
  await q.done();
  assert.equal(q.find(id).status, 'pushed');
  assert.equal(calls.filter((a) => a[0] === 'commit').length, 1);
  assert.equal(calls.filter((a) => a.includes('generate')).length, 1);
});

test('Bangumi reads a short public collection in one request and keeps it on timeout', async () => {
  let calls = 0;
  const feed = publicFeed((signal) =>
    bangumi(cfg, signal, async () => {
      if (++calls > 1) throw new DOMException('timeout', 'TimeoutError');
      return {
        total: 1,
        data: [{ type: 3, subject_id: 1, subject: { name_cn: '示例', eps: 12 }, ep_status: 3 }],
      };
    })
  );
  const first = await feed();
  assert.equal(calls, 1);
  assert.equal(first.items[0].title, '示例');
  const failed = await feed();
  assert.equal(failed.error, 'timeout');
  assert.deepEqual(failed.last, first);
});

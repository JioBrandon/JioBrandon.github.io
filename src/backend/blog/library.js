'use strict';
const { game, anime } = require('../../frontend/blog/lib/library');

class UpstreamError extends Error {
  constructor(code, retry = 0) {
    super(code);
    this.retry = retry;
  }
}

async function json(url, signal, headers, dispatcher) {
  const response = await fetch(url, { signal, headers, dispatcher, redirect: 'error' });
  if (response.status === 401 || response.status === 403) throw new UpstreamError('credentials');
  if (response.status === 429) {
    const after = response.headers.get('retry-after');
    throw new UpstreamError(
      'limited',
      Math.max(1, Number(after) || Math.ceil((Date.parse(after) - Date.now()) / 1000) || 60)
    );
  }
  if (!response.ok) throw new UpstreamError('upstream');
  return response.json();
}

// Leave time for one retry within the feed's original deadline. Retry only
// transport failures on these read-only calls, never HTTP errors or rate limits.
async function steamJson(url, signal, headers, dispatcher) {
  const attempt = AbortSignal.timeout(4000);
  try {
    return await json(url, signal ? AbortSignal.any([signal, attempt]) : attempt, headers, dispatcher);
  } catch (err) {
    const transient = ['ECONNRESET', 'ETIMEDOUT', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT'];
    if (signal?.aborted || (err.name !== 'TimeoutError' && !transient.includes(err.cause?.code)))
      throw err;
    return json(url, signal, headers, dispatcher);
  }
}

async function steam({ steamId, key, steamDispatcher }, signal, request = steamJson) {
  if (!key) throw new UpstreamError('not_configured');
  const query = async (method, extra = {}) => {
    const params = new URLSearchParams({ steamid: steamId, key, format: 'json', ...extra });
    const data = await request(
      `https://api.steampowered.com/IPlayerService/${method}/v1/?${params}`,
      signal,
      undefined,
      steamDispatcher
    );
    if (!data.response || typeof data.response !== 'object') throw new UpstreamError('upstream');
    return data.response;
  };
  const owned = await query('GetOwnedGames', {
    include_appinfo: 'true',
    include_played_free_games: 'true',
  });
  if (owned.game_count === 0) return [];
  if (!Array.isArray(owned.games)) {
    // Steam hides the 'games' field when game details aren't public.
    throw new UpstreamError('private');
  }
  const games = new Map(owned.games.map((g) => [g.appid, g]));
  if (owned.games.some((g) => g.rtime_last_played == null)) {
    const recent = await query('GetRecentlyPlayedGames');
    for (const g of recent.games || []) games.set(g.appid, { ...games.get(g.appid), ...g });
  }
  return [...games.values()].map(game);
}

async function bangumi({ bangumiId, site, bangumiDispatcher }, signal, request = json) {
  const headers = { 'User-Agent': 'JioBrandon/self-blog/2.2 (Web) (' + site + ')' };
  const entries = new Map();
  // One paged collection, even when one of the three tabs is empty.
  const groups = new Map([
    [1, 'plan'],
    [2, 'completed'],
    [3, 'doing'],
  ]);
  const url = new URL('https://api.bgm.tv/v0/users/' + encodeURIComponent(bangumiId) + '/collections');
  url.searchParams.set('subject_type', '2');
  url.searchParams.set('limit', '50');
  let offset = 0;
  do {
    url.searchParams.set('offset', String(offset));
    const result = await request(url.href, signal, headers, bangumiDispatcher);
    if (!Array.isArray(result.data) || !Number.isSafeInteger(result.total) || result.total < 0)
      throw new UpstreamError('upstream');
    for (const row of result.data) {
      const group = groups.get(row.type);
      if (!group || row.private || !row.subject || !row.subject_id || entries.has(row.subject_id))
        continue;
      entries.set(row.subject_id, anime(row, group));
    }
    offset += result.data.length;
    if (offset >= result.total) break;
    if (!result.data.length) throw new UpstreamError('upstream');
  } while (true);
  return [...entries.values()];
}

// Coalesce concurrent visitors, never keep a success as the next request's response.
function publicFeed(load, now = Date.now) {
  let inFlight,
    last,
    retryAt = 0;
  return async () => {
    if (inFlight) return inFlight;
    if (now() < retryAt) return { error: 'limited', retryAt, last };
    inFlight = Promise.resolve()
      .then(async () => {
        try {
          const items = await load(AbortSignal.timeout(8000));
          last = { items, updated: now() };
          return last;
        } catch (err) {
          const error =
            err instanceof UpstreamError
              ? err.message
              : err.name === 'TimeoutError'
                ? 'timeout'
                : 'unavailable';
          if (error === 'private') last = null;
          if (error === 'limited') retryAt = now() + err.retry * 1000;
          return { error, retryAt, last };
        }
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
}

function register(app, config) {
  for (const [name, loader] of Object.entries({ steam, bangumi })) {
    const read = publicFeed((signal) => loader(config, signal));
    app.get('/api/public/' + name, async (req, res) => {
      const result = await read();
      res.set('Cache-Control', 'no-store');
      if (result.error === 'limited')
        res.set('Retry-After', String(Math.max(1, Math.ceil((result.retryAt - Date.now()) / 1000))));
      res.status(result.error ? (result.error === 'limited' ? 429 : 503) : 200).json(result);
    });
  }
}
module.exports = { register, steam, bangumi, publicFeed, UpstreamError };

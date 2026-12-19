// Do not pass credentials to the theme or the plugin's legacy HTTP updater.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
hexo.extend.console.register('sync-games', '通过 HTTPS 更新 Steam 离线快照', async function () {
  const { steam } = require('../../../backend/blog/library');
  require('dotenv').config({ path: path.join(this.base_dir, '.env'), quiet: true });
  const steamId = this.config.steam.steamId;
  const steamDispatcher = require('../lib/feed-proxy')(process.env.STEAM_PROXY);
  try {
    const games = await steam(
      { steamId, key: process.env.STEAM_API_KEY, steamDispatcher },
      AbortSignal.timeout(10000)
    );
    const snapshot = games.map((g) => ({
      appid: g.id,
      name: g.title,
      playtime_forever: g.minutes,
      rtime_last_played: g.last,
      playtime_2weeks: g.recent,
    }));
    fs.writeFileSync(
      path.join(this.source_dir, '_data', steamId + '.json'),
      JSON.stringify(snapshot, null, 2) + '\n'
    );
    this.log.info('Steam 快照已更新，共 %d 款游戏', snapshot.length);
  } catch {
    throw new Error('无法更新 Steam 快照，请核对密钥、游戏详情公开设置和网络连接');
  } finally {
    await steamDispatcher?.close();
  }
});

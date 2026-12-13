'use strict';

// The snapshots and the live API share a deliberately small public shape.
function game(g) {
  return {
    id: Number(g.appid),
    title: g.name,
    minutes: Number(g.playtime_forever || 0),
    last: Number(g.rtime_last_played || 0),
    recent: Number(g.playtime_2weeks || 0),
  };
}
function anime(item, group) {
  const subject = item.subject || item;
  const image =
    subject.images?.common ||
    subject.images?.large ||
    (item.image ? 'https://lain.bgm.tv/pic/cover/l' + item.image : '');
  return {
    id: Number(item.subject_id || subject.id),
    group,
    image,
    title: subject.name_cn || subject.name_local || subject.name || '未命名',
    score: subject.score || subject.rating?.score || null,
    episodes: subject.eps || null,
    seen: item.ep_status ?? null,
    updated: Date.parse(item.updated_at) || 0,
  };
}
module.exports = { game, anime };

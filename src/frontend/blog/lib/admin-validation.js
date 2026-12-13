'use strict';

const plain = (value) => typeof value === 'string' && value.length <= 2000;
const safePath = (s) =>
  plain(s) && (!s || /^(?:https?:\/\/[^\s/]|\/(?![\\/]))/i.test(s)) && !/[\x00-\x1f<>"'\\]/.test(s);
const fits = (list, valid) =>
  Array.isArray(list) && list.length <= 200 && list.every((item) => item && valid(item));
const name = (s) => plain(s) && !!s.trim() && !/[<>]/.test(s);
function validProfile(p) {
  return (
    p &&
    name(p.name) &&
    safePath(p.avatar) &&
    /^\d{1,25}$/.test(p.playlist) &&
    [p.intro, p.job, p.bio, p.mbti, p.sign].every(plain) &&
    fits(p.interests, plain) &&
    fits(
      p.socials,
      (s) =>
        name(s.label) && s.url && (safePath(s.url) || /^tencent:\/\/message\/\?[\w=&]+$/.test(s.url))
    ) &&
    fits(p.tech, (t) => name(t.name) && safePath(t.icon)) &&
    fits(
      p.tags,
      (t) =>
        name(t.name) &&
        plain(t.description) &&
        safePath(t.icon) &&
        safePath(t.cover) &&
        /^#[0-9a-f]{6}$/i.test(t.color) &&
        Number.isFinite(t.opacity) &&
        t.opacity >= 0 &&
        t.opacity <= 100 &&
        ['tag', 'category', 'external', 'none'].includes(t.kind) &&
        plain(t.target) &&
        (t.kind !== 'external' || (t.target && safePath(t.target)))
    )
  );
}
function validLinks(items) {
  return fits(
    items,
    (s) =>
      name(s.title) &&
      s.link &&
      safePath(s.link) &&
      safePath(s.avatar || s.image || '') &&
      plain(s.intro || '') &&
      !/[<>]/.test(s.intro || '')
  );
}
module.exports = { validProfile, validLinks, safePath };

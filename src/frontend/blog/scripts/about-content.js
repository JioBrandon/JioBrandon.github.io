'use strict';

const fs = require('node:fs');
const path = require('node:path');

hexo.extend.filter.register('before_generate', () => {
  const profile = JSON.parse(fs.readFileSync(path.join(hexo.source_dir, '_data/profile.json'), 'utf8'));
  const about = hexo.theme.config.about;
  const classes = { GitHub: 'github-fill', Bilibili: 'bilibili-fill', QQ: 'qq-fill' };
  Object.assign(about, {
    name: profile.name,
    intro: profile.intro,
    avatar: profile.avatar,
    icons: profile.socials.map((s) => ({
      class: 'iconfont icon-' + (classes[s.label] || 'link-fill'),
      link: s.url,
      tip: s.label,
    })),
  });
  hexo.theme.config.jioPlaylist = profile.playlist;
});

hexo.extend.filter.register('after_render:html', (html, data) => {
  if (data.path !== 'about/index.html') return html;
  return html.replace('<html ', '<html class="jio-about-page" ');
});

const icons = require('simple-icons');
const { render } = require('../source/js/profile-view');
const { game, anime } = require('../lib/library');
const catalog = Object.values(icons).filter((icon) => icon.slug && icon.path);
const common =
  'github bilibili tencentqq docker python pandas pytorch scikitlearn huggingface langchain mysql postgresql redis java openjdk openai gemini typescript javascript vuedotjs react nodedotjs fastapi go rust kubernetes django flask anaconda git cplusplus linux ubuntu tensorflow jupyter numpy springboot tailwindcss css3 html5 mongodb vite nuxt nextdotjs swift kotlin obsidian amazonwebservices notion'.split(
    ' '
  );
let context, snapshot;
hexo.extend.filter.register(
  'before_generate',
  function () {
    const profile = this.locals.get('data').profile;
    const wanted = new Set([
      ...common,
      ...profile.tech.map((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, '')),
    ]);
    const routes = {};
    for (const [name, model] of [
      ['tag', 'Tag'],
      ['category', 'Category'],
    ]) {
      for (const t of hexo.model(model).toArray()) {
        if (t.posts?.length) routes[name + ':' + t.name] = '/' + t.path;
      }
    }
    context = { routes, icons: catalog.filter((i) => wanted.has(i.slug)).map((i) => i.slug) };
    const data = this.locals.get('data');
    const shows = data['bangumi-gallery/bangumi'] || {};
    snapshot = {
      steam: (data[hexo.config.steam.steamId] || []).map(game),
      bangumi: ['doing', 'completed', 'plan'].flatMap((group) =>
        (shows[group] || []).map((row) => anime(row, group))
      ),
    };
  },
  80
);

hexo.extend.generator.register('jio-brands', () =>
  catalog
    .filter((i) => context.icons.includes(i.slug))
    .map((i) => ({
      path: 'brand/' + i.slug + '.svg',
      data:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#' +
        i.hex +
        '" d="' +
        i.path +
        '"/></svg>',
    }))
);

function json(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
hexo.extend.helper.register('profile_html', function () {
  return (
    render(this.site.data.profile, context) +
    '<script type="application/json" id="jio-context">' +
    json(context) +
    '</script>'
  );
});
function gallery(name, full = false) {
  const id = name === 'steam' ? 'about-steam' : 'about-anime';
  return (
    '<section class="profile-panel" id="' +
    id +
    '" data-gallery="' +
    name +
    '" ' +
    (full ? 'data-full' : '') +
    '>' +
    '<script type="application/json">' +
    json(snapshot[name]) +
    '</script></section>'
  );
}
hexo.extend.helper.register('jio_gallery', (name) => gallery(name));

// Keep the two historical URLs, but share the responsive renderer and lifecycle
// with About. The plugins' inline global variables cannot survive repeated visits.
hexo.extend.filter.register(
  'before_generate',
  function () {
    for (const [generator, kind, url, title] of [
      ['steamgames', 'steam', 'steamgames/index.html', 'Steam 游戏库'],
      ['bangumi-gallery', 'bangumi', 'bangumi.html', '追番列表'],
    ]) {
      hexo.extend.generator.register(generator, () => ({
        path: url,
        layout: ['page'],
        data: { title, content: gallery(kind, true), banner_img_height: 38 },
      }));
    }
  },
  90
);

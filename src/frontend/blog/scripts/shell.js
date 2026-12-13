'use strict';

// Fluid still renders each URL independently. These small overrides keep the
// player, navigation and search modal alive when the current view changes.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const vendors = {
  'bootstrap.min.css': 'bootstrap/dist/css/bootstrap.min.css',
  'bootstrap.bundle.min.js': 'bootstrap/dist/js/bootstrap.bundle.min.js',
  'jquery.min.js': 'jquery/dist/jquery.min.js',
  'github-markdown.css': 'github-markdown-css/github-markdown.css',
  'tocbot.min.js': 'tocbot/dist/tocbot.min.js',
  'purify.min.js': 'dompurify/dist/purify.min.js',
  'marked.js': 'marked/lib/marked.umd.js',
};

hexo.extend.filter.register('before_generate', () => {
  if (process.env.JIO_PUBLIC_API)
    hexo.config.public_api = process.env.JIO_PUBLIC_API.replace(/\/+$/, '');
  const views = { '_partials/scripts': 'scripts', '_partials/css': 'styles', about: 'about' };
  for (const [view, file] of Object.entries(views)) {
    const src = path.join(hexo.base_dir, 'views', file + '.ejs');
    if (fs.existsSync(src)) hexo.theme.setView(view + '.ejs', fs.readFileSync(src, 'utf8'));
  }
});

hexo.extend.generator.register('jio-vendor', () =>
  Object.entries(vendors).map(([file, entry]) => ({
    path: 'vendor/' + file,
    data: () => fs.createReadStream(path.join(hexo.base_dir, 'node_modules', entry)),
  }))
);

const defaultImage = '/assets/upload-1779293926748-a021fe77.jpg';
hexo.extend.generator.register('jio-banner', async () => {
  const source = path.join(hexo.source_dir, defaultImage);
  if (!fs.existsSync(source)) return [];
  return Promise.all(
    [960, 2160].map(async (width) => ({
      path: 'assets/jio/hero-' + width + '.webp',
      data: await sharp(source).resize({ width }).webp({ quality: 83 }).toBuffer(),
    }))
  );
});
hexo.extend.filter.register(
  'after_render:html',
  (html, data) => {
    if (!data.path?.endsWith('.html')) return html;
    // Match a single asset reference, never a whole rendered theme block.
    return html.replace("background: url('" + defaultImage + "')", 'background: var(--jio-hero)');
  },
  60
);

// Older UTC builds published this post one day early. Serve the same complete
// document there so direct visits, readers and same-document navigation work.
hexo.extend.generator.register('jio-old-agent', function (locals) {
  const post = locals.posts.findOne({ source: '_posts/Agent-智能体初识.md' });
  if (post && !post.path.includes('05/17/')) {
    return { path: '2026/05/17/Agent-智能体初识/index.html', data: post, layout: ['post'] };
  }
});

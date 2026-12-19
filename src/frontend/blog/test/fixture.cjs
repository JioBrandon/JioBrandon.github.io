'use strict';
// A real Hexo + Express copy with no .git, credentials, external API calls,
// checkout writes or publish capability. Start with npm run preview:test.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { execFileSync } = require('node:child_process');
const bcrypt = require('bcryptjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jio-preview-'));
  const from = path.resolve(__dirname, '..');
  const blog = path.join(root, 'src/frontend/blog');
  const backend = path.join(root, 'src/backend/blog');
  fs.mkdirSync(blog, { recursive: true });
  fs.mkdirSync(backend, { recursive: true });
  for (const dir of [
    'views',
    'source',
    'scripts',
    'lib',
    'scaffolds',
    'package.json',
    '_config.yml',
    '_config.fluid.yml',
  ]) {
    fs.cpSync(path.join(from, dir), path.join(blog, dir), { recursive: true });
  }
  fs.symlinkSync(path.join(from, 'node_modules'), path.join(blog, 'node_modules'), 'dir');
  for (const file of ['server.js', 'library.js', 'builds.js']) {
    fs.copyFileSync(path.join(from, '../../backend/blog', file), path.join(backend, file));
  }
  const files = { root, blog, backend };
  Object.assign(process.env, {
    NODE_ENV: 'test',
    BLOG_AUTO_PUSH: 'false',
    ADMIN_PASSWORD_HASH: bcrypt.hashSync('jio-demo', 4),
    STEAM_API_KEY: '',
    JIO_PUBLIC_API: '',
    JWT_SECRET: require('crypto').randomBytes(32).toString('hex'),
  });
  const library = require(path.join(backend, 'library.js'));
  const { publicFeed } = library;
  library.register = (app) => {
    for (const source of ['steam', 'bangumi']) {
      let count = 0;
      const feed = publicFeed(async () => {
        count++;
        return source === 'steam'
          ? [
              {
                id: 1687950,
                title: 'Persona 5 Royal',
                minutes: 10,
                last: 1700000000 + count,
                recent: 10,
              },
              { id: 1091500, title: 'Cyberpunk 2077', minutes: 200, last: 1660000000 },
            ]
          : [
              {
                id: 328609,
                title: '孤独摇滚！',
                group: 'doing',
                episodes: 12,
                seen: count % 12,
                score: 8.4,
                image: '/assets/avatar.jpg',
              },
            ];
      });
      app.get('/api/public/' + source, async (req, res) => res.json(await feed()));
    }
  };
  files.build = () =>
    execFileSync(process.execPath, ['node_modules/hexo/bin/hexo', 'generate', '--force', '--bail'], {
      cwd: blog,
      stdio: 'pipe',
    });
  files.app = () => require(path.join(backend, 'server.js'));
  files.clean = () => fs.rmSync(root, { recursive: true, force: true });
  return files;
}
if (require.main === module) {
  const f = fixture();
  f.build();
  const server = f
    .app()
    .listen(43918, '127.0.0.1', () => console.log('Isolated test at http://127.0.0.1:43918/links/'));
  for (const sig of ['SIGTERM', 'SIGINT'])
    process.once(sig, () =>
      server.close(() => {
        f.clean();
        process.exit(0);
      })
    );
}
module.exports = { fixture };

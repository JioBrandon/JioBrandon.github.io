/**
 * Blog Admin Server
 * 轻量级 Express 后端，提供管理员认证、内容管理和图片上传功能
 *
 * 启动方式：
 * - 开发: npx hexo server (localhost:4000) + node src/backend/blog/server.js (localhost:3000)
 * - 生产: node src/backend/blog/server.js (localhost:3000 同时提供 API 和静态文件)
 */

'use strict';

const path = require('path');

// 博客根目录：server.js 在 src/backend/blog/ 下，博客根目录在 src/frontend/blog/
const BLOG_DIR = path.resolve(__dirname, '..', '..', 'frontend', 'blog');

// 将博客的 node_modules 加入模块搜索路径（跨平台，无需 NODE_PATH 环境变量）
const blogNodeModules = path.join(BLOG_DIR, 'node_modules');
if (!module.paths.includes(blogNodeModules)) {
  module.paths.unshift(blogNodeModules);
}

const dotenv = require('dotenv');
const envFile = path.join(BLOG_DIR, '.env');
const inheritedSteamKey = process.env.STEAM_API_KEY;
dotenv.config({ path: envFile, quiet: true });

const express = require('express');
const multer = require('multer');
const yaml = require('js-yaml');
const fs = require('fs');
const crypto = require('crypto');
const { SignJWT, jwtVerify } = require('jose');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const { createQueue } = require('./builds');
const {
  validProfile,
  validLinks,
  safePath: validAsset,
} = require('../../frontend/blog/lib/admin-validation');
const PROFILE = path.join(BLOG_DIR, 'source/_data/profile.json');

// ============================================
// 配置
// ============================================
const PORT = parseInt(process.env.ADMIN_PORT || '3000', 10);
const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex')
);
const JWT_EXPIRES = '24h';
const PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || '';

const SOURCE_DIR = path.join(BLOG_DIR, 'source');
const POSTS_DIR = path.join(SOURCE_DIR, '_posts');
const ASSETS_DIR = path.join(SOURCE_DIR, 'assets');
const ABOUT_FILE = path.join(SOURCE_DIR, 'about', 'index.md');

const CATEGORIES_FILE = path.join(SOURCE_DIR, 'categories', 'index.md');
const LINKS_FILE = path.join(SOURCE_DIR, 'links', 'index.md');
const CONFIG_FILE = path.join(BLOG_DIR, '_config.fluid.yml');
const PUBLIC_DIR = path.join(BLOG_DIR, 'public');
const DATA_DIR = path.join(__dirname, 'data');

// 确保必要目录存在
[ASSETS_DIR, POSTS_DIR, DATA_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ============================================
// JWT 工具函数
// ============================================
async function signToken() {
  return new SignJWT({ role: 'admin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRES)
    .sign(JWT_SECRET);
}

async function verifyToken(token) {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return payload;
  } catch {
    return null;
  }
}

// ============================================
// 认证中间件
// ============================================
async function authMiddleware(req, res, next) {
  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  }
  if (!token && req.cookies) {
    token = req.cookies.admin_token;
  }

  if (!token) {
    return res.status(401).json({ error: '未登录' });
  }

  const payload = await verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: '登录已过期' });
  }
  next();
}

// ============================================
// Markdown Front-matter 工具
// ============================================
function parseFrontMatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontMatter: {}, body: raw, yaml: '' };
  }
  try {
    const parsed = yaml.load(match[1]) || {};
    return { frontMatter: parsed, body: match[2], yaml: match[1] };
  } catch {
    return { frontMatter: {}, body: raw, yaml: match[1] };
  }
}

function serializeFrontMatter(frontMatter, body) {
  const yamlStr = yaml.dump(frontMatter, { lineWidth: -1 }).trim();
  return `---\n${yamlStr}\n---\n${body || ''}`;
}

// ============================================
// Production publishing is never enabled by a local dev/test invocation.
const builds = createQueue(BLOG_DIR, {
  publish: process.env.NODE_ENV === 'production' && process.env.BLOG_AUTO_PUSH === 'true',
});

function saveResult(res, files, result = {}) {
  const affected = [...files];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const [url] of content.matchAll(
      /\/assets\/upload-\d+-[a-f0-9]+\.(?:png|jpg|jpeg|webp|gif)/gi
    )) {
      const asset = path.join(SOURCE_DIR, url);
      if (fs.existsSync(asset)) affected.push(asset);
    }
  }
  const build = builds.enqueue(affected);
  res.json({ ...result, success: true, build });
}

function safePath(base, filename) {
  if (typeof filename !== 'string' || !/^[^/\\\0]+\.md$/i.test(filename)) throw Error('路径越权');
  const target = path.resolve(base, filename);
  if (
    path.dirname(target) !== path.resolve(base) ||
    (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink())
  )
    throw Error('路径越权');
  return target;
}

// ============================================

// Express 应用初始化
// ============================================
const app = express();

app.use(express.json({ limit: '5mb' }));

// 简易 cookie 解析
app.use((req, res, next) => {
  req.cookies = {};
  const header = req.headers.cookie;
  if (header) {
    header.split(';').forEach((c) => {
      const parts = c.trim().split('=');
      if (parts.length >= 2) {
        req.cookies[parts[0].trim()] = decodeURIComponent(parts.slice(1).join('='));
      }
    });
  }
  next();
});

// CORS — 仅允许博客域名和本地开发环境
const ALLOWED_ORIGINS = [
  'https://jiobrandon.github.io',
  'http://localhost:4000',
  'http://localhost:3000',
  'http://127.0.0.1:4000',
  'http://127.0.0.1:3000',
  // 服务器直连（部署后管理面板访问）
  'http://42.193.153.160:3000',
  'http://42.193.153.160',
];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
  }
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

const feedProxy = require('../../frontend/blog/lib/feed-proxy');
const siteConfig = yaml.load(fs.readFileSync(path.join(BLOG_DIR, '_config.yml'), 'utf8'));
require('./library').register(app, {
  site: siteConfig.url,
  steamId: siteConfig.steam.steamId,
  // A running local preview should pick up a rotated key on the next refresh.
  // Never override an explicit process setting or reconfigure the rest of the app.
  get key() {
    if (process.env.NODE_ENV === 'production' || inheritedSteamKey !== undefined)
      return process.env.STEAM_API_KEY;
    return dotenv.config({ path: envFile, processEnv: {}, quiet: true }).parsed?.STEAM_API_KEY;
  },
  bangumiId: siteConfig.bangumi_gallery.user_id,
  steamDispatcher: feedProxy(process.env.STEAM_PROXY),
  bangumiDispatcher: feedProxy(process.env.BANGUMI_PROXY),
});

// Multer 配置（图片上传）
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

// ============================================

// 登录速率限制（简单内存实现，无需额外依赖）
// ============================================
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 分钟窗口
const LOGIN_MAX_ATTEMPTS = 10; // 最多 10 次尝试
const loginAttempts = new Map(); // IP → { count, resetAt }

// 定期清理过期记录，防止内存泄漏
setInterval(
  () => {
    const now = Date.now();
    for (const [ip, record] of loginAttempts) {
      if (now > record.resetAt) loginAttempts.delete(ip);
    }
  },
  5 * 60 * 1000
).unref();

function loginRateLimiter(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let record = loginAttempts.get(ip);

  if (!record || now > record.resetAt) {
    record = { count: 0, resetAt: now + LOGIN_WINDOW_MS };
    loginAttempts.set(ip, record);
  }

  record.count++;

  if (record.count > LOGIN_MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((record.resetAt - now) / 1000 / 60);
    return res.status(429).json({
      error: `登录尝试过于频繁，请 ${retryAfter} 分钟后重试`,
    });
  }

  next();
}

// ============================================
// API 路由
// ============================================

// --- 认证 ---
app.post('/api/auth/login', loginRateLimiter, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ error: '请输入密码' });
    }
    if (!PASSWORD_HASH) {
      return res.status(500).json({ error: '服务器未配置管理员密码' });
    }
    const valid = await bcrypt.compare(password, PASSWORD_HASH);
    if (!valid) {
      return res.status(401).json({ error: '密码错误' });
    }
    const token = await signToken();
    res.cookie('admin_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    });
    res.json({ token });
  } catch (err) {
    console.error('[login]', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json({ loggedIn: true, role: 'admin' });
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('admin_token');
  res.json({ success: true });
});
app.get('/api/builds', authMiddleware, (req, res) => res.json(builds.find(req.query.id)));
app.post('/api/builds/:id/retry', authMiddleware, (req, res) => {
  const build = builds.retry(req.params.id);
  if (!build) return res.status(409).json({ error: '当前任务无需重试' });
  res.json({ build });
});
app.get('/api/profile', authMiddleware, (req, res) =>
  res.json(JSON.parse(fs.readFileSync(PROFILE, 'utf8')))
);
app.post('/api/profile', authMiddleware, (req, res) => {
  if (!validProfile(req.body))
    return res.status(400).json({ error: '请检查名称、图片、链接及歌单 ID。' });
  fs.writeFileSync(PROFILE, JSON.stringify(req.body, null, 2) + '\n');
  saveResult(res, [PROFILE]);
});

// --- 文章管理 ---

app.get('/api/posts', authMiddleware, (req, res) => {
  try {
    const files = fs
      .readdirSync(POSTS_DIR)
      .filter((f) => f.endsWith('.md'))
      .map((f) => {
        const filePath = path.join(POSTS_DIR, f);
        const raw = fs.readFileSync(filePath, 'utf-8');
        const { frontMatter } = parseFrontMatter(raw);
        const stat = fs.statSync(filePath);
        return {
          filename: f,
          title: frontMatter.title || f,
          sticky: Number(frontMatter.sticky || frontMatter.top || 0),
          date: frontMatter.date ? new Date(frontMatter.date).toISOString() : stat.mtime.toISOString(),
          categories: frontMatter.categories || [],
          tags: frontMatter.tags || [],
          index_img: frontMatter.index_img || null,
        };
      })
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(files);
  } catch (err) {
    console.error('[posts list]', err);
    res.status(500).json({ error: '读取文章列表失败' });
  }
});

app.get('/api/posts/:filename', authMiddleware, (req, res) => {
  try {
    const filePath = safePath(POSTS_DIR, req.params.filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: '文章不存在' });
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const { frontMatter, body, yaml: yamlStr } = parseFrontMatter(raw);
    res.json({
      filename: path.basename(filePath),
      frontMatter,
      yaml: yamlStr,
      body,
      raw,
    });
  } catch (err) {
    if (err.message === '路径越权') return res.status(403).json({ error: '禁止访问' });
    console.error('[posts get]', err);
    res.status(500).json({ error: '读取文章失败' });
  }
});

app.post('/api/posts/:filename', authMiddleware, (req, res) => {
  try {
    const filename = req.params.filename;
    const filePath = safePath(POSTS_DIR, filename);
    const { frontMatter, body } = req.body;

    if (typeof body !== 'string' || !frontMatter || !frontMatter.title?.trim()) {
      return res.status(400).json({ error: '缺少文章内容' });
    }

    if (req.body.create && fs.existsSync(filePath))
      return res.status(409).json({ error: '同名文章已存在' });
    if (![frontMatter.index_img, frontMatter.banner_img].every((v) => v == null || validAsset(v)))
      return res.status(400).json({ error: '图片地址无效' });
    let finalFm = frontMatter || {};
    if (fs.existsSync(filePath)) {
      const existing = parseFrontMatter(fs.readFileSync(filePath, 'utf-8'));
      finalFm = { ...existing.frontMatter, ...frontMatter };
    }

    // 移除值为 null 或空字符串的字段，允许前端显式清空字段（如 index_img）
    for (const key of Object.keys(finalFm)) {
      if (finalFm[key] === null || finalFm[key] === '') {
        delete finalFm[key];
      }
    }

    const content = serializeFrontMatter(finalFm, body);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`[posts] 已保存: ${filename}`);
    saveResult(res, [filePath], { filename: path.basename(filePath) });
  } catch (err) {
    if (err.message === '路径越权') return res.status(403).json({ error: '禁止访问' });
    console.error('[posts save]', err);
    res.status(500).json({ error: '保存文章失败' });
  }
});

app.delete('/api/posts/:filename', authMiddleware, (req, res) => {
  try {
    const filePath = safePath(POSTS_DIR, req.params.filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: '文章不存在' });
    }
    fs.unlinkSync(filePath);
    console.log(`[posts] 已删除: ${req.params.filename}`);
    saveResult(res, [filePath]);
  } catch (err) {
    if (err.message === '路径越权') return res.status(403).json({ error: '禁止访问' });
    console.error('[posts delete]', err);
    res.status(500).json({ error: '删除文章失败' });
  }
});

// --- 页面管理（关于页） ---

app.get('/api/pages/about', authMiddleware, (req, res) => {
  try {
    if (!fs.existsSync(ABOUT_FILE)) {
      return res.status(404).json({ error: '关于页面不存在' });
    }
    const raw = fs.readFileSync(ABOUT_FILE, 'utf-8');
    const { frontMatter, body, yaml: yamlStr } = parseFrontMatter(raw);
    res.json({ frontMatter, yaml: yamlStr, body, raw });
  } catch (err) {
    console.error('[about get]', err);
    res.status(500).json({ error: '读取关于页面失败' });
  }
});

app.post('/api/pages/about', authMiddleware, (req, res) => {
  try {
    const { frontMatter, body } = req.body;
    if (typeof body !== 'string') {
      return res.status(400).json({ error: '缺少页面内容' });
    }
    let finalFm = frontMatter || {};
    if (fs.existsSync(ABOUT_FILE)) {
      const existing = parseFrontMatter(fs.readFileSync(ABOUT_FILE, 'utf-8'));
      finalFm = { ...existing.frontMatter, ...frontMatter };
    }
    const content = serializeFrontMatter(finalFm, body);
    fs.writeFileSync(ABOUT_FILE, content, 'utf-8');
    console.log('[about] 已保存');
    saveResult(res, [ABOUT_FILE]);
  } catch (err) {
    console.error('[about save]', err);
    res.status(500).json({ error: '保存关于页面失败' });
  }
});

// --- 分类页面管理 ---

app.get('/api/pages/categories', authMiddleware, (req, res) => {
  try {
    if (!fs.existsSync(CATEGORIES_FILE)) {
      return res.status(404).json({ error: '分类页面不存在' });
    }
    const raw = fs.readFileSync(CATEGORIES_FILE, 'utf-8');
    const { frontMatter, body, yaml: yamlStr } = parseFrontMatter(raw);
    res.json({ frontMatter, yaml: yamlStr, body, raw });
  } catch (err) {
    console.error('[categories get]', err);
    res.status(500).json({ error: '读取分类页面失败' });
  }
});

app.post('/api/pages/categories', authMiddleware, (req, res) => {
  try {
    const { frontMatter, body } = req.body;
    if (typeof body !== 'string') {
      return res.status(400).json({ error: '缺少页面内容' });
    }
    let finalFm = frontMatter || {};
    if (fs.existsSync(CATEGORIES_FILE)) {
      const existing = parseFrontMatter(fs.readFileSync(CATEGORIES_FILE, 'utf-8'));
      finalFm = { ...existing.frontMatter, ...frontMatter };
    }
    const content = serializeFrontMatter(finalFm, body);
    fs.writeFileSync(CATEGORIES_FILE, content, 'utf-8');
    console.log('[categories] 已保存');
    saveResult(res, [CATEGORIES_FILE]);
  } catch (err) {
    console.error('[categories save]', err);
    res.status(500).json({ error: '保存分类页面失败' });
  }
});

// --- 友链页面管理 ---

app.get('/api/pages/links', authMiddleware, (req, res) => {
  try {
    if (!fs.existsSync(LINKS_FILE)) {
      return res.status(404).json({ error: '友链页面不存在' });
    }
    const raw = fs.readFileSync(LINKS_FILE, 'utf-8');
    const { frontMatter, body, yaml: yamlStr } = parseFrontMatter(raw);
    res.json({ frontMatter, yaml: yamlStr, body, raw });
  } catch (err) {
    console.error('[links get]', err);
    res.status(500).json({ error: '读取友链页面失败' });
  }
});

app.post('/api/pages/links', authMiddleware, (req, res) => {
  try {
    const { frontMatter, body } = req.body;
    if (typeof body !== 'string') {
      return res.status(400).json({ error: '缺少页面内容' });
    }
    let finalFm = frontMatter || {};
    if (fs.existsSync(LINKS_FILE)) {
      const existing = parseFrontMatter(fs.readFileSync(LINKS_FILE, 'utf-8'));
      finalFm = { ...existing.frontMatter, ...frontMatter };
    }
    const content = serializeFrontMatter(finalFm, body);
    fs.writeFileSync(LINKS_FILE, content, 'utf-8');
    console.log('[links] 已保存');
    saveResult(res, [LINKS_FILE]);
  } catch (err) {
    console.error('[links save]', err);
    res.status(500).json({ error: '保存友链页面失败' });
  }
});

// --- 友链配置管理（_config.fluid.yml 中 links.items） ---

app.get('/api/config/links', authMiddleware, (req, res) => {
  try {
    const config = yaml.load(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    const items = config.links && config.links.items ? config.links.items : [];
    res.json(items);
  } catch (err) {
    console.error('[links config get]', err);
    res.status(500).json({ error: '读取友链配置失败' });
  }
});

app.post('/api/config/links', authMiddleware, (req, res) => {
  try {
    const { items } = req.body;
    if (!validLinks(items)) {
      return res.status(400).json({ error: '请检查友链名称、介绍、网址和头像地址' });
    }

    const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
    const config = yaml.load(raw);
    if (!config.links) config.links = {};
    config.links.items = items;

    const newYaml = yaml.dump(config, { lineWidth: -1, quotingType: '"' });
    fs.writeFileSync(CONFIG_FILE, newYaml, 'utf-8');
    console.log('[links config] 已保存 ' + items.length + ' 个友链');
    saveResult(res, [CONFIG_FILE], { items });
  } catch (err) {
    console.error('[links config save]', err);
    res.status(500).json({ error: '保存友链配置失败' });
  }
});

// --- 背景图配置 ---

app.get('/api/config/banner', authMiddleware, (req, res) => {
  try {
    const config = yaml.load(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    const banners = {};
    if (config.index) banners.index = config.index.banner_img || '';
    if (config.post) banners.post = config.post.banner_img || '';
    if (config.about) banners.about = config.about.banner_img || '';
    if (config.category) banners.category = config.category.banner_img || '';
    if (config.tag) banners.tag = config.tag.banner_img || '';
    if (config.archive) banners.archive = config.archive.banner_img || '';
    if (config.page) banners.page = config.page.banner_img || '';
    if (config.links) banners.links = config.links.banner_img || '';
    res.json(banners);
  } catch (err) {
    console.error('[banner get]', err);
    res.status(500).json({ error: '读取背景图配置失败' });
  }
});

app.post('/api/config/banner', authMiddleware, (req, res) => {
  const { page, url } = req.body;
  const keys = ['index', 'about', 'post', 'category', 'tag', 'archive', 'page', 'links'];
  if (!url || !validAsset(url) || !(page === 'all' || keys.includes(page))) {
    return res.status(400).json({ error: '请选择有效的背景图和页面' });
  }
  const config = yaml.load(fs.readFileSync(CONFIG_FILE, 'utf8'));
  for (const key of page === 'all' ? keys : [page]) config[key] = { ...config[key], banner_img: url };
  fs.writeFileSync(CONFIG_FILE, yaml.dump(config, { lineWidth: -1, quotingType: '"' }));
  saveResult(res, [CONFIG_FILE], { page, url });
});

app.post('/api/upload', authMiddleware, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择图片' });
  try {
    // Always rasterize uploads. SVG source and arbitrary extensions are not served.
    const image = sharp(req.file.buffer, { limitInputPixels: 25000000, failOn: 'error' });
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp', 'gif', 'svg'].includes(format)) throw Error();
    const filename = 'upload-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex') + '.webp';
    const width = req.body.kind === 'icon' ? 256 : 2160;
    await image
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 86 })
      .toFile(path.join(ASSETS_DIR, filename));
    res.json({ success: true, url: '/assets/' + filename, filename });
  } catch {
    res.status(400).json({ error: '图片无法识别或像素过大' });
  }
});

app.post('/api/post-settings', authMiddleware, (req, res) => {
  const { changes } = req.body;
  if (!Array.isArray(changes) || !changes.length) return res.status(400).json({ error: '没有修改' });
  const files = changes.map(({ filename, categories, sticky }) => {
    const file = safePath(POSTS_DIR, filename);
    const { frontMatter, body } = parseFrontMatter(fs.readFileSync(file, 'utf8'));
    if (categories !== undefined) frontMatter.categories = categories;
    if (sticky !== undefined) {
      frontMatter.sticky = sticky;
      delete frontMatter.top;
    }
    return { file, content: serializeFrontMatter(frontMatter, body) };
  });
  for (const { file, content } of files) fs.writeFileSync(file, content);
  saveResult(
    res,
    files.map((x) => x.file)
  );
});

// --- 健康检查 ---
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// ============================================
// 静态文件托管
// ============================================
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API 不存在' });
  }
  res.status(404).send('<h1>404 - Page Not Found</h1>');
});

// ============================================
// 启动
// ============================================
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError)
    return res.status(400).json({ error: '请选择不超过 5MB 的图片' });
  res.status(500).json({ error: '操作未完成，请检查输入和服务端状态。' });
});
module.exports = app;
if (require.main === module)
  app.listen(
    PORT,
    process.env.ADMIN_HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
    () => {
      console.log(`\n  Blog Admin Server`);
      console.log(`  API:    http://localhost:${PORT}/api`);
      console.log(`  Static: http://localhost:${PORT}/\n`);

      if (!PASSWORD_HASH) {
        console.warn('  [!] 警告: 未设置 ADMIN_PASSWORD_HASH 环境变量！');
        console.warn('  [!] 运行 "npm run init-password" 初始化密码\n');
      }
    }
  );

/**
 * v2.1 首页 Bento 区域注入脚本
 *
 * 方案 B：Banner 首屏（100vh）+ Bento 首页区域（100vh）+ 完整文章列表
 *
 * Bento 区域包含 6 个格子：
 * - 精选文章：管理员手动置顶（sticky > 0）的第一篇，未设置置顶则 fallback 最新一篇
 * - 关于我：头像、昵称、简介、社交链接
 * - 最新文章 3 篇：按日期倒序，可包含精选文章
 * - 热门标签：按标签下文章数量倒序
 * - 友链：取 _config.fluid.yml 中 links.items 前 6 个
 * - 文章分类：按文章数量倒序展示分类列表
 *
 * 仅在首页第一页（index.html）注入；分页页面不注入。
 */
const symbols = {
  pin: 'M7 3h10l-1 8 3 4H5l3-4-1-8M12 15v6',
  article: 'M5 3h11l3 3v15H5zM15 3v5h4M8 12h8M8 16h6',
  tag: 'M3 4h9l10 10-8 8L3 11zM8 8h.6',
  link: 'M9 15l6-6M7 12l-2 2a4 4 0 0 0 6 6l3-3M17 12l2-2a4 4 0 1 0-6-6l-3 3',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2z',
  folder: 'M3 6Q3 4 5 4h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2z',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  date: 'M3 6h18v15H3zM3 10h18M8 3v5M16 3v5',
  out: 'M6 18 18 6M7 6h11v11',
  stack: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
};
const glyph = (key) =>
  '<svg class="home-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  symbols[key] +
  '"/></svg>';
const { load } = require('cheerio');
const isThemeResource = (item) =>
  /^(?:https:\/\/hexo\.fluid-dev\.com|https:\/\/github\.com\/fluid-dev)(?:\/|$)/.test(item.link);
hexo.extend.filter.register('after_render:html', function (html, data) {
  if (!data.path || data.path !== 'index.html') return html;

  var theme = hexo.theme.config;
  var config = hexo.config;
  var urlFor = hexo.extend.helper.get('url_for').bind(hexo);

  // 首页 html 增加标识类，供 CSS 针对性设置首页布局（如文章列表与 Bento 对齐）
  html = html.replace(/<html /, '<html class="jio-home-page" ');

  var bentoHtml = buildBento();

  // 将 Bento 区域注入到 <main> 起始标签之后（位于 #board 文章列表之前）
  html = html.replace(/<main\b[^>]*>/, (match) => match + bentoHtml);

  // 给文章列表区域添加「全部文章」标题
  var sectionHeader =
    '<div class="jio-section-header">' + glyph('article') + '<span>全部文章</span></div>';
  html = html.replace(/<h1\b/, (match) => sectionHeader + match);

  return html;

  // ============================================
  // 构建 Bento 区域 HTML
  // ============================================
  function buildBento() {
    return (
      '<section class="jio-bento-wrap" id="jio-bento">' +
      '<div class="jio-bento">' +
      buildFeatured() +
      buildAbout() +
      buildLatest() +
      buildTags() +
      buildLinks() +
      buildCategories() +
      '</div>' +
      '</section>'
    );
  }

  // --- 精选文章 ---
  function buildFeatured() {
    var posts = (hexo.model('Post').sort('-date').data || []).filter(function (p) {
      return p.published && !p.hide && !p.archive && (p.layout === 'post' || !p.layout);
    });

    // 管理员手动置顶：兼容 sticky 与 top 两种标记，数值越大优先级越高
    function getTopValue(p) {
      if (typeof p.sticky === 'number' && p.sticky > 0) return p.sticky;
      if (p.sticky === true) return 1;
      if (typeof p.top === 'number' && p.top > 0) return p.top;
      if (p.top === true) return 1;
      return 0;
    }

    var stickyPosts = posts
      .filter(function (p) {
        return getTopValue(p) > 0;
      })
      .sort(function (a, b) {
        return getTopValue(b) - getTopValue(a);
      });
    var featured = stickyPosts.length > 0 ? stickyPosts[0] : posts[0];

    if (!featured)
      return '<div class="jio-bento-cell jio-bento-featured"><div class="jio-bento-empty">暂无文章</div></div>';

    var postUrl = urlFor(featured.path);
    var cover = featured.index_img || (theme.post && theme.post.default_index_img) || '';
    var coverUrl = cover ? urlFor(cover) : '';
    var title = escHtml(featured.title);
    var category =
      featured.categories && featured.categories.length > 0 ? featured.categories.data[0].name : '';
    var dateStr = featured.date ? featured.date.clone().tz(config.timezone).format('YYYY-MM-DD') : '';

    // 摘要：优先 description/excerpt，其次正文去标签截取
    var rawText = '';
    if (featured.description) {
      rawText = featured.description;
    } else if (featured.excerpt) {
      rawText = featured.excerpt;
    } else if (featured.content) {
      rawText = featured.content;
    }
    var excerpt = escHtml(stripTags(rawText).replace(/\s+/g, ' ').trim().substring(0, 120));

    // 阅读时长估算：中文按 400 字/分钟
    var wordCount = stripTags(featured.content || '').length;
    var minutes = Math.max(1, Math.round(wordCount / 400));

    var coverStyle = coverUrl ? ' style="background-image: url(\'' + coverUrl + '\');"' : '';

    return (
      '<div class="jio-bento-cell jio-bento-featured">' +
      '<a href="' +
      postUrl +
      '" class="jio-featured-cover"' +
      coverStyle +
      '>' +
      '<span class="jio-featured-badge">' +
      glyph('pin') +
      (stickyPosts.length ? '置顶' : '最新') +
      '</span>' +
      '</a>' +
      '<div class="jio-featured-body">' +
      '<h2 class="jio-featured-title"><a href="' +
      postUrl +
      '">' +
      title +
      '</a></h2>' +
      '<p class="jio-featured-excerpt">' +
      excerpt +
      '</p>' +
      '<div class="jio-featured-meta">' +
      (category ? '<span class="jio-featured-cat">' + escHtml(category) + '</span>' : '') +
      (dateStr ? '<span class="jio-featured-date">' + glyph('date') + dateStr + '</span>' : '') +
      '<span class="jio-featured-readtime">' +
      glyph('time') +
      '约 ' +
      minutes +
      ' 分钟</span>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  // --- 关于我 ---
  function buildAbout() {
    var about = theme.about || {};
    var avatar = about.avatar ? urlFor(about.avatar) : '';
    var name = about.name || config.author || '';
    var intro = about.intro || config.subtitle || '';
    var icons = Array.isArray(about.icons) ? about.icons : [];

    var socials = '';
    if (icons.length > 0) {
      socials = '<div class="jio-bento-about-socials">';
      icons.forEach(function (icon) {
        socials +=
          '<a href="' +
          escAttr(icon.link || '#') +
          '" class="' +
          escAttr(icon['class'] || '') +
          '"' +
          (icon.tip ? ' aria-label="' + escAttr(icon.tip) + '" title="' + escAttr(icon.tip) + '"' : '') +
          ' target="_blank" rel="noopener"></a>';
      });
      socials += '</div>';
    }

    return (
      '<div class="jio-bento-cell jio-bento-about">' +
      '<h3 class="jio-bento-cell-title">' +
      glyph('user') +
      '关于我</h3>' +
      (avatar
        ? '<img class="jio-bento-about-avatar" src="' + avatar + '" alt="' + escHtml(name) + '">'
        : '') +
      '<div class="jio-bento-about-name">' +
      escHtml(name) +
      '</div>' +
      '<p class="jio-bento-about-intro">' +
      escHtml(intro) +
      '</p>' +
      socials +
      '<a class="jio-bento-about-more" href="' +
      urlFor('/about/') +
      '">了解更多 →</a>' +
      '</div>'
    );
  }

  // --- 最新文章 3 篇 ---
  function buildLatest() {
    var posts = (hexo.model('Post').sort('-date').data || [])
      .filter(function (p) {
        return p.published && !p.hide && !p.archive && (p.layout === 'post' || !p.layout);
      })
      .slice(0, 3);

    var items = '';
    posts.forEach(function (post) {
      const thumbnail = post.index_img
        ? '<img loading="lazy" alt="" src="' + escAttr(urlFor(post.index_img)) + '">'
        : glyph('article');
      var dateStr = post.date ? post.date.clone().tz(config.timezone).format('MM-DD') : '';
      items +=
        '<li class="jio-bento-latest-item">' +
        '<a href="' +
        urlFor(post.path) +
        '" title="' +
        escAttr(post.title) +
        '">' +
        '<span class="latest-art">' +
        thumbnail +
        '</span>' +
        '<span class="jio-bento-latest-title">' +
        escHtml(post.title) +
        '</span>' +
        '<span class="jio-bento-latest-date">' +
        dateStr +
        '</span>' +
        '</a>' +
        '</li>';
    });

    return (
      '<div class="jio-bento-cell jio-bento-latest">' +
      '<h3 class="jio-bento-cell-title">' +
      glyph('article') +
      '最新文章</h3>' +
      '<ul class="jio-bento-latest-list">' +
      items +
      '</ul>' +
      '<a class="jio-bento-cell-more" href="#board">全部文章 ↓</a>' +
      '</div>'
    );
  }

  // --- 热门标签（按文章数量倒序，取前 10） ---
  function buildTags() {
    var tags = (hexo.model('Tag').sort('name').data || [])
      .filter(function (t) {
        return t.posts.length > 0;
      })
      .sort(function (a, b) {
        return b.posts.length - a.posts.length;
      })
      .slice(0, 10);

    var items = '';
    tags.forEach(function (tag) {
      items +=
        '<a class="jio-bento-tag-item" href="' +
        urlFor(tag.path) +
        '">' +
        escHtml(tag.name) +
        '<span class="jio-bento-tag-count">' +
        tag.posts.length +
        '</span>' +
        '</a>';
    });

    return (
      '<div class="jio-bento-cell jio-bento-tags">' +
      '<h3 class="jio-bento-cell-title">' +
      glyph('tag') +
      '热门标签</h3>' +
      '<div class="jio-bento-tag-cloud">' +
      items +
      '</div>' +
      '</div>'
    );
  }

  // --- 友链（前 6 个） ---
  function buildLinks() {
    var linksCfg = theme.links && Array.isArray(theme.links.items) ? theme.links.items : [];
    var custom = linksCfg.filter((item) => !isThemeResource(item));
    var groupTitle = custom.length ? '友链' : '主题资源';
    var items = '';
    (custom.length ? custom : linksCfg).slice(0, 6).forEach(function (item) {
      items +=
        '<a class="jio-bento-link-item" href="' +
        escAttr(item.link || '#') +
        '" target="_blank" rel="noopener">' +
        (item.avatar
          ? '<img alt="" loading="lazy" src="' + escAttr(item.avatar) + '">'
          : glyph('link')) +
        '<span class="jio-bento-link-title">' +
        escHtml(item.title || '') +
        '</span>' +
        (item.intro ? '<span class="jio-bento-link-intro">' + escHtml(item.intro) + '</span>' : '') +
        glyph('out') +
        '</a>';
    });

    return (
      '<div class="jio-bento-cell jio-bento-links">' +
      '<h3 class="jio-bento-cell-title">' +
      glyph('link') +
      '' +
      groupTitle +
      '</h3>' +
      '<div class="jio-bento-link-list">' +
      items +
      '</div>' +
      '<a class="jio-bento-cell-more" href="' +
      urlFor('/links/') +
      '">全部友链 →</a>' +
      '</div>'
    );
  }

  // --- 文章分类（按文章数量倒序，替换原 RSS 卡片） ---
  function buildCategories() {
    var categories = (hexo.model('Category').sort('name').data || [])
      .filter(function (c) {
        return c.posts.length > 0;
      })
      .sort(function (a, b) {
        return b.posts.length - a.posts.length;
      });

    var items = '';
    categories.forEach(function (cat) {
      items +=
        '<a class="jio-bento-cat-item" href="' +
        urlFor(cat.path) +
        '">' +
        '<span class="jio-bento-cat-name">' +
        glyph('folder') +
        escHtml(cat.name) +
        '</span>' +
        '<span class="jio-bento-cat-count">' +
        cat.posts.length +
        '</span>' +
        '</a>';
    });

    return (
      '<div class="jio-bento-cell jio-bento-categories">' +
      '<h3 class="jio-bento-cell-title">' +
      glyph('stack') +
      '文章分类</h3>' +
      '<div class="jio-bento-cat-list">' +
      items +
      '</div>' +
      '<a class="jio-bento-cell-more" href="' +
      urlFor('/categories/') +
      '">查看归档 →</a>' +
      '</div>'
    );
  }

  // ============================================
  // 工具函数
  // ============================================
  function stripTags(str) {
    return load(String(str || ''), null, false).text();
  }

  function escHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escAttr(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
});

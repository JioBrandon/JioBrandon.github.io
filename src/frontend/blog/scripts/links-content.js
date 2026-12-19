/**
 * 友链页面内容注入
 * Fluid 主题的 _links generator 会用 theme data 覆盖 source/links/index.md 的页面对象，
 * 导致 links.ejs 布局渲染时 page.content 为空。
 * 此脚本从 Post 模型中取出原始页面的渲染内容，在 after_render:html 阶段注入到 HTML 中。
 */
const { load } = require('cheerio');
const { isThemeResource } = require('../lib/links');

hexo.extend.filter.register('after_render:html', function (html, data) {
  // 仅处理友链页面
  if (!data.path || !/^links\/index\.html$/.test(data.path)) {
    return html;
  }

  // Fluid 的 generator 覆盖了 locals.pages 中的页面对象，
  // 需要从 Page 模型中按 source 字段找到原始页面
  var Page = hexo.model('Page');
  var sourcePage = Page.findOne({ source: 'links/index.md' });
  const $ = load(html);
  const row = $('.row.links').first();
  if (!row.length) return html;
  if (sourcePage?.content?.trim()) {
    row.before($('<article class="page-content"></article>').html(sourcePage.content));
  }

  // 保留 Fluid 渲染的卡片和组内顺序，主题资源始终排在友链之后。
  const resources = row.children('.card').filter((_, card) =>
    isThemeResource($(card).find('a.card-body').attr('href'))
  );
  if (resources.length) {
    const group = $('<div class="row links"></div>').append(resources);
    row.after('<h2 class="resource-title">主题资源</h2>', group);
    if (!row.children().length) row.remove();
  }
  return $.html();
});

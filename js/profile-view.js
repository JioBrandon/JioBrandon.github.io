// Shared by the Hexo render and the admin preview. User values are text,
// even in previews of unsaved fields.
(function () {
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c]
    );
  const validAsset = (s) =>
    typeof s === 'string' && /^(?:https?:\/\/|\/(?!\/)|blob:)/i.test(s) ? esc(s) : '';
  const aliases = {
    sklearn: 'scikitlearn',
    transformers: 'huggingface',
    qq: 'tencentqq',
    js: 'javascript',
    ts: 'typescript',
    vue: 'vuedotjs',
    node: 'nodedotjs',
    nodejs: 'nodedotjs',
    csharp: 'sharp',
  };
  const special = {
    coze: '<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#515de7"/><path fill="white" d="M5 17V11a7 7 0 0 1 14 0v6l-3-1-2 3-2-2-2 2-2-3z"/><circle cx="10" cy="11" r="1.2" fill="#515de7"/><circle cx="15" cy="11" r="1.2" fill="#515de7"/></svg>',
    langgraph:
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#205858"/><path d="m6 6 6 12 6-12H6l12 7" fill="none" stroke="white"/><g fill="white"><circle cx="6" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><circle cx="18" cy="6" r="2"/></g></svg>',
  };
  function badge(name, custom, icons) {
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const slug = aliases[key] || key;
    const asset = validAsset(custom);
    if (asset) return `<img src="${asset}" alt="">`;
    if (special[slug]) return special[slug];
    if (icons.includes(slug)) return `<img src="/brand/${slug}.svg" alt="">`;
    return `<em>${esc(Array.from(name)[0] || '⌘')}</em>`;
  }
  function tagCard(item, context, i) {
    const path =
      item.kind === 'external'
        ? validAsset(item.target)
        : esc(context.routes[item.kind + ':' + item.target] || '');
    const color = /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : '#34588a';
    const href = path
      ? `href="${path}"${item.kind === 'external' ? ' target="_blank" rel="noopener"' : ''}`
      : '';
    const tag = path ? 'a' : 'div';
    return `<${tag} ${href} class="hobby" style="--shade:${color};--density:${Number(item.opacity) / 100}" ${i >= 4 ? 'hidden' : ''}>
      ${validAsset(item.cover) ? `<img class="hobby-scene" src="${validAsset(item.cover)}" alt="" loading="lazy">` : ''}
      <div>${validAsset(item.icon) ? `<img alt="" src="${validAsset(item.icon)}">` : ''}
      <strong>${esc(item.name)}</strong><span>${esc(item.description)}</span></div>
    </${tag}>`;
  }
  function render(p, ctx) {
    const facts = [
      [p.mbti, 'heart'],
      [p.sign, 'arrow'],
      ...p.interests.map((text, i) => [text, i === 1 ? 'ball' : 'game']),
    ];
    return `<div class="profile-panel jio-id">
      <img class="jio-avatar" alt="${esc(p.name)}" src="${validAsset(p.avatar) || '/assets/avatar.jpg'}">
      <div class="jio-bio">
        <h1>你好，我是 <span>${esc(p.name)}</span></h1>
        <p>${esc(p.job)} · ${esc(p.intro)}</p><p>${esc(p.bio)}</p>
        <div class="jio-social">${p.socials.map((s) => `<a href="${/^tencent:\/\//.test(s.url) ? esc(s.url) : validAsset(s.url)}" target="_blank" rel="noopener">${badge(s.label, '', ctx.icons)}${esc(s.label)}</a>`).join('')}</div>
      </div>
      <div class="jio-facts">${facts
        .filter(([s]) => s)
        .map(([s, glyph]) => `<span><i data-icon="${glyph}"></i>${esc(s)}</span>`)
        .join('')}</div>
      <nav class="jio-jumps"><a href="#about-steam">游戏 ↓</a><a href="#about-music">音乐 ↓</a><a href="#about-anime">追番 ↓</a></nav>
    </div>
    <div class="profile-columns">
      <section class="profile-panel profile-skills">
        <h2><i data-icon="code"></i>常用技术</h2>
        <div class="tech-stack">${p.tech.map((t) => `<span>${badge(t.name, t.icon, ctx.icons)}${esc(t.name)}</span>`).join('')}</div>
      </section>
      <section class="profile-panel profile-hobbies">
        <h2><i data-icon="tag"></i>个人标签</h2>
        <div class="hobbies">${p.tags.map((t, i) => tagCard(t, ctx, i)).join('')}</div>
        ${p.tags.length > 4 ? `<button type="button" class="jio-more" data-expand-tags aria-expanded="false">展开全部标签（${p.tags.length}）</button>` : ''}
      </section>
    </div>`;
  }
  if (typeof module === 'object') module.exports = { render, badge };
  else window.JioProfile = { render, badge };
})();

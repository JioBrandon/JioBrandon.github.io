import { $, all, esc, httpUrl, icon } from './core.js';
import './profile-view.js';

const field = (name, label, value = '', attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const area = (name, label, value = '') =>
  `<label>${label}<textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;
const file = (name, label = '上传图片', kind = 'image') =>
  `<label class="file-choose">${label}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-file="${name}" data-kind="${kind}"></label>`;
const split = (value) =>
  value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
const joined = (items) => (Array.isArray(items) ? items.join('，') : items);
const value = (root, name) => $(`[name="${name}"]`, root).value.trim();
const pathFor = (name) => 'posts/' + encodeURIComponent(name);
const card = (title, body) => `<section class="edit-card"><h3>${esc(title)}</h3>${body}</section>`;
function uploadField(name, label, src, kind) {
  return `<div class="file-row">${field(name, label, src)}${file(name, '上传', kind)}</div>`;
}
function handleFiles(state, update) {
  state.fields.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.dataset.file || !el.files[0]) return;
    try {
      const url = state.photo(el.files[0], el.dataset.kind);
      update(el.dataset.file, url, el);
      state.change();
    } catch (err) {
      $('.form-error', state.dialog).textContent = err.message;
    }
  });
}

async function markdownEditor(api, editor, path, title, post = false, create = false) {
  const [data] = await Promise.all([
    create ? Promise.resolve({ frontMatter: {}, body: '' }) : api(path),
    import('/vendor/marked.js'),
    import('/vendor/purify.min.js'),
  ]);
  const fm = data.frontMatter;
  const state = editor(title, {
    kind: 'article-edit',
    preview: true,
    onSave: async (state) => {
      const root = state.fields;
      const frontMatter = { ...fm };
      if (post) {
        const name = value(root, 'title');
        if (!name) throw Error('请输入文章标题');
        const date = value(root, 'date');
        if (!date || !Number.isFinite(Date.parse(date.replace(' ', 'T')))) throw Error('请填写有效日期');
        Object.assign(frontMatter, {
          title: name,
          date,
          categories: split(value(root, 'categories')),
          tags: split(value(root, 'tags')),
          index_img: value(root, 'index_img') || null,
          banner_img: value(root, 'banner_img') || null,
          sticky: $('[name=sticky]', root).checked ? fm.sticky || 1 : 0,
          top: null,
        });
      }
      return api(path, await state.materialize({ frontMatter, body: textarea.value, create }));
    },
  });
  const date =
    fm.date ||
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date());
  state.fields.innerHTML = `${
    post
      ? field('title', '文章标题', fm.title, 'placeholder="为文章起个名字"') +
        `
    <details><summary>日期、分类、标签与封面</summary>
    ${field('date', '发布日期（北京时间）', date)}
    ${field('categories', '分类层级，以逗号分隔', joined(fm.categories))}
    ${field('tags', '文章标签，以逗号分隔', joined(fm.tags))}
    ${uploadField('index_img', '卡片封面', fm.index_img)}
    ${uploadField('banner_img', '文章背景', fm.banner_img)}
    <label class="check"><input name="sticky" type="checkbox" ${fm.sticky || fm.top ? 'checked' : ''}>在首页置顶</label></details>`
      : ''
  }
    <div class="write-label">Markdown ${file('insert', '插入图片')}</div>
    <textarea class="writing" aria-label="正文" placeholder="从这里开始写…" spellcheck="false"></textarea>`;
  const textarea = $('textarea.writing', state.fields);
  textarea.value = data.body;
  handleFiles(state, (key, url) => {
    if (key === 'insert')
      textarea.setRangeText('![](' + url + ')', textarea.selectionStart, textarea.selectionEnd, 'end');
    else $(`[name="${key}"]`, state.fields).value = url;
  });
  state.redraw = () => {
    const safe = window.DOMPurify.sanitize(window.marked.parse(textarea.value), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button'],
      FORBID_ATTR: ['style', 'id', 'name'],
    });
    state.output.innerHTML = `<article class="markdown-body">${post ? '<h1>' + esc(value(state.fields, 'title')) + '</h1>' : ''}${safe}</article>`;
  };
  state.redraw();
}

async function settings(api, editor, mode) {
  const posts = await api('posts');
  if (mode === 'all') {
    const state = editor('全部文章', { kind: 'list-edit', onSave: () => null });
    $('.primary', state.dialog).hidden = true;
    state.fields.innerHTML = posts
      .map(
        (p, i) => `<button class="open-post" data-post="${i}">${esc(p.title)}${icon('right')}</button>`
      )
      .join('');
    state.fields.onclick = async (e) => {
      const btn = e.target.closest('[data-post]');
      if (!btn) return;
      try {
        await markdownEditor(api, editor, pathFor(posts[btn.dataset.post].filename), '编辑文章', true);
      } catch (err) {
        $('.form-error', state.dialog).textContent = err.message;
      }
    };
    return;
  }
  const state = editor('分类与置顶', {
    label: '保存全部',
    onSave: async () => {
      const changes = [];
      for (const [i, row] of all('.edit-card', state.fields).entries()) {
        const categories = value(row, 'categories');
        const sticky = $('input[type=checkbox]', row).checked;
        const p = posts[i],
          change = { filename: p.filename };
        if (categories !== joined(p.categories)) change.categories = split(categories);
        if (sticky !== !!p.sticky) change.sticky = Number(sticky);
        if (Object.keys(change).length > 1) changes.push(change);
      }
      if (changes.length) return api('post-settings', { changes });
    },
  });
  state.fields.innerHTML =
    '<p>多级分类按顺序输入，以逗号分隔。多个置顶优先显示权重较高、日期较新的文章。</p>' +
    posts
      .map((p) =>
        card(
          p.title,
          field('categories', '分类', joined(p.categories)) +
            `<label class="check"><input type="checkbox" ${p.sticky ? 'checked' : ''}>首页置顶</label>`
        )
      )
      .join('');
}

async function banner(api, editor) {
  const current = await api('config/banner');
  let src = current.index;
  const state = editor('更换网站背景', {
    label: '应用到全站',
    preview: true,
    onSave: async () => {
      if (!src || src === current.index) throw Error('请先选择一张新图片');
      return api('config/banner', await state.materialize({ page: 'all', url: src }));
    },
  });
  state.fields.innerHTML =
    '<p>应用到全站默认背景，保留文章单独设置的封面和背景。</p>' +
    '<div class="drop-area">' +
    file('cover', '选择图片或拖到这里') +
    '<small>PNG / JPEG / WebP，最大 5 MB</small></div>';
  state.redraw = () => {
    state.output.innerHTML = ['桌面端', '手机端']
      .map(
        (n, i) =>
          `<h3>${n}</h3><img class="banner-demo ${i ? 'phone' : ''}" src="${esc(src)}" alt="${n}裁切预览">`
      )
      .join('');
  };
  handleFiles(state, (_, url) => {
    src = url;
  });
  const drop = $('.drop-area', state.fields);
  drop.ondragover = (e) => e.preventDefault();
  drop.ondrop = (e) => {
    e.preventDefault();
    try {
      src = state.photo(e.dataTransfer.files[0]);
      state.change();
    } catch (err) {
      $('.form-error', state.dialog).textContent = err.message;
    }
  };
  state.redraw();
}

const collections = {
  tech: { label: '技术', blank: { name: '', icon: '' } },
  socials: { label: '社交链接', blank: { label: '', url: '' } },
  links: { label: '友链', blank: { title: '', intro: '', link: '', avatar: '' } },
  tags: {
    label: '标签',
    blank: {
      name: '',
      description: '',
      icon: '',
      cover: '',
      color: '#224675',
      opacity: 40,
      kind: 'none',
      target: '',
    },
  },
};
function formFor(kind, item) {
  if (kind === 'tech')
    return (
      field('name', '技术名称', item.name) +
      '<div class="icon-match"></div>' +
      uploadField('icon', '自定义图标', item.icon, 'icon') +
      '<small>支持 PNG 和 SVG。留空自动匹配，未匹配时使用首字母。</small>'
    );
  if (kind === 'socials') return field('label', '平台名称', item.label) + field('url', '链接', item.url);
  if (kind === 'links')
    return (
      field('title', '名称', item.title) +
      field('link', '链接', item.link) +
      field('intro', '介绍', item.intro) +
      uploadField('avatar', '头像', item.avatar || item.image, 'icon')
    );
  const modes = { none: '仅展示', tag: '文章标签', category: '文章分类', external: '指定网址' };
  return (
    field('name', '名称', item.name) +
    field('description', '简介', item.description) +
    uploadField('icon', '图标', item.icon, 'icon') +
    uploadField('cover', '背景图', item.cover) +
    field('color', '遮罩颜色', item.color, 'type="color"') +
    field('opacity', '遮罩浓度', item.opacity, 'type="range" min="0" max="100"') +
    `<label>跳转方式<select name="kind">${Object.entries(modes)
      .map(([k, v]) => `<option value="${k}" ${item.kind === k ? 'selected' : ''}>${v}</option>`)
      .join('')}</select></label>` +
    field('target', '标签名、分类名或网址', item.target)
  );
}
function collection(kind, list, ctx) {
  const meta = collections[kind];
  return `<div class="items" data-list="${kind}">
    <div class="items-header"><h3>${meta.label} · ${list.length}</h3><button data-op="add">＋ 新增${meta.label}</button></div>
    ${list
      .map(
        (item, i) => `<section class="sort-row" data-index="${i}">
      <div class="sort-head"><span draggable="true" title="拖动排序">⠿</span>
      <button data-op="edit">${kind === 'tech' ? window.JioProfile.badge(item.name, item.icon, ctx.icons) : ''}<b>${esc(item.name || item.title || item.label || '未命名')}</b></button>
      <button data-op="up" title="上移" ${!i ? 'disabled' : ''}>↑</button><button data-op="down" title="下移" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
      <button data-op="edit" title="编辑">✎</button><button data-op="remove" title="删除">×</button></div>
      <div class="item-form" hidden>${formFor(kind, item)}</div>
    </section>`
      )
      .join('')}
    ${kind === 'tags' ? '<small>关于页默认显示前 4 项，拖动可调整顺序。</small>' : ''}</div>`;
}

async function collectionEditor(api, editor, mode) {
  const isLinks = mode === 'links';
  const data = isLinks ? { links: await api('config/links') } : await api('profile');
  let ctx = { icons: [], routes: {} };
  if (!isLinks) {
    let context = $('#jio-context');
    if (!context) {
      const result = await fetch('/about/');
      context = $('#jio-context', new DOMParser().parseFromString(await result.text(), 'text/html'));
    }
    if (context) ctx = JSON.parse(context.textContent);
  }
  const state = editor(isLinks ? '管理友链' : '编辑关于页', {
    preview: true,
    kind: 'collection-editor',
    onSave: async () =>
      api(
        isLinks ? 'config/links' : 'profile',
        await state.materialize(isLinks ? { items: data.links } : data)
      ),
  });
  const { fields, output } = state;
  const tabs = { main: '名片', tech: '技术', tags: '兴趣', music: '音乐' };
  let tab = isLinks ? 'links' : 'main',
    drag = null;
  function paint(open = -1) {
    const header = isLinks
      ? ''
      : `<div class="studio-tabs">${Object.entries(tabs)
          .map(
            ([key, text]) => `<button data-page="${key}" aria-pressed="${key === tab}">${text}</button>`
          )
          .join('')}</div>`;
    if (tab === 'main')
      fields.innerHTML =
        header +
        uploadField('avatar', '头像', data.avatar, 'icon') +
        field('name', '昵称', data.name) +
        field('job', '职业', data.job) +
        area('intro', '个人简介', data.intro) +
        area('bio', '日常与爱好', data.bio) +
        '<div class="studio-pair">' +
        field('mbti', 'MBTI', data.mbti) +
        field('sign', '星座', data.sign) +
        '</div>' +
        field('interests', '兴趣，用逗号分隔', joined(data.interests)) +
        collection('socials', data.socials, ctx) +
        '<p>头像、昵称、简介和社交链接会同步到首页。</p>';
    else if (tab === 'music')
      fields.innerHTML =
        header +
        field('playlist', '网易云歌单 ID', data.playlist, 'inputmode="numeric"') +
        '<p>全站唱片与关于页共用此歌单。当前访客刷新页面后才会切换到新歌单。</p>';
    else fields.innerHTML = header + collection(tab, data[tab], ctx);
    if (open >= 0) expand(all('.sort-row', fields)[open]);
    state.redraw();
  }
  function expand(row) {
    const form = $('.item-form', row);
    form.hidden = !form.hidden;
    if (!form.hidden) {
      $('input', form).focus();
      row.scrollIntoView({ block: 'nearest' });
    }
  }
  function update(el) {
    if (!el.name) return;
    const row = el.closest('.sort-row');
    const record = row ? data[el.closest('[data-list]').dataset.list][row.dataset.index] : data;
    record[el.name] =
      el.name === 'interests' ? split(el.value) : el.name === 'opacity' ? Number(el.value) : el.value;
    if (row) $('b', row).textContent = record.name || record.label || record.title || '未命名';
  }
  function sort(kind, from, to) {
    const list = data[kind];
    if (to < 0 || to >= list.length || to === from) return;
    list.splice(to, 0, list.splice(from, 1)[0]);
    paint();
    state.change();
  }
  fields.addEventListener('input', (e) => update(e.target), true);
  fields.addEventListener('dragstart', (e) => {
    if (!e.target.matches('[draggable=true]')) return;
    drag = Number(e.target.closest('.sort-row').dataset.index);
    e.dataTransfer.setData('text/plain', String(drag));
  });
  fields.addEventListener('dragover', (e) => {
    if (drag !== null) e.preventDefault();
  });
  fields.addEventListener('dragend', () => {
    drag = null;
  });
  fields.addEventListener('drop', (e) => {
    const row = e.target.closest('.sort-row');
    if (!row || drag === null) return;
    e.preventDefault();
    sort(row.closest('[data-list]').dataset.list, drag, Number(row.dataset.index));
    drag = null;
  });
  fields.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.page) {
      tab = btn.dataset.page;
      paint();
      fields.scrollTop = 0;
      return;
    }
    const kind = btn.closest('[data-list]').dataset.list,
      list = data[kind];
    const row = btn.closest('.sort-row'),
      i = Number(row?.dataset.index);
    switch (btn.dataset.op) {
      case 'add':
        list.push({ ...collections[kind].blank });
        paint(list.length - 1);
        state.change();
        break;
      case 'up':
        sort(kind, i, i - 1);
        break;
      case 'down':
        sort(kind, i, i + 1);
        break;
      case 'remove':
        if (confirm('确定移除「' + $('b', row).textContent + '」？保存修改后生效。')) {
          list.splice(i, 1);
          paint();
          state.change();
        }
        break;
      case 'edit':
        expand(row);
        state.redraw();
        break;
    }
  });
  handleFiles(state, (name, url, el) => {
    const input = $(`[name="${name}"]`, el.closest('.file-row'));
    input.value = url;
    update(input);
  });
  output.classList.add('jio-admin-preview');
  state.redraw = () => {
    if (isLinks) {
      output.innerHTML = data.links
        .map(
          (s) => `<div class="edit-card preview-link">
        ${s.avatar ? `<img alt="" src="${esc(s.avatar.startsWith('blob:') ? s.avatar : httpUrl(s.avatar))}">` : ''}
        <div><strong>${esc(s.title)}</strong><p>${esc(s.intro)}</p><small>${esc(s.link)}</small></div></div>`
        )
        .join('');
      return;
    }
    if (tab === 'music') {
      output.innerHTML = card(
        '音乐盒',
        '网易云音乐 · 歌单 ' + esc(data.playlist) + '<p>编辑预览不会播放第二条音轨。</p>'
      );
      return;
    }
    output.innerHTML = window.JioProfile.render(data, ctx);
    for (const i of all('[data-icon]', output)) i.innerHTML = icon(i.dataset.icon);
    for (const link of all('a', output)) link.removeAttribute('href');
    if (tab === 'tags') {
      $('.profile-skills', output).remove();
      $('.jio-id', output).remove();
      for (const h of all('.hobby', output)) h.hidden = false;
      $('[data-expand-tags]', output)?.remove();
    }
    if (tab === 'tech') {
      $('.profile-hobbies', output).remove();
      all('.icon-match', fields).forEach((el, i) => {
        const t = data.tech[i];
        const logo = window.JioProfile.badge(t.name, t.icon, ctx.icons);
        el.innerHTML = `<span class="brand-sample">${logo}${t.icon ? '自定义图标' : logo.startsWith('<em>') ? '首字母图标' : '自动匹配'} · ${esc(t.name)}</span>`;
      });
    }
  };
  paint();
}

export async function openEditor(mode, api, editor, toast) {
  if (mode === 'new')
    return markdownEditor(
      api,
      editor,
      pathFor('new-post-' + Date.now() + '.md'),
      '新建文章',
      true,
      true
    );
  if (mode === 'intro' || mode === 'about')
    return markdownEditor(
      api,
      editor,
      mode === 'intro' ? 'pages/links' : 'pages/about',
      mode === 'intro' ? '友链正文' : '补充介绍'
    );
  if (mode === 'post' || mode === 'delete') {
    const title = $('#seo-header').textContent.trim();
    const posts = await api('posts');
    const filename =
      decodeURIComponent(
        location.pathname
          .split('/')
          .filter(Boolean)
          .filter((p) => p !== 'index.html')
          .at(-1)
      ) + '.md';
    const matches = posts.filter((p) => p.title === title);
    const current = posts.find((p) => p.filename === filename) || (matches.length === 1 && matches[0]);
    if (!current) throw Error('找不到这篇文章的源文件');
    if (mode === 'delete') {
      if (confirm('确认删除文章「' + current.title + '」？此操作会重新构建博客。')) {
        const { build } = await api(pathFor(current.filename), null, 'DELETE');
        toast('文章已删除');
        return { build };
      }
      return;
    }
    return markdownEditor(api, editor, pathFor(current.filename), '编辑文章', true);
  }
  if (mode === 'settings' || mode === 'all') return settings(api, editor, mode);
  if (mode === 'profile' || mode === 'links') return collectionEditor(api, editor, mode);
  if (mode === 'banner') return banner(api, editor);
}

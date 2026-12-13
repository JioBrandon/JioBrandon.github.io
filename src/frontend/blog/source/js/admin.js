import { $, all, esc, icon, apiBase, emit, listen } from './core.js';

const tokenKey = 'blog_admin_token';
let token;
try {
  token = localStorage.getItem(tokenKey);
} catch {}
let editor = null,
  loggedIn = false,
  toastTimer,
  pollTimer,
  lastJob;
const states = {
  queued: '已保存，等待构建',
  building: '已保存，构建中',
  built: '构建成功',
  publishing: '构建成功，正在推送',
  pushed: '推送成功，等待部署',
  unchanged: '构建成功，内容没有变化',
};
const activeStates = ['queued', 'building', 'publishing'];
const saveToken = (value) => {
  token = value;
  try {
    if (value) localStorage.setItem(tokenKey, value);
    else localStorage.removeItem(tokenKey);
  } catch {}
};
function toast(text, timeout = 3600) {
  const el = $('#admin-toast');
  el.hidden = false;
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), timeout);
}
async function api(path, body, method = body ? 'POST' : 'GET') {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(apiBase + '/api/' + path, {
    method,
    headers,
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401 && path !== 'auth/login' && token) {
    saveToken(null);
    loggedIn = false;
    $('#admin-toolbar-btn').hidden = true;
    if (editor && !path.startsWith('builds')) {
      await login(true);
      return api(path, body instanceof FormData ? body : body && JSON.parse(body), method);
    }
    throw Error('请重新登录');
  }
  if (!response.ok) throw Error(data?.error || '管理服务暂时不可用');
  return data;
}

function login(expired = false) {
  return new Promise((resolve, reject) => {
    const d = document.createElement('dialog');
    d.className = 'studio login';
    d.innerHTML = `<form><h2>${expired ? '重新登录' : '管理员登录'}</h2>
      <p>${expired ? '登录已过期，输入的内容仍保留在编辑器中。' : '登录后可编辑站点内容。'}</p>
      <label>密码<input name="password" type="password" required autocomplete="current-password" autofocus></label>
      <p role="alert"></p><footer><button type="button">取消</button><button class="primary">登录</button></footer></form>`;
    document.body.append(d);
    $('button', d).onclick = () => d.close();
    d.onclose = () => {
      d.remove();
      if (!loggedIn) reject(Error('尚未登录'));
    };
    $('form', d).onsubmit = async (e) => {
      e.preventDefault();
      const submit = $('.primary', d);
      submit.disabled = true;
      try {
        const result = await api('auth/login', { password: $('input', d).value });
        if (!d.open) return;
        saveToken(result.token);
        loggedIn = true;
        $('#admin-toolbar-btn').hidden = false;
        d.close();
        resolve();
      } catch (err) {
        $('[role=alert]', d).textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    };
    d.showModal();
  });
}

async function observe(id, visible = true) {
  clearTimeout(pollTimer);
  const status = $('#admin-progress');
  try {
    const job = await api('builds' + (id ? '?id=' + id : ''));
    if (!job || !loggedIn) return;
    if (lastJob && job.id < lastJob.id && job.created < lastJob.created) return;
    if (job.built && (lastJob?.id !== job.id || !lastJob.built)) emit('built');
    lastJob = job;
    const label = states[job.status] || job.error;
    const draw = (target) => {
      target.replaceChildren(document.createTextNode(label));
      if (job.error) {
        const retry = document.createElement('button');
        retry.textContent = '重试';
        retry.onclick = async () => {
          retry.disabled = true;
          try {
            await api('builds/' + job.id + '/retry', {});
            observe(job.id);
          } catch (err) {
            toast(err.message);
            retry.disabled = false;
          }
        };
        target.append(retry);
      }
    };
    if ($('#recent-build')) draw($('#recent-build'));
    if (visible || !status.hidden) {
      status.hidden = false;
      draw(status);
      if (!activeStates.includes(job.status)) {
        const dismiss = document.createElement('button');
        dismiss.textContent = '×';
        dismiss.ariaLabel = '关闭构建通知';
        dismiss.onclick = () => (status.hidden = true);
        status.append(dismiss);
      }
    }
    if (activeStates.includes(job.status)) pollTimer = setTimeout(() => observe(job.id, visible), 900);
  } catch {
    if (visible) {
      status.hidden = false;
      status.textContent = '已保存，暂时无法查询构建结果';
    }
  }
}

function closeEditor(force = false) {
  if (!editor) return true;
  if (!force && (editor.busy || (editor.dirty && !confirm('还有未保存的修改。要放弃这些修改吗？'))))
    return false;
  editor.dialog.close();
  for (const url of editor.files.keys()) URL.revokeObjectURL(url);
  editor.dialog.remove();
  editor = null;
  emit('editing', false);
  $('#admin-toolbar-btn').focus({ preventScroll: true });
  return true;
}

export function createEditor(title, { kind = '', label = '保存修改', onSave, preview = false } = {}) {
  if (editor) closeEditor(true);
  emit('editing', true);
  emit('panel', 'admin');
  const dialog = document.createElement('dialog');
  dialog.className = 'studio ' + kind + (preview ? ' split' : '');
  dialog.innerHTML = `<header><button class="back" aria-label="返回管理面板">${icon('left')}</button><h2>${esc(title)}</h2>
    ${preview ? '<button class="switch-preview">预览</button>' : ''}<button class="exit" aria-label="关闭">${icon('close')}</button></header>
    <div class="studio-work"><section class="studio-fields"></section>${preview ? '<section aria-label="实时预览" class="studio-preview"></section>' : ''}</div>
    <div class="form-error" role="alert"></div>
    <footer><span class="edit-state" role="status"></span><button class="cancel">取消</button><button class="primary">${label}</button></footer>`;
  document.body.append(dialog);
  const fields = $('.studio-fields', dialog),
    output = $('.studio-preview', dialog);
  const error = $('.form-error', dialog),
    submit = $('.primary', dialog);
  const state = (editor = {
    dialog,
    fields,
    output,
    files: new Map(),
    dirty: false,
    busy: false,
    api,
    change() {
      state.dirty = true;
      $('.edit-state', dialog).textContent = '● 未保存';
      error.textContent = '';
      state.redraw?.();
    },
    async materialize(data) {
      const text = JSON.stringify(data);
      let final = text;
      for (const [url, file] of state.files) {
        if (!text.includes(url)) continue;
        if (!file.uploaded) {
          const payload = new FormData();
          payload.append('image', file.raw);
          payload.append('kind', file.kind);
          const res = await api('upload', payload);
          file.uploaded = res.url;
        }
        final = final.replaceAll(url, file.uploaded);
      }
      return JSON.parse(final);
    },
    photo(file, kind = 'image') {
      if (file.size > 5242880) throw Error('图片最大为 5 MB');
      const url = URL.createObjectURL(file);
      state.files.set(url, { raw: file, kind });
      return url;
    },
  });
  dialog.oncancel = (e) => {
    e.preventDefault();
    closeEditor();
  };
  $('.exit', dialog).onclick = $('.cancel', dialog).onclick = () => closeEditor();
  $('.back', dialog).onclick = () => {
    if (closeEditor()) menu();
  };
  if (preview)
    $('.switch-preview', dialog).onclick = (e) => {
      e.currentTarget.textContent = dialog.classList.toggle('show-preview') ? '编辑' : '预览';
    };
  fields.addEventListener('input', () => state.change());
  submit.onclick = async () => {
    if (state.busy) return;
    if (!token) {
      try {
        await login(true);
      } catch {
        return;
      }
    }
    state.busy = true;
    submit.disabled = true;
    submit.textContent = '保存中…';
    fields.inert = true;
    try {
      const result = await onSave(state);
      closeEditor(true);
      if (result?.build) observe(result.build);
      else toast('没有需要保存的修改');
    } catch (err) {
      error.textContent = err.message || '保存失败，请重试';
    } finally {
      fields.inert = false;
      state.busy = false;
      submit.disabled = false;
      submit.textContent = label;
    }
  };
  dialog.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      submit.click();
    }
  };
  dialog.showModal();
  return state;
}

function currentPage() {
  if ($('.jio-about')) return 'about';
  if ($('article.post-content')) return 'post';
  if ($('#jio-bento')) return 'home';
  return location.pathname.split('/')[1];
}
function menu() {
  if (!loggedIn || editor) return;
  const page = currentPage();
  const dialog = document.createElement('dialog');
  dialog.className = 'studio drawer';
  const row = (key, title, danger = '') =>
    `<button data-open="${key}" class="${danger}">${title} ${icon('right')}</button>`;
  const contextual = {
    home: row('settings', '分类与置顶'),
    categories: row('settings', '管理分类'),
    about: row('profile', '编辑关于页') + row('about', '补充介绍'),
    links: row('links', '友链列表') + row('intro', '编辑友链正文'),
    post: row('post', '编辑当前文章') + row('delete', '删除当前文章', 'danger'),
  };
  dialog.innerHTML = `<header><h2>管理面板</h2><button class="exit" aria-label="关闭">${icon('close')}</button></header>
    <div class="studio-fields"><small>当前页</small><h3>${esc($('#seo-header')?.textContent || $('#subtitle')?.dataset.typedText || document.title)}</h3>
    ${contextual[page] || ''}
    <small>内容管理</small>${row('new', '新建文章')}${row('all', '全部文章')}
    ${!['home', 'categories'].includes(page) ? row('settings', '分类与置顶') : ''}
    ${page !== 'about' ? row('profile', '编辑关于页') : ''}${page !== 'links' ? row('links', '友链列表') : ''}
    <small>站点设置</small>${row('banner', '更换网站背景')}
    <small>最近一次保存</small><div id="recent-build">还没有构建记录</div></div>
    <footer><button data-open="logout">退出登录</button></footer>`;
  document.body.append(dialog);
  dialog.onclose = () => {
    dialog.remove();
    if (!editor) emit('editing', false);
  };
  dialog.onclick = async (e) => {
    const btn = e.target.closest('button');
    if (!btn && e.target !== dialog) return;
    if (!btn && e.clientX >= dialog.getBoundingClientRect().left) return;
    dialog.close();
    if (!btn?.dataset.open) return;
    try {
      if (btn.dataset.open === 'logout') {
        await api('auth/logout', {});
        saveToken(null);
        loggedIn = false;
        $('#admin-toolbar-btn').hidden = true;
        $('#admin-progress').hidden = true;
        toast('已退出登录');
        return;
      }
      const { openEditor } = await import('./editors.js');
      const result = await openEditor(btn.dataset.open, api, createEditor, toast);
      if (result?.build) observe(result.build);
    } catch (err) {
      toast(err.message);
    }
  };
  emit('editing', true);
  dialog.showModal();
  observe(undefined, false);
}
export function initAdmin() {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<button id="admin-toolbar-btn" aria-label="打开管理面板" title="管理面板" hidden>${icon('studio')}</button>
    <div hidden id="admin-progress" role="status"></div><div hidden id="admin-toast" role="status"></div>`
  );
  const entry = $('#admin-toolbar-btn');
  entry.onclick = menu;
  if (token)
    api('auth/me')
      .then(() => {
        loggedIn = true;
        entry.hidden = false;
      })
      .catch(() => {});
  async function access() {
    if ($('dialog.studio[open]')) return;
    try {
      if (!loggedIn) await login();
      menu();
    } catch {}
  }
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.code !== 'KeyA') return;
    e.preventDefault();
    access();
  });
  // Touch-only screens have no keyboard chord. Five quick taps on the
  // copyright name use the same authenticated login without visitor controls.
  let taps = 0,
    lastTap = 0;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('footer strong') || e.target.closest('dialog')) return;
    const now = Date.now();
    taps = now - lastTap < 700 ? taps + 1 : 1;
    lastTap = now;
    if (taps === 5) {
      taps = 0;
      access();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (editor?.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('jio:before-leave', (e) => {
    if (!closeEditor()) e.preventDefault();
  });
  listen('page', () => $('.studio.drawer')?.close());
}

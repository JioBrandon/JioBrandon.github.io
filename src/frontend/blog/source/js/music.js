import { $, icon, action, esc, httpUrl, read, write, listen, emit, reveal, reduced } from './core.js';

const time = (s) =>
  Number.isFinite(s)
    ? [Math.floor(s / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':')
    : '00:00';

export function initMusic() {
  const playlist = $('meta[name="jio-playlist"]').content;
  const key = 'song.' + playlist;
  const saved = read(key, {});
  const audio = new Audio();
  audio.preload = 'none';
  audio.id = 'jio-sound';
  document.body.append(audio);
  const dock = document.createElement('div');
  dock.className = 'jio-overlay sound-dock';
  dock.hidden = true;
  dock.innerHTML = `<button class="record" aria-expanded="false" title="展开音乐播放器" aria-label="展开音乐播放器"><img alt="" src="/assets/avatar.jpg"></button>`;
  document.body.append(dock);
  const panel = document.createElement('section');
  panel.className = 'sound-panel';
  panel.setAttribute('aria-label', '音乐播放器');
  panel.hidden = true;
  panel.innerHTML = `<div class="sound-main">
    <img class="sound-art" src="/assets/avatar.jpg" alt="">
    <div class="sound-info"><strong>网易云音乐</strong><small>正在获取歌单…</small>
      <input type="range" aria-label="播放进度" step=".1" min="0" max="100" value="0">
      <div class="sound-times"><span>00:00</span><span>00:00</span></div>
    </div>${action('fold', '收起播放器', 'left')}
    </div>
    <div class="sound-actions">
      ${action('order', '随机播放', 'shuffle')}${action('prev', '上一首')}
      ${action('play', '播放')}${action('next', '下一首')}
      ${action('volume', '调节音量')}${action('list', '播放列表')}
    </div>
    <label class="sound-volume" hidden><span>音量</span><input type="range" aria-label="音量" min="0" max="1" step=".01"></label>
    <div class="sound-lyric" hidden></div>
    <div class="sound-message" role="status" hidden></div>
    <div class="sound-tracks"></div>`;
  const get = (s) => $(s, panel);
  const record = $('.record', dock);
  const seek = get('.sound-info input'),
    volume = get('.sound-volume input');
  const tracks = get('.sound-tracks'),
    message = get('.sound-message'),
    lyric = get('.sound-lyric');
  const button = (name) => get(`[data-action="${name}"]`);
  const volumeBox = get('.sound-volume');
  const details = document.createElement('div');
  details.className = 'sound-details';
  details.append(get('.sound-main'), lyric, message, tracks);
  panel.append(volumeBox);
  panel.append(details);
  const actions = get('.sound-actions');
  const normalOrder = Array.from(actions.children);
  const verticalOrder = ['prev', 'play', 'next', 'order', 'volume', 'list'].map(button);
  button('play').innerHTML = icon('play') + icon('pause');
  let extra = null;
  function showExtra(mode, immediate = false) {
    extra = mode;
    const showList = mode === 'list',
      showVolume = mode === 'volume';
    button('list').setAttribute('aria-expanded', String(showList));
    button('volume').setAttribute('aria-expanded', String(showVolume));
    const instant = immediate || inline || !opened;
    reveal(volumeBox, showVolume, 'translateX(-6px) scale(.93)', instant);
    const show = inline || showList || (!showVolume && !message.hidden);
    if (show || showVolume || immediate) {
      tracks.hidden = !showList;
    }
    reveal(details, show, 'translateX(-10px) scale(.97)', instant || showVolume);
    if (showList && tracks.children[index]) tracks.scrollTop = tracks.children[index].offsetTop;
  }
  const origin = `https://music.163.com/#/playlist?id=${encodeURIComponent(playlist)}`;
  let songs = [],
    index = -1,
    order = saved.order || 'shuffle',
    lines = [],
    history = [],
    remaining = [];
  let inline = false,
    visible = false,
    opened = false,
    pending = false,
    lyricRequest;
  let resume = 0,
    backup = null;
  volume.value = audio.volume = Number.isFinite(saved.volume)
    ? Math.min(1, Math.max(0, saved.volume))
    : 0.55;
  const systemVolume = Math.abs(audio.volume - Number(volume.value)) > 0.01;
  if (systemVolume) {
    button('volume').title = '请使用系统音量键';
    volumeBox.textContent = '请使用设备音量键调节音量';
    volumeBox.classList.add('system-volume');
  }
  const paint = (slider) =>
    slider.style.setProperty('--value', ((100 * slider.value) / slider.max || 0) + '%');
  paint(volume);

  function syncDock() {
    dock.hidden = !visible || inline;
    dock.classList.toggle('expanded', opened);
    record.setAttribute('aria-expanded', String(opened));
    record.setAttribute('aria-label', opened ? '收起音乐播放器' : '展开音乐播放器');
    reveal(panel, inline || opened, 'translateY(10px) scaleY(.54)', inline || !visible);
    button('fold').hidden = inline;
    if (opened && !message.hidden) showExtra(extra);
    if (!panel.hidden && !songs.length && !pending && message.hidden) load();
  }
  function fold() {
    if (inline || !opened) return;
    opened = false;
    syncDock();
  }
  record.onclick = () => {
    if (opened) return fold();
    showExtra(null, true);
    opened = true;
    emit('panel', 'music');
    syncDock();
    button('play').focus({ preventScroll: true });
  };
  listen('panel', (name) => {
    if (name !== 'music' && innerWidth < 760) fold();
  });
  listen('visibility', (show) => {
    visible = show;
    if (!show) fold();
    syncDock();
    if (visible && !songs.length && !pending && message.hidden) load();
  });
  listen('page', () => {
    const slot = $('[data-music-slot]');
    inline = !!slot;
    opened = false;
    // Moving controls is safe; audio always stays outside the replaced main.
    (slot || dock).append(panel);
    actions.replaceChildren(...(inline ? normalOrder : verticalOrder));
    (inline ? details : panel).insertBefore(volumeBox, inline ? lyric : details);
    volume.setAttribute('aria-orientation', inline ? 'horizontal' : 'vertical');
    reveal(panel, inline, '', true);
    showExtra(inline ? 'list' : null, true);
    syncDock();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!dock.contains(e.target)) fold();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opened) {
      if (extra) {
        showExtra(null);
        return;
      }
      fold();
      record.focus({ preventScroll: true });
    }
  });

  function save() {
    if (!songs[index]) return;
    write(key, {
      title: songs[index].title,
      artist: songs[index].artist,
      position: audio.currentTime || resume,
      volume: Number(volume.value),
      order,
    });
  }
  function status(text) {
    message.hidden = !text;
    if (!inline && opened) showExtra(extra);
    if (text)
      message.innerHTML = `${esc(text)} <button data-action="retry">重试</button>
      <a href="${origin}" target="_blank" rel="noopener">网易云打开 ↗</a>`;
  }
  function syncPlay() {
    const playing = !audio.paused && !pausing;
    const btn = button('play');
    spin(playing);
    btn.title = playing ? '暂停' : '播放';
    btn.setAttribute('aria-label', btn.title);
    record.classList.toggle('playing', playing);
    panel.classList.toggle('playing', playing);
  }
  function syncOrder() {
    const btn = button('order');
    btn.innerHTML = icon(order === 'shuffle' ? 'shuffle' : 'repeat') + (order === 'one' ? '¹' : '');
    btn.title = { shuffle: '随机播放', one: '单曲循环', list: '列表循环' }[order];
    btn.setAttribute('aria-label', btn.title + '，点击切换');
  }
  function tick() {
    seek.max = audio.duration || 1;
    seek.value = audio.currentTime;
    paint(seek);
    get('.sound-times span').textContent = time(audio.currentTime);
    get('.sound-times span:last-child').textContent = time(audio.duration);
    const line = lines.findLast((line) => line.start <= audio.currentTime)?.text || '';
    lyric.hidden = !line;
    if (lyric.textContent !== line) lyric.textContent = line;
  }
  async function loadLyrics(url) {
    lyricRequest?.abort();
    lines = [];
    lyric.hidden = true;
    if (!url) return;
    lyricRequest = new AbortController();
    const { signal } = lyricRequest;
    try {
      const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]) });
      const text = await res.text();
      if (signal.aborted || !res.ok) return;
      lines = [...text.matchAll(/\[(\d+):([\d.]+)\]([^\n\r]*)/g)].map(([, min, sec, text]) => ({
        start: 60 * Number(min) + Number(sec),
        text: text.trim(),
      }));
    } catch {
      /* Some tracks are instrumental. */
    }
  }
  // The slider is the user's target, never a temporary value from a fade.
  let pausing = false,
    fadeTimer,
    spinTimer;
  const rotation = $('img', record).animate?.(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
    { duration: 17000, iterations: Infinity }
  );
  if (rotation) rotation.playbackRate = 0;
  function spin(playing) {
    if (reduced.matches) {
      if (rotation) rotation.playbackRate = 0;
      return;
    }

    if (!rotation) return;
    clearInterval(spinTimer);
    const start = performance.now(),
      rate = rotation.playbackRate;
    spinTimer = setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / 430);
      rotation.playbackRate = rate + (Number(playing) - rate) * t * (2 - t);
      if (t === 1) clearInterval(spinTimer);
    }, 16);
  }
  function fade(target, done) {
    clearInterval(fadeTimer);
    if (systemVolume || reduced.matches || (!audio.volume && !target)) {
      done();
      return;
    }
    const initial = audio.volume,
      start = performance.now();
    fadeTimer = setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / 200);
      audio.volume = initial + (target - initial) * t;
      if (t === 1) {
        clearInterval(fadeTimer);
        done();
      }
    }, 12);
  }
  function pause() {
    pausing = true;
    syncPlay();
    fade(0, () => {
      audio.pause();
      pausing = false;
      audio.volume = Number(volume.value);
    });
  }
  async function play() {
    if (!songs.length) return load();
    status('');
    try {
      clearInterval(fadeTimer);
      pausing = false;
      if (audio.paused && !systemVolume && !reduced.matches) audio.volume = 0;
      const src = audio.src;
      await audio.play();
      if (src !== audio.src || pausing || audio.paused) return;
      syncPlay();
      fade(Number(volume.value), () => {
        audio.volume = Number(volume.value);
      });
    } catch (e) {
      if (e.name !== 'AbortError' && !backup)
        status(e.name === 'NotAllowedError' ? '请点击播放继续' : '歌曲暂时无法播放，可切换下一首');
    }
  }
  function select(i, autoplay, offset = 0) {
    if (!songs[i]) return;
    index = i;
    const song = songs[i];
    status('');
    clearInterval(fadeTimer);
    pausing = false;
    audio.pause();
    audio.volume = Number(volume.value);
    resume = offset;
    // Prefer the original NetEase player endpoint. Some Meting URL signatures expire early.
    const id = new URL(song.url).searchParams.get('id');
    backup = /^\d+$/.test(id) ? song.url : null;
    audio.src = backup ? 'https://music.163.com/song/media/outer/url?id=' + id + '.mp3' : song.url;
    get('strong').textContent = song.title;
    get('small').textContent = song.artist;
    record.title = song.title + ' · ' + song.artist;
    for (const img of [get('img'), $('img', record)]) {
      img.onerror = () => {
        img.onerror = null;
        img.src = '/assets/avatar.jpg';
      };
      img.src = song.cover || '/assets/avatar.jpg';
    }
    for (const row of tracks.children)
      row.setAttribute('aria-current', String(Number(row.dataset.track) === i));
    loadLyrics(song.lyric);
    tick();
    save();
    if (autoplay) play();
  }
  function advance(direction) {
    if (!songs.length) return;
    let next = (songs.length + index + direction) % songs.length;
    if (order === 'shuffle') {
      if (direction < 0 && history.length) {
        remaining.push(index);
        next = history.pop();
      } else {
        if (!remaining.length) remaining = songs.map((_, i) => i).filter((i) => i !== index);
        const n = Math.floor(Math.random() * remaining.length);
        next = remaining.splice(n, 1)[0] ?? index;
        history.push(index);
      }
    }
    select(next, true);
  }
  async function load() {
    if (pending) return;
    pending = true;
    status('');
    get('small').textContent = '正在获取歌单…';
    const api = new URL('https://api.i-meto.com/meting/api');
    api.search = new URLSearchParams({ server: 'netease', type: 'playlist', id: playlist });
    try {
      const response = await fetch(api, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw Error();
      const data = await response.json();
      songs = data
        .map((item) => ({
          title: item.title || item.name,
          artist: item.author || item.artist,
          url: httpUrl(item.url),
          cover: httpUrl(item.pic || item.cover),
          lyric: httpUrl(item.lrc),
        }))
        .filter((song) => song.url && song.title);
      if (!songs.length) throw Error();
      tracks.innerHTML = songs
        .map(
          (song, i) =>
            `<button data-track="${i}"><span>${String(i + 1).padStart(2, '0')}</span><b>${esc(song.title)}</b><small>${esc(song.artist)}</small></button>`
        )
        .join('');
      // A preview is saved even when the visitor never pressed play.
      const last =
        Number.isFinite(saved.position) && saved.position > 0
          ? songs.findIndex((s) => s.title === saved.title && s.artist === saved.artist)
          : -1;
      if (last >= 0) select(last, false, saved.position);
      else select(Math.floor(Math.random() * songs.length), false);
      if (!tracks.hidden) tracks.scrollTop = tracks.children[index].offsetTop;
    } catch {
      get('small').textContent = '歌单暂时不可用';
      status('暂时无法加载歌单');
    } finally {
      pending = false;
    }
  }

  panel.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.dataset.track) {
      remaining = [];
      history.push(index);
      select(+btn.dataset.track, true);
    }
    switch (btn.dataset.action) {
      case 'play':
        audio.paused || pausing ? play() : pause();
        break;
      case 'prev':
        advance(-1);
        break;
      case 'next':
        advance(1);
        break;
      case 'order':
        order = { shuffle: 'list', list: 'one', one: 'shuffle' }[order];
        syncOrder();
        save();
        break;
      case 'retry':
        songs.length ? select(index, true, audio.currentTime) : load();
        break;
      case 'fold':
        showExtra(null);
        button('list').focus({ preventScroll: true });
        break;
      case 'volume':
      case 'list':
        if (inline) {
          const el = btn.dataset.action === 'volume' ? get('.sound-volume') : tracks;
          el.hidden = !el.hidden;
          btn.setAttribute('aria-expanded', String(!el.hidden));
        } else showExtra(extra === btn.dataset.action ? null : btn.dataset.action);
        break;
    }
  });
  volume.oninput = () => {
    if (!pausing) {
      clearInterval(fadeTimer);
      audio.volume = +volume.value;
    }
    paint(volume);
    volume.title = Math.round(volume.value * 100) + '%';
    save();
  };
  seek.oninput = () => {
    if (audio.duration) audio.currentTime = +seek.value;
    paint(seek);
  };
  reduced.addEventListener('change', syncPlay);
  audio.onplay = syncPlay;
  audio.onplaying = () => status('');
  audio.onpause = () => {
    syncPlay();
    save();
  };
  audio.onended = () => (order === 'one' ? play() : advance(1));
  audio.onerror = () => {
    if (!backup) {
      syncPlay();
      return status('此曲暂不可用，可切换下一首');
    }
    const source = backup;
    backup = null;
    audio.src = source;
    play();
  };
  audio.onloadedmetadata = () => {
    if (resume && resume < audio.duration - 1) audio.currentTime = resume;
    resume = 0;
    tick();
  };
  audio.ontimeupdate = tick;
  window.addEventListener('pagehide', save);
  syncOrder();
  syncDock();
}

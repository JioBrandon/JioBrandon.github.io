import { reduced } from './core.js';

// Only media is consumed. No desktop runtime or file/chat integrations.
export const tricks = {
  magic: '小小魔法',
  radar: '呆毛雷达',
  tail: '弹尾巴',
  happy: '夸夸她',
  code: '写代码',
  cat: '撸猫',
  dance: '跳支舞',
  wave: '挥挥手',
};

function clip(base, id) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.disablePictureInPicture = true;
  video.crossOrigin = 'anonymous';
  video.setAttribute('aria-hidden', 'true');
  video.dataset.clip = id;
  video.preload = 'auto';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(false), 5000);
    function finish(ok) {
      clearTimeout(timer);
      video.onloadeddata = video.onerror = null;
      if (ok) resolve(video);
      else reject(Error('Cannot decode ' + id));
    }
    video.onloadeddata = () => finish(true);
    video.onerror = () => finish(false);
    video.src = base + id + '.webm';
  });
}

// Safari and some embedded browsers accept VP9 but ignore its alpha plane.
// These native-size animated WebPs contain the same pixels minus empty margins.
async function webp(base, id) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.alt = '';
  img.draggable = false;
  img.dataset.clip = id;
  img.src = base + 'hd_' + id + '.webp';
  await img.decode();
  if (img.naturalWidth !== 420 || img.naturalHeight !== 320) throw Error('Invalid HD clip');
  return img;
}

const duration = { magic: 3500, radar: 5000, tail: 4950, happy: 4042 };

function checkAlpha(video) {
  const sample = document.createElement('canvas');
  sample.width = sample.height = 1;
  const ctx = sample.getContext('2d');
  // VP9 quantization can leave alpha 1/255 at transparent corners.
  ctx.drawImage(video, 0, 0);
  if (ctx.getImageData(0, 0, 1, 1).data[3] > 8) throw Error('Opaque VP9');
}

export async function loadVideoFish(actor, original, base) {
  let idle, timer;
  if (!reduced.matches && document.createElement('video').canPlayType('video/webm; codecs="vp9"')) {
    try {
      idle = await clip(base, 'idle');
      checkAlpha(idle);
    } catch {
      idle = null;
    }
  }
  let visible = false,
    held = false,
    current,
    pending,
    epoch = 0;
  const rest = () => (held ? 'grab' : 'idle');

  function stop() {
    epoch++;
    clearTimeout(timer);
    pending = null;
    if (!current) return;
    current.onended = current.onerror = null;
    current.pause?.();
    current.remove();
    current = null;
    actor.classList.remove('fish-video');
    original.hidden = false;
  }

  async function play(id) {
    if (!visible) return;
    if (reduced.matches) return;
    if (pending === id) return;
    pending = id;
    const ticket = ++epoch;
    try {
      const next = idle ? (id === 'idle' ? idle : await clip(base, id)) : await webp(base, id);
      if (ticket !== epoch) return;
      clearTimeout(timer);
      // Keep the last frame on screen until its replacement has decoded.
      if (next === idle && idle.currentTime) idle.currentTime = 0;
      if (current && current !== next) {
        current.onended = current.onerror = null;
        current.pause?.();
        current.remove();
      }
      current = next;
      pending = null;
      original.hidden = true;
      actor.classList.add('fish-video');
      if (id === 'magic') {
        const box = actor.getBoundingClientRect();
        next.classList.toggle('face-left', box.left > innerWidth / 2);
      }
      if (!next.isConnected) actor.append(next);
      const ended = () => {
        if (!pending) play(rest());
      };
      next.onerror = () => {
        if (!pending) fail();
      };
      if (!reduced.matches) {
        if (idle) {
          next.onended = ended;
          await next.play();
        } else {
          // A looping WebP has no ended event. Keep an active resting loop
          // mounted instead of repeatedly decoding it at the loop boundary.
          const boundary = () => {
            if (pending || ticket !== epoch) return;
            if (id === rest()) timer = setTimeout(boundary, duration[id] || 10042);
            else ended();
          };
          timer = setTimeout(boundary, duration[id] || 10042);
        }
      }
    } catch {
      fail();
    }
    function fail() {
      if (ticket !== epoch) return;
      pending = null;
      if (idle) {
        idle = null;
        play(id);
      } else if (id !== 'idle') play('idle');
      else stop();
    }
  }

  return {
    update(show, dragging) {
      held = dragging;
      if (visible === show) return;
      visible = show;
      if (show) play(rest());
      else stop();
    },
    restart() {
      stop();
      if (visible) play(rest());
    },
    drag(down) {
      held = down;
      play(held ? 'grab' : 'tail');
    },
    react(id) {
      if (!held && !reduced.matches) play(id);
    },
    hover() {
      if (!held && !pending && current?.dataset.clip === 'idle' && !reduced.matches) play('wave');
    },
  };
}

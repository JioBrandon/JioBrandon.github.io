import { reduced } from './core.js';

// Landmarks are in the source artwork's own coordinate system. Layer the
// bangs, face and eyes over a fixed torso, rotating around the collar.
const rigs = {
  maid: {
    w: 400,
    h: 600,
    pivot: [201, 277],
    hair: 'M0 0 H400 V248 L306 248 L292 202 L277 250 L241 280 Q200 291 161 280 L124 249 L109 202 L92 249 H0Z',
    eyes: [
      [159, 228, 14, 17],
      [235, 228, 14, 17],
    ],
  },
  dragon: {
    w: 561,
    h: 638,
    pivot: [270, 310],
    hair: 'M0 0 H561 V283 L413 278 L398 236 L370 268 Q327 319 268 318 Q191 318 155 270 L138 229 L121 271 H0Z',
    eyes: [
      [212, 268, 15, 14],
      [318, 265, 15, 14],
    ],
  },
};
const clamp = (n) => Math.max(-1, Math.min(1, n));
export function portrait(canvas) {
  const ctx = canvas.getContext('2d');
  const images = {};
  let rig, image, hair, raf, eyelid, timer;
  let eyeX = 0,
    eyeY = 0,
    x = 0,
    y = 0,
    targetX = 0,
    targetY = 0;
  function draw() {
    raf = 0;
    if (!image || document.hidden || !canvas.getClientRects().length) return;
    const {
      w,
      h,
      pivot: [cx, cy],
    } = rig;
    eyeX += (targetX - eyeX) * 0.3;
    eyeY += (targetY - eyeY) * 0.3;
    x += (targetX - x) * 0.105;
    y += (targetY - y) * 0.105;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    const body = new Path2D(hair);
    body.rect(0, 0, w, h);
    ctx.clip(body, 'evenodd');
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();

    // A small overlap under the neck and hairline prevents clear seams as
    // the head rotates away from the torso.
    ctx.save();
    ctx.clip(
      new Path2D(
        rig === rigs.maid
          ? 'M91 196 L126 233 Q197 296 266 233 L302 196 L302 277 L91 277 Z'
          : 'M135 237 L167 252 Q271 310 382 252 L408 237 L408 316 L135 316 Z'
      )
    );
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(x * 0.046);
    ctx.transform(1 - Math.abs(x) * 0.024, 0, -x * 0.022, 1 - y * 0.02, 0, y * 1.5);
    ctx.translate(-cx, -cy);
    ctx.clip(hair);
    ctx.drawImage(image, 0, 0, w, h);
    for (const [px, py, rx, ry] of rig.eyes) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();
      if (eyelid) {
        ctx.fillStyle = rig === rigs.maid ? '#ffe9df' : '#fbf1f3';
        ctx.fillRect(px - rx, py - ry, rx * 2, ry * 2);
        ctx.strokeStyle = '#302440';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px - rx, py);
        ctx.quadraticCurveTo(px, py + 8, px + rx, py);
        ctx.stroke();
      } else {
        ctx.drawImage(image, eyeX * 3.8, eyeY * 2.9, w, h);
      }
      ctx.restore();
    }
    ctx.restore();
    if (Math.abs(x - targetX) + Math.abs(y - targetY) > 0.003) schedule();
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function rest() {
    targetX = targetY = 0;
    schedule();
  }
  function blink() {
    clearTimeout(timer);
    eyelid = !eyelid && !document.hidden && !reduced.matches;
    schedule();
    timer = setTimeout(blink, eyelid ? 105 : 3500 + Math.random() * 3800);
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' || reduced.matches || e.buttons || !image) return;
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      targetX = clamp((e.clientX - r.x - r.width / 2) / Math.max(240, innerWidth * 0.47));
      targetY = clamp((e.clientY - r.y - r.height * 0.38) / Math.max(180, innerHeight * 0.49));
      schedule();
    },
    { passive: true }
  );
  document.documentElement.addEventListener('pointerleave', rest);
  window.addEventListener('blur', rest);
  reduced.addEventListener('change', rest);
  document.addEventListener('visibilitychange', rest);
  timer = setTimeout(blink, 4200);
  return {
    async show(id) {
      const img = (images[id] ||= new Image());
      if (!img.src || !img.naturalWidth) img.src = '/assets/jio/' + id + '.webp';
      await img.decode();
      rig = rigs[id];
      image = img;
      canvas.width = rig.w;
      canvas.height = rig.h;
      hair = new Path2D(rig.hair);
      rest();
    },
    refresh: schedule,
  };
}

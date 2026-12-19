'use strict';

// Optional local media conversion for browsers that discard WebM transparency.
// Requires FFmpeg with the libvpx VP9 decoder and the blog's sharp dependency.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');
const root = path.join(__dirname, '../source/assets/jio/fish');
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
async function convert(id) {
  // Remove only transparent margins, preserving the 1:1 scale and common
  // foot anchor. The widest clip (magic) extends to x=524 in the 640px frame.
  const bytes = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-c:v',
      'libvpx-vp9',
      '-i',
      path.join(root, id + '.webm'),
      '-vf',
      'crop=420:320:110:20',
      '-vsync',
      '0',
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: 160 * 1024 * 1024 }
  );
  const count = bytes.length / (420 * 320 * 4);
  const fps = id === 'tail' ? 20 : 24;
  const ms = (n) => Math.round((n * 1000) / fps);
  const delay = Array.from({ length: count }, (_, i) => ms(i + 1) - ms(i));
  const input = sharp(bytes, { raw: { width: 420, height: 320 * count, pageHeight: 320, channels: 4 } });
  const encoded = await input
    .webp({ quality: 90, effort: 2, alphaQuality: 100, loop: 0, delay })
    .toBuffer();
  const info = await sharp(encoded, { animated: true }).metadata();
  if (!info.hasAlpha || info.pageHeight !== 320 || info.delay.reduce((a, b) => a + b) !== ms(count))
    throw Error('动画校验失败 ' + id);
  fs.writeFileSync(path.join(root, 'hd_' + id + '.webp'), encoded);
  if (id === 'idle') await sharp(encoded).toFile(path.join(root, 'hd_still.webp'));
  console.log(id, count, ms(count), encoded.length);
}
(async () => {
  for (const id of [
    'idle',
    'magic',
    'wave',
    'pet',
    'radar',
    'tail',
    'grab',
    'code',
    'happy',
    'dance',
    'cat',
  ])
    await convert(id);
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

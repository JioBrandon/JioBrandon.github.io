'use strict';

// Copy media only. No desktop plugin scripts are run. Sources and exact
// versions used in this trial are recorded in the project README.
const path = require('node:path');
const fs = require('node:fs');
const [so1Root, petRoot] = process.argv.slice(2);
if (!so1Root || !petRoot) throw Error('请依次提供 so1_dafeiyu 和 dsh-pet 的本地仓库路径');
const so1 = path.join(so1Root, 'so1_dafeiyu_inbox');
const pet = path.join(petRoot, 'dsh-pet');
const output = path.join(__dirname, '../source/assets/jio/fish');
const extras = { magic: '小小魔法-开合', radar: '呆毛雷达', tail: '尾巴一弹', happy: '收好啦等夸' };
const daily = {
  idle: '待机呼吸休闲',
  wave: '点击回应-元气挥手',
  pet: '点击回应-挠痒咯咯笑',
  grab: '被鼠标拖拽悬空反馈',
  code: '写代码',
  cat: '撸猫',
  dance: '轻快摇摆舞',
};
const files = new Map();
for (const [folder, actions] of [
  [path.join(so1, 'assets'), extras],
  [path.join(pet, 'assets/webm'), daily],
]) {
  for (const [id, name] of Object.entries(actions)) {
    const data = fs.readFileSync(path.join(folder, name + '.webm'));
    if (data.readUInt32BE(0) !== 0x1a45dfa3) throw Error('无效 WebM 文件 ' + name);
    files.set(id + '.webm', data);
  }
}
fs.mkdirSync(output, { recursive: true });
for (const [name, data] of files) fs.writeFileSync(path.join(output, name), data);
console.log('已导入大肥鱼视频，请保留目录内的来源说明。');

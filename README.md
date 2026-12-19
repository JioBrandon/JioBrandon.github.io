# Jio_Brandon’s Blog · v2.2

以 Hexo 和 Fluid 生成静态页面，Express 提供在线编辑和公开游戏、追番数据。开发使用 `src/frontend/blog` 中的源码。仓库根目录的 HTML 是旧版文件。

## 本地运行

建议使用 Node.js 22，与 GitHub Actions 一致。在仓库根目录执行以下命令。

```sh
cd src/frontend/blog
npm ci
npm run build
npm run admin
```

打开 [本机博客](http://127.0.0.1:3000/)。该端口同时提供页面与接口。改前端时可以改用 `npm run dev`，在 [Hexo 预览](http://127.0.0.1:4000/) 查看，后台仍使用 3000 端口。修改模板、配置或生成脚本后重新启动预览。

首次设置或更换管理员密码使用 `npm run init-password`。已有账号无需重置。运行时从 `src/frontend/blog/.env` 读取以下变量，服务进程的环境变量优先。修改后重启后台。

| 变量 | 用途 |
| --- | --- |
| ADMIN_PASSWORD_HASH | 由初始化工具生成的密码哈希 |
| JWT_SECRET | 会话签名用随机值。省略时重启会让旧会话失效 |
| ADMIN_HOST、ADMIN_PORT | 开发默认监听 127.0.0.1 的 3000 端口 |
| STEAM_API_KEY | 本地开发时，修改 `.env` 后下次刷新游戏库即生效。由启动环境指定密钥或运行在生产环境时仍需重启后台。没有可用密钥时保留快照 |
| STEAM_PROXY、BANGUMI_PROXY | 分别为 Steam 和 Bangumi 后台请求指定代理地址。未设置时，macOS 开发服务启动时读取系统已启用的 127.0.0.1 HTTPS 代理，生产环境默认直连。显式留空可强制直连。`npm run update-steam` 沿用 Steam 设置 |
| BLOG_AUTO_PUSH | 仅生产模式且值为 true 时自动发布。PM2 生产配置沿用自动推送，可显式设为 false |

## 使用与维护

- 首页滚到 Bento 卡片区后出现唱片和看板娘。点唱片展开，主动播放后在同一标签页内连续听歌。「关于」页直接使用内嵌音乐盒。整页重载后需手动继续播放。
- 点击大肥鱼可摸头、选择动作或隐藏。隐藏后点右侧星标恢复。可直接拖动，键盘聚焦角色后用方向键移动，按 + 或 − 缩放，按 Home 恢复默认位置和大小。
- 按 Ctrl / Cmd + Shift + A 登录。触屏可快速连点页脚作者名五次。管理入口在桌面右下角，窄屏在导航栏旁。文章编辑支持 Ctrl / Cmd + S，未保存时关闭会提示。
- 名片、技术、兴趣和歌单由 `source/_data/profile.json` 管理，附加介绍在 `source/about/index.md`。兴趣标签未匹配文章时仅展示。管理面板可修改头像、图标、背景和友链，上传文件在服务端重新编码为 WebP。
- Steam 和 Bangumi 账号 ID 在 `_config.yml`。未配置独立 API 的 `*.github.io` 站点直接展示构建快照。其他环境每次进入关于页时分别请求 `/api/public/steam` 和 `/api/public/bangumi`。手动刷新按钮仅在管理员登录后显示，刷新只更新当前浏览器中的展示。要更新构建时的公开快照可分别运行 `npm run update-steam`、`npm run update-bangumi` 再构建。将资料转为私密时也应清理已发布的旧快照并重新构建。

### 看板娘素材

本期只展示高清大肥鱼。待机、悬停挥手、拖动、摸头和八个可点播动作共用 11 段透明短片。展开或收起菜单不打断当前动作。素材在 `source/assets/jio/fish/`，随静态站点构建，按需加载。优先播放透明 WebM，不支持透明视频时使用同一动作的 WebP 版本。

素材来自 [so1lab/so1_dafeiyu](https://github.com/so1lab/so1_dafeiyu/tree/34fa8906458961ad4e71c3fce67b726beb22ce54) 和 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet/tree/41adc398ee51c7cd966e01f8d97a906c7a363199)。请保留 [素材署名](src/frontend/blog/source/assets/jio/fish/credits.txt)，遵照[插件素材说明](https://github.com/so1lab/so1_dafeiyu/blob/master/so1_dafeiyu_inbox/README.md#许可与素材)与[上游要求](https://github.com/PC2005-cloud/dsh-pet/blob/41adc398ee51c7cd966e01f8d97a906c7a363199/dsh-pet/README.md)，禁止商用，公开二创须署名。

仅在更新素材时需要从 `src/frontend/blog` 运行 `node tools/preview-so1.cjs /本地路径/so1_dafeiyu /本地路径/dsh-pet`，再执行 `node tools/preview-so1-webp.cjs`。转码需要支持 libvpx-vp9 的 FFmpeg，可用 `FFMPEG_PATH` 指定。

## 验证

```sh
npm test
npm run preview:test
```

测试会在临时目录构建副本，使用模拟游戏和追番数据，不使用真实管理员账号，不向 Git 推送。交互预览地址为 [隔离测试站](http://127.0.0.1:43918/)，仅该临时站点的密码为 `jio-demo`。关闭进程后编辑内容会被清除。

## 发布

- 同域部署时由 HTTPS 反向代理提供页面及 `/api/`。使用仓库的 PM2 配置前确认服务器路径与工作分支，生产后台应在独立的干净 master 检出中运行。
- GitHub Pages 部署时，在仓库 Actions 变量中设置 `JIO_PUBLIC_API`，内容为独立 HTTPS 服务的源地址，不带 `/api`。也可设置 `_config.yml` 的 `public_api`。未设置时默认请求同域。仅有静态托管无法运行动态接口。
- 保存操作先写源文件，再排队构建。生产自动发布只处理本次保存涉及的文件，推送目标为 master。Actions 将静态产物发布至 main。面板区分保存、构建、推送与失败，推送成功时仍需等待部署。不要直接编辑发布目录。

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
| STEAM_API_KEY | 仅运行时请求 Steam 时使用。没有可用密钥时保留快照 |
| BLOG_AUTO_PUSH | 仅生产模式且值为 true 时自动发布。PM2 生产配置沿用自动推送，可显式设为 false |

## 使用与维护

- 首页滚到 Bento 卡片区后出现唱片和看板娘。点唱片展开，主动播放后在同一标签页内连续听歌。「关于」页直接使用内嵌音乐盒。整页重载后需手动继续播放。
- 拖动角色可更换位置。点击角色后从设置中调整大小、恢复自动适配或隐藏，点击右侧星标可恢复。试着问「这个博客是谁做的？」。目前只有本地互动和彩蛋，没有模型调用。
- 按 Ctrl / Cmd + Shift + A 登录。触屏可快速连点页脚作者名五次。管理入口在桌面右下角，窄屏在导航栏旁。文章编辑支持 Ctrl / Cmd + S，未保存时关闭会提示。
- 名片、技术、兴趣和歌单由 `source/_data/profile.json` 管理，附加介绍在 `source/about/index.md`。兴趣标签未匹配文章时仅展示。管理面板可修改头像、图标、背景和友链，上传文件在服务端重新编码为 WebP。
- Steam 和 Bangumi 账号 ID 在 `_config.yml`。关于页每次进入时分别请求 `/api/public/steam` 和 `/api/public/bangumi`。网络异常会标记上次更新时间或离线快照。要更新构建时的公开快照可分别运行 `npm run update-steam`、`npm run update-bangumi` 再构建。将资料转为私密时也应清理已发布的旧快照并重新构建。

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

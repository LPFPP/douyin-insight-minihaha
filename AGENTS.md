# 工作区约定

## 抖音洞察插件：发版要主动询问

这个工作区维护 DSH 插件 `douyin-insight/`，发布链路是 GitHub → npm → 同事收到 Update。

- **当 `douyin-insight/` 有未提交改动，或刚完成一次插件功能修改时，主动问用户是否要「全网更新」。** 不要等用户想起来。
- 「全网更新」指运行 `node scripts/ship.mjs`：升版本 → 提交 → 打 tag → 推送 → GitHub Actions 用 OIDC 发布到 npm → 建 Release。全程约 2–4 分钟。
- **未经用户确认，不要自行发版。** 发版前先 `git status --short` 看一眼改动范围，简要说明改了什么、准备升到什么版本。
- 发版完成后，把版本号、npm 链接、Release 链接告诉用户，并提醒：同事打开/刷新插件页才会看到 Update，点完需要重启 DSH。
- 只想检查、不发版时，用 `node scripts/ship.mjs --no-watch` 也只做推送；纯检查请用 `git status`。

## 相关路径

- 插件源码：`douyin-insight/`
- 发版脚本：`scripts/release.mjs`（升版本+打包）、`scripts/ship.mjs`（一句话发版）、`scripts/push.mjs`（推送）
- 分发说明：`更新与分发.zh.md`

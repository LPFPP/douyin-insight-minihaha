# 抖音洞察 · DSH 插件

DeepSeek Harness（DSH）插件：抖音**关键词取数**、**链接取数**、**批量评论采集**，三个页面都能一键导出 CSV。

装好后左侧边栏出现「抖音洞察」面板：

| 页面 | 能做什么 |
| --- | --- |
| 关键词取数 | 按关键词搜索，自动补全播放量，可按点赞/发布时间筛选，最多 1000 条；可选同时采集评论 |
| 链接取数 | 批量粘贴链接或 `aweme_id`，读取播放/点赞/评论/收藏/转发/粉丝 |
| 评论采集 | 批量导入链接或 Excel/CSV，采集主评 + 子评（点赞、IP、时间、是否作者） |
| 设置 | 网关地址、搜索/视频数据/评论三把 Key、额度与本机调用量 |

Agent 工具：`douyin_search`、`douyin_video`、`douyin_comments`、`douyin_monitor`（含 T+n 监控与爆款拆解）。

## 安装

需要 DSH 0.2.2 或更新版本。已发布到 npm：<https://www.npmjs.com/package/dsh-plugin-douyin-insight>

### 方式一：填包名（推荐，支持应用内更新）

DSH → **Settings → Plugins → Add plugin**，填入：

```
dsh-plugin-douyin-insight
```

装好后，新版本发布会自动显示 **Update**，点一下即可升级。

### 方式二：tarball 链接

不想用 npm 的机器，粘贴 Release 里的固定链接：

```
https://github.com/LPFPP/douyin-insight-minihaha/releases/latest/download/douyin-insight.tgz
```

用链接安装的副本不会出现应用内 Update，升级时先 Remove 再粘新链接。

### 方式三：git clone（能用 `git pull` 更新）

```bash
git clone https://github.com/LPFPP/douyin-insight-minihaha.git ~/tools/douyin-insight-minihaha
```

DSH → **Settings → Plugins → Add plugin**，选择

```
~/tools/douyin-insight-minihaha/douyin-insight
```

新开一个会话，面板和工具即可用。详细步骤见 [INSTALL.zh.md](INSTALL.zh.md)。

> 本地目录安装是**链接**方式：装好后不要移动或删除这个文件夹，否则插件失效。

### 方式四：下载 zip

到 [Releases](https://github.com/LPFPP/douyin-insight-minihaha/releases) 下载 zip，解压后选里面的 `douyin-insight` 目录安装。

## 首次配置

面板 →「设置」→ 填网关地址和三把 Key（**搜索 / 视频数据 / 评论，不能混用**）→ 点「测试三个 Key」。
剩余额度会显示在下方「Key 使用情况」。

## 目录

```
douyin-insight/      插件本体（安装时选这个目录）
scripts/release.mjs  发版脚本：升版本、打包、生成校验值
INSTALL.zh.md        DSH 安装与首次使用说明
更新与分发.zh.md      分发给同事后的更新机制（npm / Git / 市场索引 / zip）
```

## 发版（维护者）

推 tag 即可，GitHub Actions 会自动打包、发布 npm、创建 Release（走 npm 可信发布 OIDC，仓库里不存任何 token）：

```bash
node scripts/release.mjs --bump patch
git add -A && git commit -m "release 1.5.2"
git tag v1.5.2 && git push origin main --tags
```

> 发布后 npm registry 需要一两分钟才显示新版本，属正常现象。

手动在本机发布（不等 CI）也可以：

```bash
node scripts/publish.mjs
node scripts/push.mjs --tag v1.5.2
```

产物 `dsh-plugin-douyin-insight-<版本>.zip / .tgz` 在仓库根目录，未纳入版本控制；需要归档时上传到 GitHub Releases。

## 说明与边界

- 数据来自可配置的第三方网关，三把 Key 按接口分别校验；本插件不内置任何 Key。
- 只采集公开视频的指标、评论与元数据，不下载视频文件。
- 评论采集逐条翻页，链接多时较慢；建议先用 3–5 条试跑。
- 分享短链遇到抖音验证页时，改用完整链接 `https://www.douyin.com/video/<aweme_id>`。

## License

MIT

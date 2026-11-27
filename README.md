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

需要 DSH 0.2.2 或更新版本。

### 方式一：Add plugin 直接粘贴（最快）

DSH → **Settings → Plugins → Add plugin**，把下面这条链接粘进包名字段，点 **Install**：

```
https://github.com/LPFPP/douyin-insight-minihaha/releases/latest/download/douyin-insight.tgz
```

装完新开一个会话即可。`latest` 始终指向最新版本；要固定版本就把文件名换成 `dsh-plugin-douyin-insight-1.5.1.tgz` 并改用 `/download/v1.5.1/` 路径。

> 用链接安装的副本**不会出现应用内 Update**：升级时先 Remove，再粘贴最新链接重装。想要「点一下更新」，见 [更新与分发.zh.md](更新与分发.zh.md) 里的 npm registry 方案。

### 方式二：包名安装（发布到 npm 后，支持应用内更新）

```
dsh-plugin-douyin-insight
```

装好后，插件页会在有新版本时显示 **Update**，点一下即可升级，不需要重新粘贴链接。
（首次发布到 npm 之后此方式才可用。）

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

## 更新

```bash
cd ~/tools/douyin-insight-minihaha
git pull --ff-only
```

完全退出并重启 DSH，新版本生效。数据在 profile 的 `plugin-data/douyin-insight/`，更新不会丢。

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

```bash
node scripts/release.mjs --bump patch   # 升版本 + 打 zip/tgz
node scripts/publish.mjs                # 发布到 npm，同事端出现 Update
git add -A && git commit -m "release 1.5.2"
node scripts/push.mjs --tag v1.5.2      # 推送源码和 tag
```

产物 `dsh-plugin-douyin-insight-<版本>.zip / .tgz` 在仓库根目录，未纳入版本控制；需要归档时上传到 GitHub Releases。

## 说明与边界

- 数据来自可配置的第三方网关，三把 Key 按接口分别校验；本插件不内置任何 Key。
- 只采集公开视频的指标、评论与元数据，不下载视频文件。
- 评论采集逐条翻页，链接多时较慢；建议先用 3–5 条试跑。
- 分享短链遇到抖音验证页时，改用完整链接 `https://www.douyin.com/video/<aweme_id>`。

## License

MIT

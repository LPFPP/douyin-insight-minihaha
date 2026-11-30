# 抖音洞察插件 · DSH 版安装说明

这是一个 **DeepSeek Harness（DSH）插件**。解压后把 `douyin-insight` 文件夹交给 DSH，左侧边栏就会出现「抖音洞察」面板：

- 关键词取数、链接取数、批量评论采集，三个页面都能一键导出 CSV
- 设置页填三把 Key（搜索 / 视频数据 / 评论），并显示各自剩余额度
- 安装完成后该 **profile 下所有 Agent** 共享工具与数据

不需要装 Node、不需要 npm install，DSH 自带运行时。

---

## 前置条件

- DSH **0.2.2 或更新版本**
- 三个可用的网关 Key：**搜索 Key、视频数据 Key、评论 Key**（分别填，不能混用）

---

## 安装（任选一种）

### 最省事：Add plugin 填包名

DSH → **Settings → Plugins → Add plugin**，填入：

```
dsh-plugin-douyin-insight
```

点 **Install**，装完新开会话即可。以后插件有新版本，插件页会显示 **Update**，点一下就能升级。

> 如果之前用 zip/文件夹装过，先 Remove 掉旧版再按包名装；否则旧链接指向的目录被删/移动后会报 `ENOENT`。
>
> 没有 npm 账号或网络受限时，也可以粘这个 tarball 链接安装：
> `https://github.com/LPFPP/douyin-insight-minihaha/releases/latest/download/douyin-insight.tgz`
> 用链接装不会出现应用内 Update，升级要先 Remove 再装。

### 方式 A：界面点三下

1. 解压 `dsh-plugin-douyin-insight-1.5.1.zip`，得到 `dsh-plugin-douyin-insight-1.5.1` 文件夹，里面的 `douyin-insight` 就是插件目录。
   **请解压到固定位置**（例如「文档/tools」），装好后不要移动或删除——本地目录安装是链接方式，移走插件就会失效。
2. 打开 DSH：**Settings（设置）→ Plugins（插件）→ Add plugin（添加插件）**。
3. 选中 `douyin-insight` 文件夹（选文件夹本身，不是里面的某个文件）。

回到插件列表，能看到 `dsh-plugin-douyin-insight` 且处于启用状态就装好了。

### 方式 B：交给 DSH 里的 Agent

把 `douyin-insight` 的**绝对路径**发给任意 Agent，说：

> 用插件管理器把 `<绝对路径>/douyin-insight` 安装为 bundle 并启用。

对应调用是 `plugin_manager` → `action: install_bundle`、`target: <绝对路径>`。
Windows 路径示例：`D:\tools\douyin-insight`。

### 方式 C：npm 包（拿到的是 .tgz 时）

```bash
tar -xzf dsh-plugin-douyin-insight-1.5.1.tgz
```

解压出的 `package` 目录就是插件目录，按方式 A 或 B 安装即可。

> 如果之前装过旧版本：替换安装后 **重启 DSH**，新的插件代码才会加载；已有数据不受影响。

---

## 装完第一次用（5 步）

1. **新开一个会话**（让 Agent 拿到新工具）。
2. 左侧边栏点「**抖音洞察**」。
3. 进「**设置**」页：填数据接口地址（默认 `http://115.190.137.33:10158`）和三把 Key，保存。
4. 点「**测试三个 Key**」，确认都能通；下方「Key 使用情况」能看到剩余额度。
5. 去「关键词取数」搜一次，或「链接取数」粘一条链接，验证出数后即可导出 CSV。

三把 Key 分别对应三个接口，填错位置会报“未配置 xxx Key”，按提示改即可。

---

## 说明

- **安装单位是 profile**：装好后该 profile 下所有 Agent 共享同一份工具与数据；换 profile 要重装。
- **数据位置**：`<DSH_PROFILE_DIR>/plugin-data/douyin-insight/douyin-insight.sqlite`。
- **监控能力**：面板只保留取数/采集/设置；单视频 T+n 曲线与监控通过 Agent 工具调用（`douyin_video`、`douyin_monitor`）。
- **评论采集偏慢**：子评论要逐条翻页，链接多时请先用 3–5 条试跑。
- 分享短链遇到抖音验证页时，改用完整链接 `https://www.douyin.com/video/<aweme_id>`。

---

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 插件列表里没有出现 | 确认选的是 `douyin-insight` 文件夹本身；确认 DSH ≥ 0.2.2 |
| 装完看不到「抖音洞察」 | 重启 DSH 并新开一个会话 |
| Agent 工具用不了 | 安装后必须新开会话；旧会话不会自动获得新工具 |
| 提示未配置 Key | 进面板「设置」分别填三把 Key，不要只填一把 |
| 报“调用次数已达到上线” | 该 Key 额度用尽，换 Key 或充值后重新保存 |
| 升级后行为没变 | 替换安装需要重启 DSH |
| 面板样式异常 | 主题 token 依赖 DSH 版本，先升级到最新 DSH |

---

## 附：对方不用 DSH？

交付 `douyin-insight-portable-1.0.0.zip`（通用版：命令行 + MCP + 本地 HTTP），
让对方把包里的 `AGENT.zh.md` 整份发给自己的 AI Agent 即可。本压缩包里的插件目录对非 DSH 用户无用。

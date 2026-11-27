#!/bin/bash
# 双击运行：升版本 → 提交 → 打 tag → 推送 → CI 自动发布到 npm
cd "$(dirname "$0")" || exit 1

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  for candidate in "$HOME/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi
  done
fi
if [ -z "$NODE_BIN" ]; then
  echo "找不到 node，请先安装 Node.js 24 或更新版本：https://nodejs.org/"
  read -n 1 -s -r -p "按任意键关闭窗口..."
  exit 1
fi

echo "抖音洞察 · 全网更新"
echo "项目目录：$(pwd)"
echo "Node：$NODE_BIN"
echo

# 只想检查环境、不真的发版：SHIP_TEST=1 ./全网更新.command
if [ "${SHIP_TEST:-0}" = "1" ]; then
  echo "[测试模式] 将执行：$NODE_BIN scripts/ship.mjs"
  exit 0
fi

"$NODE_BIN" scripts/ship.mjs
status=$?

echo
if [ "$status" -eq 0 ]; then
  echo "✅ 已发布完成。同事打开插件页应能看到 Update。"
else
  echo "❌ 发版失败（退出码 $status），请查看上面的错误信息。"
fi
read -n 1 -s -r -p "按任意键关闭窗口..."

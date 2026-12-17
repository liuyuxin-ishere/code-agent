#!/usr/bin/env bash
# 将 vscode-extension 打成 .vsix 并自动安装到 VS Code
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXT_DIR="$ROOT/vscode-extension"
OUT_DIR="$ROOT/dist"
mkdir -p "$OUT_DIR"

cd "$EXT_DIR"
echo ">> 打包扩展…"
npx --yes @vscode/vsce@latest package --out "$OUT_DIR" --allow-missing-repository 2>/dev/null \
  || npx --yes @vscode/vsce@latest package --out "$OUT_DIR"

VSIX=$(ls -t "$OUT_DIR"/zhima-assistant-*.vsix 2>/dev/null | head -1)
if [[ -z "$VSIX" ]]; then
  VSIX=$(ls -t "$OUT_DIR"/*.vsix 2>/dev/null | head -1)
fi
echo ""
echo "已生成: $VSIX"
echo ""

find_vscode_cli() {
  if command -v code >/dev/null 2>&1; then
    command -v code
    return 0
  fi
  local bundled="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
  if [[ -x "$bundled" ]]; then
    echo "$bundled"
    return 0
  fi
  return 1
}

VSCODE_CLI=""
if path=$(find_vscode_cli); then
  VSCODE_CLI="$path"
fi

if [[ -z "$VSCODE_CLI" ]]; then
  echo "未找到 VS Code 命令行工具，已跳过自动安装。"
  echo ""
  echo "【macOS】在 VS Code 中："
  echo "  Cmd+Shift+P → Shell Command: Install 'code' command in PATH → 回车"
  echo "  然后执行: code --install-extension \"$VSIX\" --force"
  echo ""
  echo "或图形界面：扩展 → ⋯ → Install from VSIX… → 选择上述文件"
  exit 0
fi

echo ">> 安装到 VS Code: $VSCODE_CLI"
"$VSCODE_CLI" --install-extension "$VSIX" --force
echo ">> 完成。请完全退出并重新打开 VS Code，左侧活动栏点「智码助手」即可。"

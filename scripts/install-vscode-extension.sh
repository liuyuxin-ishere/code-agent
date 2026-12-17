#!/usr/bin/env bash
# 打包并安装智码助手扩展到本机 VS Code（macOS / Linux / Windows Git Bash）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec "$ROOT/scripts/package-vscode-extension.sh"

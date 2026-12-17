#!/usr/bin/env bash
# 将 Superpowers 插件克隆到 vendor/superpowers，供 --plugin-dir 离线加载。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="$ROOT/vendor/superpowers"
VERSION="${SUPERPOWERS_VERSION:-v5.1.0}"
REPO="${SUPERPOWERS_REPO:-https://github.com/obra/superpowers.git}"

if [[ -f "$TARGET/.claude-plugin/plugin.json" ]]; then
  echo ">> Superpowers 已就绪: $TARGET"
  exit 0
fi

mkdir -p "$ROOT/vendor"
echo ">> 克隆 Superpowers ${VERSION} …"
git clone --depth 1 --branch "$VERSION" "$REPO" "$TARGET"
echo ">> 完成: $TARGET"

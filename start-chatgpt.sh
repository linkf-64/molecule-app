#!/bin/sh
set -eu
cd "$(dirname "$0")"
node -e 'if (+process.versions.node.split(".")[0]<22) throw Error("Use Node 22 or later")'
rev=0a36fefeb913055c8c7a1a29b63d82b96b2e841a
kit="${XDG_DATA_HOME:-$HOME/.local/share}/molecule-viewer/$rev"
if [ ! -f "$kit/.built" ]; then
  if [ ! -d "$kit/.git" ]; then
    git clone https://github.com/openai/sign-in-with-chatgpt-devkit.git "$kit"
  fi
  (cd "$kit"
   git checkout --detach "$rev"
   npm ci -w @siwc/local --include-workspace-root --ignore-scripts --no-audit --no-fund
   npm run build -w @siwc/local
   touch .built)
fi
export CHATGPT_KIT="$kit/packages/local/dist/index.js"
exec node ai.js

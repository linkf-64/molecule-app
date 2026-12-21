#!/bin/sh
set -eu
cd "$(dirname "$0")"
envdir="${XDG_DATA_HOME:-$HOME/.local/share}/molecule-viewer/mmff-2026-9-3"
if [ ! -x "$envdir/bin/python" ]; then
  python3 -m venv "$envdir"
fi
export MOL_PYTHON="$envdir/bin/python"
if ! "$MOL_PYTHON" -I -c 'from rdkit.Chem import rdForceFieldHelpers' 2>/dev/null; then
  "$MOL_PYTHON" -m pip install --only-binary=:all: rdkit==2026.9.3
fi
if [ "${1:-}" = "--chatgpt" ]; then exec sh ./start-chatgpt.sh; fi
exec node ai.js

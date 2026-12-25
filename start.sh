#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

: "${OPENCODE_WEB_DIR:?OPENCODE_WEB_DIR must point to the worker metadata directory}"
PORT="${PORT:-3000}"
STATIC_DIR="$PROJECT_DIR/dist"
export PORT STATIC_DIR

if [[ -f package.json ]]; then
  if [[ -f package-lock.json ]]; then
    /usr/bin/time -p npm ci
  else
    /usr/bin/time -p npm install
  fi
else
  /usr/bin/time -p node --version
fi

/usr/bin/time -p node --check server.js
/usr/bin/time -p node --check app.js
/usr/bin/time -p mkdir -p "$STATIC_DIR"
/usr/bin/time -p cp index.html app.js style.css "$STATIC_DIR/"
/usr/bin/time -p mkdir -p "$OPENCODE_WEB_DIR"
PROJECT_DIR="$PROJECT_DIR" OPENCODE_WEB_DIR="$OPENCODE_WEB_DIR" STATIC_DIR="$STATIC_DIR" /usr/bin/time -p node -e 'const fs=require("node:fs"); const path=require("node:path"); const out=path.join(process.env.OPENCODE_WEB_DIR,"deployment-output.json"); fs.writeFileSync(out, JSON.stringify({project:process.env.PROJECT_DIR,directory:process.env.STATIC_DIR})+"\n")'
/usr/bin/time -p node server.js
#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

: "${CAPTURE_URL:?CAPTURE_URL must be an absolute preview URL}"
: "${CAPTURE_DIR:?CAPTURE_DIR must be set}"
: "${RUNTIME_DIR:?RUNTIME_DIR must point to the browser capture runtime}"
CAPTURE_READY_SELECTOR="${CAPTURE_READY_SELECTOR:-#app > main}"
CAPTURE_STRICT=1
export CAPTURE_READY_SELECTOR CAPTURE_STRICT

/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
/usr/bin/time -p node "$RUNTIME_DIR/scripts/default-capture.mjs"

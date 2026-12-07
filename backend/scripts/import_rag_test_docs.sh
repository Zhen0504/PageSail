#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
BACKEND_DIR="${ROOT_DIR}/backend"

if [[ -x "${BACKEND_DIR}/.venv/bin/python" ]]; then
  PYTHON_BIN="${BACKEND_DIR}/.venv/bin/python"
elif [[ -f "${BACKEND_DIR}/.venv/Scripts/python.exe" ]]; then
  PYTHON_BIN="${BACKEND_DIR}/.venv/Scripts/python.exe"
elif command -v python >/dev/null 2>&1; then
  PYTHON_BIN="python"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
else
  echo "[ERROR] Python not found. Please install Python or create backend/.venv first."
  exit 1
fi

exec "${PYTHON_BIN}" "${BACKEND_DIR}/scripts/import_rag_test_docs.py" "$@"

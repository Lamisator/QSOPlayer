#!/usr/bin/env bash
# setup.sh WORK – make sure everything the pipeline needs is there (idempotent, any machine).
#   WORK/venv        Python with faster-whisper, Resemblyzer (CPU torch)
#   ~/sdk/go         Go toolchain (installed if missing – it vanishes on environment resets)
#   QSOPlayer        source in $QSOPLAYER_DIR, else /workspace/qsoplayer, else cloned from GitHub
#   WORK/env.sh      QSOPLAYER (binary), QSO_LIBRARY, PY – source it before every step
set -euo pipefail
WORK=$(mkdir -p "${1:?usage: setup.sh WORK}" && cd "$1" && pwd)
REPO_SSH=git@github.com:Lamisator/QSOPlayer.git
REPO_HTTPS=https://github.com/Lamisator/QSOPlayer.git

if ! "$WORK/venv/bin/python" -c "import faster_whisper, resemblyzer, torch" 2>/dev/null; then
  echo "== Python venv (a few minutes the first time)"
  python3 -m venv "$WORK/venv"
  "$WORK/venv/bin/pip" install -q --upgrade pip
  "$WORK/venv/bin/pip" install -q faster-whisper numpy
  "$WORK/venv/bin/pip" install -q torch --index-url https://download.pytorch.org/whl/cpu
  "$WORK/venv/bin/pip" install -q resemblyzer 2>&1 | grep -v DEPRECATION || true
fi
"$WORK/venv/bin/python" -c "import faster_whisper, resemblyzer; print('python ok')"

GO="$HOME/sdk/go/bin/go"
if ! command -v go >/dev/null && [ ! -x "$GO" ]; then
  echo "== Go toolchain"
  ver=$(curl -sSL 'https://go.dev/dl/?mode=json' | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['version'])")
  os=$(uname -s | tr A-Z a-z); arch=$(uname -m); case $arch in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; esac
  mkdir -p "$HOME/sdk"
  curl -sSL "https://go.dev/dl/${ver}.${os}-${arch}.tar.gz" | tar -C "$HOME/sdk" -xz
fi
command -v go >/dev/null && GO=$(command -v go)
"$GO" version

# QSOPlayer source: an existing checkout wins (it may hold unpushed work), else a managed clone
if [ -z "${QSOPLAYER_DIR:-}" ]; then
  if [ -f /workspace/qsoplayer/go.mod ]; then QSOPLAYER_DIR=/workspace/qsoplayer
  else QSOPLAYER_DIR="$HOME/.local/share/qsoplayer/src"; fi
fi
if [ ! -f "$QSOPLAYER_DIR/go.mod" ]; then
  echo "== cloning QSOPlayer into $QSOPLAYER_DIR"
  mkdir -p "$(dirname "$QSOPLAYER_DIR")"
  git clone -q "$REPO_SSH" "$QSOPLAYER_DIR" 2>/dev/null || git clone -q "$REPO_HTTPS" "$QSOPLAYER_DIR" || {
    echo "could not clone QSOPlayer – this machine needs GitHub access to Lamisator/QSOPlayer (SSH key or 'gh auth login')" >&2
    exit 1; }
elif [ "$QSOPLAYER_DIR" = "$HOME/.local/share/qsoplayer/src" ]; then
  git -C "$QSOPLAYER_DIR" pull -q --ff-only || echo "warning: could not update the QSOPlayer clone, using what is there"
fi
(cd "$QSOPLAYER_DIR" && "$GO" build -o qsoplayer . )
QSOPLAYER="$QSOPLAYER_DIR/qsoplayer"
"$QSOPLAYER" version

if [ -z "${QSO_LIBRARY:-}" ]; then
  if [ -d /workspace ]; then QSO_LIBRARY=/workspace/qso-library; else QSO_LIBRARY="$HOME/qso-library"; fi
fi
mkdir -p "$QSO_LIBRARY"

cat > "$WORK/env.sh" <<EOF
export QSOPLAYER="$QSOPLAYER"
export QSO_LIBRARY="$QSO_LIBRARY"
export PY="$WORK/venv/bin/python"
export WORK="$WORK"
EOF
echo "setup ok – source $WORK/env.sh (QSOPLAYER=$QSOPLAYER, QSO_LIBRARY=$QSO_LIBRARY)"
[ -f "$HOME/.config/qsoplayer/qrz.env" ] || echo "note: no QRZ login yet (~/.config/qsoplayer/qrz.env) – needed for pictures and names"

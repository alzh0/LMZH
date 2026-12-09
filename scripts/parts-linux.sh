#!/bin/bash
# Fetches the parts the Linux AppImage bundles into bin/, each checked against a fixed SHA-256:
# llama.cpp's Vulkan and processor engines (with the OpenMP library beside them), a standalone
# Python with NVIDIA SkillSpector (the same pinned libraries as on Windows), and the helper AI model.
# Run from the project folder on Linux (the automatic build does): bash scripts/parts-linux.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="$ROOT/tools/downloads/parts"
mkdir -p "$CACHE" "$ROOT/bin"
get() { # url sha256 -> prints the cached file
  local f="$CACHE/$(basename "$1")"
  if [ ! -f "$f" ] || ! echo "$2  $f" | sha256sum -c - > /dev/null 2>&1; then
    curl -fsSL -o "$f.part" "$1"
    echo "$2  $f.part" | sha256sum -c - > /dev/null
    mv "$f.part" "$f"
  fi
  echo "$f"
}
L=https://github.com/ggml-org/llama.cpp/releases/download/b13070
for kind in cpu vulkan; do
  if [ ! -x "$ROOT/bin/llama-$kind/llama-server" ]; then
    if [ $kind = cpu ]; then A=$(get $L/llama-b13070-bin-ubuntu-x64.tar.gz 868b606175d1022de0c6c8119748af9718ea63de8b92408075f12706a4191792)
    else A=$(get $L/llama-b13070-bin-ubuntu-vulkan-x64.tar.gz eb2142731986c3fcc9b3225e52cf173b3118f12423e783af07dc40a3cdbbfee8); fi
    mkdir -p "$ROOT/bin/llama-$kind" && tar -xzf "$A" -C "$ROOT/bin/llama-$kind" --strip-components=1
    cp -L "$(ldconfig -p | awk '/libgomp.so.1 .*x86-64/ {print $NF; exit}')" "$ROOT/bin/llama-$kind/"
  fi
done
S="$ROOT/bin/skillspector"
if [ ! -x "$S/python/bin/python3" ]; then
  P=$(get https://github.com/astral-sh/python-build-standalone/releases/download/20261208/cpython-3.13.18+20261208-x86_64-unknown-linux-gnu-install_only.tar.gz 6e24eee2abe08fd5947b9ca12511eafdfc4bf26a78567e085c2e08cfd039d685)
  mkdir -p "$S" && tar -xzf "$P" -C "$S"
fi
rm -rf "$S"/python/lib/tcl9* "$S"/python/lib/tk9* "$S"/python/lib/itcl* "$S"/python/lib/thread3* "$S"/python/lib/libtcl* "$S"/python/lib/python3.13/tkinter "$S"/python/lib/python3.13/lib-dynload/_tkinter*
if [ ! -d "$S/lib/skillspector" ]; then
  "$S/python/bin/python3" -m pip install -q --no-compile --no-deps --target "$S/lib" -r "$ROOT/scripts/skillspector-reqs.txt"
fi
PYTHONPATH="$S/lib" "$S/python/bin/python3" -c "import skillspector, yara; print('scanner ok')"
mkdir -p "$ROOT/bin/helper"
[ -f "$ROOT/bin/helper/Qwen3.5-0.8B-Q4_K_M.gguf" ] || cp "$(get https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517)" "$ROOT/bin/helper/"
echo "parts ready"

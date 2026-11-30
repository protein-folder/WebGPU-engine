#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if ! command -v emcc >/dev/null || ! command -v em++ >/dev/null; then
    echo "Activate Emscripten first: source /path/to/emsdk/emsdk_env.sh" >&2
    exit 1
fi

export EMCC_CORES="${EMCC_CORES:-4}"
output="${WEB_BUILD_DIR:-$PWD/out/web}"
mkdir -p "$output/assets"

emcc -O2 -I . -c ufbx.c -o "$output/ufbx.o"
em++ -O2 -std=c++20 -I . -I include \
    main.cpp renderer.cpp shader.cpp "$output/ufbx.o" \
    --use-port=emdawnwebgpu -sUSE_GLFW=3 -sASYNCIFY=1 \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sSTACK_SIZE=1048576 \
    -sASSERTIONS=1 --preload-file assets --shell-file shell.html \
    -o "$output/index.html"

# Browser fetches and CSS URLs do not read the Wasm virtual filesystem.
cp assets/fireball.mp3 assets/cursor.png assets/cursor_red.png assets/favicon.ico "$output/assets/"
echo "Web build: $output"

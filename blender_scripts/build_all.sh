#!/bin/sh
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BLENDER_BIN="${BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}"

if ! command -v "$BLENDER_BIN" >/dev/null 2>&1; then
  if command -v blender >/dev/null 2>&1; then
    BLENDER_BIN="$(command -v blender)"
  else
    echo "Error: Blender not found at $BLENDER_BIN or in PATH."
    exit 1
  fi
fi

echo "=== 1. Generating textures (Fujiwara Tofu decal, Gunma plate, Akina asphalt) ==="
python3 "$SCRIPT_DIR/generate_textures.py"

echo "=== 2. Building AE86 Trueno (.blend + .glb) in Blender ==="
"$BLENDER_BIN" --background --python "$SCRIPT_DIR/build_ae86.py"

echo "=== 3. Building Mt. Akina Downhill Course (.blend + .glb + track_data.json) in Blender ==="
"$BLENDER_BIN" --background --python "$SCRIPT_DIR/build_akina_track.py"

echo "=== All Blender assets built successfully! ==="

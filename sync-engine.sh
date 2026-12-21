#!/bin/sh
# main のエンジンを engine/ へ同期する。使い方: ./sync-engine.sh <mainのチェックアウト>
set -e
SRC="${1:?usage: ./sync-engine.sh /path/to/map-engine-main}"
cp "$SRC"/*.js "$SRC"/*.css "$SRC"/build_data.py engine/
mkdir -p engine/tools
cp "$SRC"/tools/validate_stories.mjs engine/tools/
python3 engine/build_data.py
node engine/tools/validate_stories.mjs
echo "engine synced from $SRC"

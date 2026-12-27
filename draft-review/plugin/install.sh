#!/bin/sh
# ติดตั้งแผงลง DaVinci Resolve (macOS) รันด้วย: sudo sh install.sh
# build-mac.sh ใช้ไฟล์นี้จัดของลงตัวติดตั้งด้วย โดยตั้ง STAGE เป็นโฟลเดอร์ชั่วคราว
set -e
here=$(cd "$(dirname "$0")" && pwd)
base="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
dest="$STAGE$base/Workflow Integration Plugins/com.nongfook.draftreview"
mkdir -p "$dest/lib"
for f in manifest.xml package.json main.cjs preload.cjs index.html renderer.js; do cp "$here/$f" "$dest/"; done
cp "$here"/lib/*.js "$dest/lib/"
# เว็บที่แผงจะเชื่อมต่อ ตั้งตอนสร้างได้ เช่น SERVER=https://review.example.com sh build-mac.sh
printf '{ "baseUrl": "%s" }\n' "${SERVER:-http://localhost:8787}" > "$dest/config.json"
[ -n "$STAGE" ] || sh "$here/installer/postinstall"

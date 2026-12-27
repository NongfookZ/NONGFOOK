#!/bin/sh
# ติดตั้งแผงลง DaVinci Resolve (macOS) รันด้วย: sudo sh install.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
base="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
dest="$base/Workflow Integration Plugins/com.nongfook.draftreview"
node="$base/Developer/Workflow Integrations/Examples/SamplePlugin/WorkflowIntegration.node"
[ -f "$node" ] || { echo "ไม่พบ WorkflowIntegration.node (ต้องเป็น Resolve Studio)"; exit 1; }
mkdir -p "$dest/lib"
for f in manifest.xml package.json main.cjs preload.cjs index.html renderer.js; do cp "$here/$f" "$dest/"; done
cp "$here"/lib/*.js "$dest/lib/"
cp "$node" "$dest/"
echo "ติดตั้งแล้ว: ปิดแล้วเปิด Resolve ใหม่ จากนั้นเข้า Workspace > Workflow Integrations > Draft Review"

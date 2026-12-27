#!/bin/sh
# สร้างตัวติดตั้ง Mac ให้โหลดจากหน้าเว็บ: public/downloads/DraftReview.pkg (ยังไม่ได้เซ็นด้วย Apple Developer ID)
set -e
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
version=$(sed -n 's/.*"version": "\([^"]*\)".*/\1/p' "$here/package.json")
out="$here/../public/downloads"
mkdir -p "$work/root" "$work/scripts" "$out"
STAGE="$work/root" sh "$here/install.sh"
cp "$here/installer/postinstall" "$work/scripts/"
chmod 755 "$work/scripts/postinstall"
# แพ็กเฉพาะโฟลเดอร์ของแผง เพื่อไม่ไปเปลี่ยนสิทธิ์โฟลเดอร์ของ Resolve
dest="/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.nongfook.draftreview"
pkgbuild --quiet --root "$work/root$dest" --install-location "$dest" --scripts "$work/scripts" \
  --identifier com.nongfook.draftreview --version "$version" --ownership recommended "$work/panel.pkg"
productbuild --quiet --distribution "$here/installer/distribution.xml" --resources "$here/installer" \
  --package-path "$work" "$out/DraftReview.pkg"
echo "$out/DraftReview.pkg"

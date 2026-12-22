#!/bin/bash
# Usage: run.sh <bun>. Shows a Dock icon and a small window for up to 15 seconds.
set -e
BUN=$1; HERE=$(cd "$(dirname "$0")" && pwd); W=/tmp/doomed-handover; rm -rf $W; mkdir -p $W/data/2
plist() { cat <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Handover</string><key>CFBundleIdentifier</key><string>dev.doomed.handover</string><key>CFBundleName</key><string>Handover</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>$1</string><key>NSHighResolutionCapable</key><true/></dict></plist>
P
}
for V in A B; do
  "$BUN" compile --trim --no-compile-function-source --define NAME="\"$V\"" "$HERE/main.ts" --outfile $W/$V >/dev/null
  codesign --force --options runtime --timestamp=none --sign - $W/$V 2>/dev/null
done
mkdir -p $W/Handover.app/Contents/MacOS $W/data/2/Handover.app/Contents/MacOS
cp $W/A $W/Handover.app/Contents/MacOS/Handover; plist 1 > $W/Handover.app/Contents/Info.plist
codesign --force --options runtime --timestamp=none --sign - $W/Handover.app 2>/dev/null
# As an update leaves it: the executable is signed on its own, not as part of the bundle.
cp $W/B $W/data/2/Handover.app/Contents/MacOS/Handover; plist 2 > $W/data/2/Handover.app/Contents/Info.plist
T0=$(perl -MTime::HiRes=time -e 'printf "%d", time*1000'); echo "open at $T0"
open -g $W/Handover.app; sleep 4
echo "--- log"; cat $W/log.txt
echo "--- lsappinfo"; lsappinfo list | grep -i -B1 -A12 handover || true
echo "--- opening it again must not start another"; open -g $W/Handover.app; sleep 2; cat $W/log.txt; pgrep -fl Handover
echo "--- System Events name"; lsappinfo info -only name,bundlepath,bundleid,pid "Handover" || true
pkill -f doomed-handover || true

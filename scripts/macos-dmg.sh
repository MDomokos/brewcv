#!/bin/sh
# The macOS disk image: BrewCV.app and a link to Applications, in a Finder window laid out on src-tauri/macos/dmg-<kind>.tiff
# (drawn by scripts/macos-dmg-background.mjs). An unsigned app's window says why macOS blocks it and how to open it.
# Finder does the layout; where it cannot (no window server, a timeout), the image is still made, plain, with the unsigned note as a file.
#   sh scripts/macos-dmg.sh <BrewCV.app> <out.dmg> <unsigned|signed>
set -eu
APP=$1 OUT=$2 KIND=$3
# H: the background's height, 40 of it spare for a tab bar; Y: the icons' place
case $KIND in unsigned) H=370 Y=108 ;; signed) H=290 Y=90 ;; *) echo "kind must be unsigned or signed" >&2; exit 2 ;; esac
HERE=$(cd "$(dirname "$0")/../src-tauri/macos" && pwd)
NOTE="If BrewCV does not open.txt"
WORK=$(mktemp -d)
MNT=
cleanup(){ [ -n "$MNT" ] && hdiutil detach "$MNT" -force -quiet 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

mkdir -p "$WORK/stage/.background"
cp -R "$APP" "$WORK/stage/"
ln -s /Applications "$WORK/stage/Applications"
cp "$HERE/dmg-$KIND.tiff" "$WORK/stage/.background/background.tiff"
[ "$KIND" = unsigned ] && cp "$HERE/$NOTE" "$WORK/stage/"
hdiutil create -volname BrewCV -srcfolder "$WORK/stage" -fs HFS+ -format UDRW -ov "$WORK/rw.dmg" -quiet
MNT=$(hdiutil attach -readwrite -noverify -noautoopen "$WORK/rw.dmg" | awk -F'\t' '/\/Volumes\//{ print $NF; exit }')

# icon places: the arrow in src-tauri/macos/dmg-background.html is drawn between them. Finder's position is 28pt above the icon's
# middle (measured on a Mac), so Y puts the icons on the arrow's line (136 unsigned, under step 1; 118 signed). The bounds add the title bar (28).
if osascript - "$(basename "$MNT")" "$H" "$Y" <<'EOF'
on run argv
  set H to (item 2 of argv) as integer
  set Y to (item 3 of argv) as integer
  with timeout of 90 seconds
    tell application "Finder"
      set d to disk (item 1 of argv)
      open d
      set w to container window of d
      set current view of w to icon view
      set toolbar visible of w to false
      set statusbar visible of w to false
      try
        set pathbar visible of w to false
      end try
      set bounds of w to {200, 120, 860, 120 + H + 28}
      set o to icon view options of w
      set arrangement of o to not arranged
      set icon size of o to 96
      set text size of o to 13
      set background picture of o to file ".background:background.tiff" of d
      set position of item "BrewCV.app" of d to {170, Y}
      set position of item "Applications" of d to {490, Y}
      -- for anyone whose Finder shows hidden files: right of Applications, whole inside the window with its selection margin (past
      -- an edge, Finder adds scrollbars or shifts every icon)
      try
        set position of item ".background" of d to {590, Y}
      end try
      close w
      -- open it again so Finder writes the layout to the volume's .DS_Store
      open d
      update d without registering applications
      delay 2
      close (container window of d)
    end tell
  end timeout
end run
EOF
then
  rm -f "$MNT/$NOTE"      # the window says it
else
  echo "macos-dmg: Finder could not lay out the window; the image is plain" >&2
fi
rm -rf "$MNT/.fseventsd"
sync
hdiutil detach "$MNT" -quiet
MNT=
hdiutil convert "$WORK/rw.dmg" -format UDZO -imagekey zlib-level=9 -ov -o "$OUT" -quiet
echo "macos-dmg: wrote $OUT ($KIND)"

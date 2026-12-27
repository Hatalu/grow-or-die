#!/bin/sh
# Rebuilds models/. Usage: sh tools/build.sh [slime jelly ... props]   (default: everything)
cd "$(dirname "$0")/.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
run() { "$B" -b --factory-startup --python-exit-code 1 -P "tools/build_$1.py" -- $2 2>&1 | grep -E "BUILT|Error|error|line [0-9]+|ray misses"; }
[ $# -eq 0 ] && set -- "slime jelly" "spiky frosty" "ember galaxy" king props
for n in "$@"; do
  if [ "$n" = props ]; then run props & else run characters "$n" & fi
done
wait

#!/bin/bash
# film.sh out.mp4 : plan, draw the parts (JOBS at a time, one core each), join, add captions and sound.
# Set PAGE and CC_OFFSCREEN as for run.sh. Finished parts in $OUT are kept, so it can be started again.
set -e
here=$(cd "$(dirname "$0")" && pwd); export OUT=${OUT:-$(mktemp -d)} W=${W:-1920} H=${H:-1080}; parts=${PARTS:-24}
"$here/run.sh" "$here/film.ts" plan
n=$(python3 -c "import json,os;d=json.load(open(os.environ['OUT']+'/film.json'));print(round([e['t'] for e in d['log'] if e['k']=='review'][0]*d['fps']))")
export here n parts LP_NUM_THREADS=1
seq 0 $((parts - 1)) | xargs -P "${JOBS:-4}" -I{} bash -c 'f=$(printf "$OUT/p%02d.mp4" {}); [ -f "$f" ] || { "$here/run.sh" "$here/film.ts" render $(({} * n / parts)) $((({} + 1) * n / parts)) "$OUT/part-{}.mp4" && mv "$OUT/part-{}.mp4" "$f"; }'
for i in $(seq 0 $((parts - 1))); do printf "file p%02d.mp4\n" "$i"; done > "$OUT/parts.txt"
ffmpeg -loglevel error -y -f concat -safe 0 -i "$OUT/parts.txt" -c copy "$OUT/raw.mp4"
python3 "$here/film-finish.py" "$OUT/raw.mp4" "$1"

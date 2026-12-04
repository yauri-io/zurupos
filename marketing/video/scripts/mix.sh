#!/usr/bin/env bash
# Replace the rendered video's audio with voice + music: music about 11 dB under the voice,
# light ducking while she speaks, 1.4 s fade-out, -14 LUFS (TikTok/Instagram).
# Usage: scripts/mix.sh out/a1-raw.mp4 out/zuru-ad-modal-v1.mp4 [public/a1/voice.mp3] [music.mp3] [music gain]
# The voice defaults to public/voice.mp3 (the December test ad); the music to public/music.mp3 at gain 0.62.
# Tutorials: scripts/mix.sh out/t1-raw.mp4 out/zuru-tut-menu-resep-v1.mp4 public/t1/voice.mp3 public/music-tutorial.mp3 0.28
# (about 15 dB under the voice).
set -euo pipefail
IN=${1:?rendered video}; OUT=${2:?output}
DIR="$(dirname "$0")/.."
VOICE=${3:-"$DIR/public/voice.mp3"}
MUSIC=${4:-"$DIR/public/music.mp3"}
GAIN=${5:-0.62}
END=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$IN")
FADE=$(python3 -c "print(round($END - 1.4, 3))")
ffmpeg -v error -y -i "$IN" -i "$VOICE" -i "$MUSIC" -filter_complex \
  "[2:a]atrim=0:$END,volume=$GAIN,afade=t=out:st=$FADE:d=1.4,aformat=channel_layouts=stereo[m];\
[1:a]aformat=channel_layouts=stereo,asplit=2[v][sc];\
[m][sc]sidechaincompress=threshold=0.05:ratio=2.5:attack=20:release=400[duck];\
[v][duck]amix=inputs=2:normalize=0:duration=longest,atrim=0:$END,loudnorm=I=-14:TP=-1.5:LRA=11[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart "$OUT"
echo "Wrote $OUT"

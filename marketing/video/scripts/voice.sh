#!/usr/bin/env bash
# Generate the ad narration with ElevenLabs (settings: docs in the ZuruPOS project, "ZuruPOS-AD-VOICE").
# Usage: scripts/voice.sh voice/a1-take1-raw [voice/a1-script.txt]   (writes <name>.mp3 and <name>.json with word timings)
# The script file defaults to voice/ad1-script.txt (the December test ad).
# STABILITY=0.5 for the calm tutorial voice (v3 "Natural"); the default 0.0 is the ads' "Creative" mode.
# Key: ELEVENLABS_API_KEY, or the file ~/zurupos-keys/elevenlabs.key. Never commit the key.
set -euo pipefail
OUT=${1:?output name, e.g. voice/ad1-take2-raw}
KEY=${ELEVENLABS_API_KEY:-$(tr -d ' \r\n' < ~/zurupos-keys/elevenlabs.key)}
VOICE=iWydkXKoiVtvdn4vLKp9 # Cahaya
SCRIPT=${2:-"$(dirname "$0")/../voice/ad1-script.txt"}
TEXT=$(tr '\n' ' ' < "$SCRIPT" | sed 's/ *$//')
BODY=$(python3 -c "import json,sys;print(json.dumps({'text':sys.argv[1],'model_id':'eleven_v3','voice_settings':{'stability':float(sys.argv[2]),'similarity_boost':0.8}}))" "$TEXT" "${STABILITY:-0.0}")
curl -sf -H "xi-api-key: $KEY" -H "content-type: application/json" -X POST \
  "https://api.elevenlabs.io/v1/text-to-speech/$VOICE/with-timestamps?output_format=mp3_44100_128" -d "$BODY" -o "$OUT.full.json"
python3 - "$OUT" <<'PY'
import json,base64,sys
o=sys.argv[1]; d=json.load(open(o+'.full.json'))
open(o+'.mp3','wb').write(base64.b64decode(d['audio_base64']))
json.dump({'alignment':d['alignment']},open(o+'.json','w'),ensure_ascii=False)
PY
rm "$OUT.full.json"
echo "Wrote $OUT.mp3 and $OUT.json. Next: python3 scripts/process_take.py $OUT public/voice"

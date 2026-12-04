# ZuruPOS videos

Marketing ads and (later) tutorial videos for Instagram and TikTok, built with [Remotion](https://www.remotion.dev) (React → MP4).
Not part of the pnpm workspace: it has its own `package.json` and is installed with npm.

Current composition: **`Ad`**, the first ad (*"Kopi susu Rp 22.000, modalnya berapa?"*), 1080×1920, 30 fps, 31.8 s.

## Quick start

```sh
cd marketing/video
npm install
npm run studio        # live preview in the browser, scrub the timeline
npm run render        # → out/ad-raw.mp4 (voice only)
npm run mix           # → out/zurupos-ad.mp4 (voice + music, -14 LUFS)
```

Needs `ffmpeg` and `python3` for the scripts. Remotion downloads its own headless Chrome on the first render.

For an Instagram copy with music only:

```sh
ffmpeg -i out/ad-raw.mp4 -i public/music.mp3 -filter_complex \
  "[1:a]atrim=0:31.8,afade=t=out:st=30.4:d=1.4,loudnorm=I=-14:TP=-1.5:LRA=11[m]" \
  -map 0:v -map "[m]" -c:v copy -c:a aac -b:a 192k out/zurupos-ad-musik-saja.mp4
```

## Media files are not in git

`*.mp3`, `*.mp4` and `*.wav` are ignored. Before rendering, make sure these exist locally:

- `public/voice.mp3`: the processed narration. Recreate it from `voice/ad1-take1-raw.mp3` with `scripts/process_take.py`, or make a new take with `scripts/voice.sh` (see *New narration*).
- `public/music.mp3`: the background music. Regenerate it with ElevenLabs Music using the prompt in the ZuruPOS project doc **ZuruPOS-AD-VOICE**.
- `voice/ad1-take1-raw.mp3`: the approved raw take. Keep a copy outside git; a new take will sound slightly different.

`public/tokens.json` and `voice/ad1-take1-raw.json` (word timings) are committed, so the captions stay in sync with the approved take.

## Layout

| Path | What |
|---|---|
| `src/Root.tsx` | The whole ad: brand colours, scenes, captions, phone/card mockups, camera moves |
| `public/*.png` | Screens captured from the demo shop (dashboard at 2× from a 430 px wide Chrome window; cashier screens from `apps/cashier/test/manual_screenshots`) |
| `public/screens/` | Shared screens for all videos: `dash-*` (dashboard, 860×1864, from `scripts/capture-screens.mjs`), `kasir-*` (cashier, 1920×1200, from `apps/cashier/test/manual_screenshots/capture_demo_screens.dart`), `email-*` (low-stock email from Mailpit) |
| `public/voice.mp3`, `public/tokens.json` | Processed narration and its word timings (drive captions and scene cuts) |
| `public/music.mp3` | Background music (ElevenLabs Music, instrumental) |
| `public/Inter-*.otf` | Inter font (SIL Open Font License) |
| `voice/ad1-script.txt` | The narration script with ElevenLabs v3 emotion cues |
| `voice/ad1-take1-raw.*` | The approved raw take and its character timings, before processing |
| `scripts/voice.sh` | Generate a new take with ElevenLabs |
| `scripts/process_take.py` | Shorten long pauses and speed up ×1.12, keeping the word timings in sync |
| `scripts/mix.sh` | Mix voice and music under the rendered video |
| `scripts/capture-screens.mjs` | Re-capture the dashboard screens and the low-stock email from the local demo shop (430 px at 2×, Bahasa, no cursor) |

## How the timing works

Every scene cut, caption page and highlight is tied to a **word index** in `public/tokens.json` (`t0(i)` in `Root.tsx` = the start of word *i*).
A new take of the **same script** keeps the same word indexes, so the video re-times itself automatically. If the script changes, update the `PAGES` list and the `t0(...)` references.

## New narration

```sh
export ELEVENLABS_API_KEY=...            # or put it in ~/zurupos-keys/elevenlabs.key — never in this repo
scripts/voice.sh voice/ad1-take2-raw     # edit voice/ad1-script.txt first if needed
python3 scripts/process_take.py voice/ad1-take2-raw public/voice
cp public/voice.json public/tokens.json
npm run render && npm run mix
```

v3 in Creative mode sounds different on every take: generate two and choose by ear. Voice, model, music prompt and mix levels are recorded in the ZuruPOS Claude project doc **ZuruPOS-AD-VOICE**.

## Style rules used

- Hook text visible from the first frame (no fade-in); a visual change every 2–4 s.
- Captions word by word, synced to the voice, key words in amber.
- 9:16 safe zone: nothing important in the top 120 px, bottom 320 px or right 120 px.
- Brand colours from `docs/BRAND.md`: paper `#F6F0E4`, ink `#1A1A1A`, amber `#C8873A`, amber dark `#8F5B1E`.
- Demo numbers carry the label "Data contoh dari toko demo".

## Licences

- Remotion: free for individuals and companies of up to 3 people (commercial use included). A company licence is needed beyond that.
- ElevenLabs voice and music: commercial use depends on the ElevenLabs plan; check before running paid ads.

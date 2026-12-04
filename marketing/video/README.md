# ZuruPOS videos

Marketing ads and (later) tutorial videos for Instagram and TikTok, built with [Remotion](https://www.remotion.dev) (React → MP4).
Not part of the pnpm workspace: it has its own `package.json` and is installed with npm.

Compositions (1080×1920, 30 fps):

- **`A1`**: ad A1 *"Modalnya berapa?"* from the video plan (v1.3), about 34.5 s. It started as the December test ad (`Ad`) and was renamed and re-timed for the new narration.
- **`A3`**: ad A3 *"Lagi nggak di kedai?"* (plan v1.5), about 31 s: the owner's online reports (Beranda, Pembayaran, Stok with the low-stock email, sales by hour), price card and end card.
- **`T1`**: tutorial T1 *"Bikin menu dan resep"* (plan v1.4), about 55 s: hook, four steps on the dashboard (each with a step label and tap marks), cashier tile and soft CTA.

## Quick start

```sh
cd marketing/video
npm install
npm run studio        # live preview in the browser, scrub the timeline
npm run stills -- A1 out/stills 3.4 8.3 …   # review stills at the given seconds
npm run render        # → out/a1-raw.mp4 (voice only)
npm run mix           # → out/zuru-ad-modal-v1.mp4 (voice + music, -14 LUFS)

npm run render:a3     # → out/a3-raw.mp4 (voice only)
npm run mix:a3        # → out/zuru-ad-online-v1.mp4 (voice + music, -14 LUFS)

npm run render:t1     # → out/t1-raw.mp4 (voice only)
npm run mix:t1        # → out/zuru-tut-menu-resep-v1.mp4 (tutorial music bed ~15 dB under the voice, -14 LUFS)
```

Needs `ffmpeg` and `python3` for the scripts. Remotion downloads its own headless Chrome on the first render (or pass `--browser-executable`; `scripts/stills.mjs` reads `BROWSER`).

For an Instagram copy with music only (the limiter keeps the true peak under −1.5 dBTP after AAC encoding; for A3 use `out/a3-raw.mp4` and `out/zuru-ad-online-v1-musik.mp4`):

```sh
END=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 out/a1-raw.mp4)
ffmpeg -i out/a1-raw.mp4 -i public/music.mp3 -filter_complex \
  "[1:a]atrim=0:$END,afade=t=out:st=$(python3 -c "print($END-1.4)"):d=1.4,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.75:level=false:attack=2:release=50[m]" \
  -map 0:v -map "[m]" -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart out/zuru-ad-modal-v1-musik.mp4
```

## Media files are not in git

`*.mp3`, `*.mp4` and `*.wav` are ignored. Before rendering, make sure these exist locally:

- `public/t1/voice.mp3`: the processed T1 narration (copy of the chosen `voice/t1-take<n>.mp3`). Recreate it from `voice/t1-take<n>-raw.mp3` with the tutorial command under *New narration*.
- `public/music-tutorial.mp3`: the tutorial music bed (prompt in **ZuruPOS-AD-VOICE**, *Tutorial music bed*).
- `public/a3/voice.mp3`: the processed A3 narration (copy of `voice/a3-take1.mp3`, chosen by the founder). Recreate it from `voice/a3-take1-raw.mp3` with `scripts/process_take.py`.
- `public/a1/voice.mp3`: the processed A1 narration (copy of the chosen `voice/a1-take<n>.mp3`). Recreate it from `voice/a1-take<n>-raw.mp3` with `scripts/process_take.py`.
- `public/voice.mp3`: the processed narration of the December test ad. Recreate it from `voice/ad1-take1-raw.mp3` with `scripts/process_take.py`, or make a new take with `scripts/voice.sh` (see *New narration*).
- `public/music.mp3`: the background music. Regenerate it with ElevenLabs Music using the prompt in the ZuruPOS project doc **ZuruPOS-AD-VOICE**.
- `voice/ad1-take1-raw.mp3`: the approved raw take. Keep a copy outside git; a new take will sound slightly different.

`public/a3/tokens.json`, `voice/a3-take*.json`, `public/t1/tokens.json`, `voice/t1-take*.json`, `public/a1/tokens.json`, `voice/a1-take*-raw.json`, `public/tokens.json` and `voice/ad1-take1-raw.json` (word timings) are committed, so the captions stay in sync with the approved take.

## Layout

| Path | What |
|---|---|
| `src/Root.tsx` | Registers the compositions |
| `src/A1.tsx` | Ad A1: scenes, caption pages, camera moves; word-index map at the top |
| `src/A3.tsx` | Ad A3: scenes, caption pages, rings, stickers, the email phone (two crops of the Mailpit capture); word-index map at the top |
| `src/T1.tsx` | Tutorial T1: screen timeline (`SHOTS`), taps, rings, step labels, caption pages; word-index map at the top |
| `src/components/` | Shared pieces: `brand.ts` (colours, sizes), `fonts.ts`, `motion.tsx` (springs, `Enter`, `Camera`, `Paper`, `CountUp`), `Captions.tsx`, `Phone.tsx`, `Ring.tsx`, `Tap.tsx`, `EndCard.tsx` (end card, demo-data note) |
| `public/a1/`, `public/a3/`, `public/t1/` | Narration per video (`voice.mp3`, local) and its word timings (`tokens.json`) |
| `voice/t1-script.txt`, `voice/t1-take*` | T1 narration script, raw takes and processed takes |
| `voice/a1-script.txt`, `voice/a1-take*` | A1 narration script, raw takes and processed takes |
| `voice/a3-script.txt`, `voice/a3-take*` | A3 narration script, raw takes and processed takes |
| `scripts/stills.mjs` | Render review stills (one PNG per time) with a single bundle |
| `public/*.png` | Screens captured from the demo shop (dashboard at 2× from a 430 px wide Chrome window; cashier screens from `apps/cashier/test/manual_screenshots`) |
| `public/screens/` | Shared screens for all videos: `dash-*` (dashboard, 860×1864, from `scripts/capture-screens.mjs`; the T1 step states `dash-tambah-menu-kosong`, `dash-resep-kosong`, `dash-resep-pilih-bahan`, `dash-resep-1…7`, `dash-grup-*` and `dash-pratinjau-awal/large` were captured by hand in Chrome at the same size, with nothing saved), `kasir-*` (cashier, 1920×1200, from `apps/cashier/test/manual_screenshots/capture_demo_screens.dart`), `email-*` (low-stock email from Mailpit) |
| `public/voice.mp3`, `public/tokens.json` | December test ad narration and word timings (kept for reference) |
| `public/music.mp3` | Background music (ElevenLabs Music, instrumental) |
| `public/Inter-*.otf` | Inter font (SIL Open Font License) |
| `voice/ad1-script.txt` | The narration script with ElevenLabs v3 emotion cues |
| `voice/ad1-take1-raw.*` | The approved raw take and its character timings, before processing |
| `scripts/voice.sh` | Generate a new take with ElevenLabs |
| `scripts/process_take.py` | Shorten long pauses and speed up ×1.12 (ads), or keep the tempo and add breaths between steps (tutorials), keeping the word timings in sync |
| `scripts/mix.sh` | Mix voice and music under the rendered video (music file and gain optional) |
| `scripts/capture-screens.mjs` | Re-capture the dashboard screens and the low-stock email from the local demo shop (430 px at 2×, Bahasa, no cursor) |

## How the timing works

Every scene cut, caption page, tap and highlight is tied to a **word index** in the video's `tokens.json` (`t0(i)` in `A1.tsx`/`T1.tsx` = the start of word *i*).
A new take of the **same script** keeps the same word indexes, so the video re-times itself automatically. If the script changes, update the `PAGES` list and the `t0(...)` references.

## New narration

```sh
export ELEVENLABS_API_KEY=...            # or put it in ~/zurupos-keys/elevenlabs.key — never in this repo
scripts/voice.sh voice/a1-take3-raw voice/a1-script.txt
python3 scripts/process_take.py voice/a1-take3-raw voice/a1-take3
cp voice/a1-take3.mp3 public/a1/voice.mp3 && cp voice/a1-take3.json public/a1/tokens.json
npm run render && npm run mix
```

Tutorial voice (calm, v3 Natural, no speed-up; extra silence before each step so the screen can be followed):

```sh
STABILITY=0.5 scripts/voice.sh voice/t1-take3-raw voice/t1-script.txt
python3 scripts/process_take.py voice/t1-take3-raw voice/t1-take3 --tempo 1.0 --maxgap 0.7 --keep 0.45 \
  --gap 13:0.5 --gap 21:0.4 --gap 27:0.9 --gap 51:0.3 --gap 53:0.9 --gap 62:0.9 --gap 77:1.0
cp voice/t1-take3.mp3 public/t1/voice.mp3 && cp voice/t1-take3.json public/t1/tokens.json
npm run render:t1 && npm run mix:t1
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

"""Tighten long pauses and speed up the take, keeping the word timings in sync.

Usage:
  python3 scripts/process_take.py voice/a1-take1-raw public/a1/voice            # ads: pauses >0.45 s -> 0.3 s, x1.12
  python3 scripts/process_take.py voice/t1-take1-raw voice/t1-take1 \\
      --tempo 1.0 --maxgap 0.7 --keep 0.45 --gap 9:0.8 --gap 30:1.0       # tutorials: no speed-up, longer breaths,
                                                                          # extra silence before words 9 and 30
Writes <out>.mp3 and <out>.json (word timings for the captions; copy it to public/<video>/tokens.json).
Word indexes for --gap count spoken words only (emotion cues like [warm] are removed), from 0.
"""
import argparse, json, re, subprocess

ap = argparse.ArgumentParser()
ap.add_argument('src')
ap.add_argument('out')
ap.add_argument('--tempo', type=float, default=1.12)
ap.add_argument('--maxgap', type=float, default=0.45, help='pauses longer than this are shortened')
ap.add_argument('--keep', type=float, default=0.30, help='length a shortened pause keeps')
ap.add_argument('--gap', action='append', default=[], help='WORD:SECONDS of extra silence before a word')
a = ap.parse_args()
src, out = a.src, a.out

d = json.load(open(src + '.json'))['alignment']
ch = d['characters']; st = d['character_start_times_seconds']; en = d['character_end_times_seconds']
words = []; cur = ''; s = e = None
for c, a1, b1 in zip(ch, st, en):
    if c == ' ':
        if cur: words.append([cur, s, e]); cur = ''
        continue
    if not cur: s = a1
    cur += c; e = b1
if cur: words.append([cur, s, e])
words = [w for w in words if not re.fullmatch(r'\[.*\]', w[0])]

TOTAL = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                       '-of', 'default=nw=1:nk=1', src + '.mp3']))
MAXGAP, KEEP, TEMPO = a.maxgap, a.keep, a.tempo
cuts = []
for prev, nxt in zip(words, words[1:]):
    if nxt[1] - prev[2] > MAXGAP: cuts.append((prev[2] + KEEP / 2 + 0.04, nxt[1] - KEEP / 2 + 0.04))
segs = []; t = 0
for rs, re_ in cuts: segs.append((t, rs)); t = re_
segs.append((t, TOTAL))

def remap(x):
    sh = 0
    for rs, re_ in cuts:
        if x >= re_: sh += re_ - rs
        elif x > rs: sh += x - rs
    return x - sh

# Extra silence before chosen words, inserted halfway between the previous word's end and the word's start
# (times in the processed track, before the tempo change).
gaps = sorted((int(g.split(':')[0]), float(g.split(':')[1])) for g in a.gap)
gap_at = [((remap(words[i - 1][2]) + remap(words[i][1])) / 2, sec * TEMPO) for i, sec in gaps]

def shift(x):  # position in the processed track (before tempo) after inserting the gaps
    return x + sum(sec for at, sec in gap_at if x >= at)

flt = ''.join(f"[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st={max(e - s - 0.012, 0):.3f}:d=0.012[s{i}];"
              for i, (s, e) in enumerate(segs))
flt += ''.join(f"[s{i}]" for i in range(len(segs))) + f"concat=n={len(segs)}:v=0:a=1"
if gap_at:
    # Split the tightened track at each gap point and put silence between the parts.
    flt += f",asplit={len(gap_at) + 1}" + ''.join(f"[p{i}]" for i in range(len(gap_at) + 1)) + ';'
    bounds = [0] + [at for at, _ in gap_at] + [None]
    parts = []
    for i in range(len(gap_at) + 1):
        lo, hi = bounds[i], bounds[i + 1]
        trim = f"atrim=start={lo:.3f}" + (f":end={hi:.3f}" if hi is not None else '')
        flt += f"[p{i}]{trim},asetpts=PTS-STARTPTS[q{i}];"
        parts.append(f"[q{i}]")
        if i < len(gap_at):
            flt += f"anullsrc=r=44100:cl=mono,atrim=0:{gap_at[i][1]:.3f}[z{i}];"
            parts.append(f"[z{i}]")
    flt += ''.join(parts) + f"concat=n={len(parts)}:v=0:a=1"
flt += f",atempo={TEMPO}[o]" if TEMPO != 1 else ",anull[o]"
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src + '.mp3', '-filter_complex', flt, '-map', '[o]',
                '-c:a', 'libmp3lame', '-b:a', '192k', out + '.mp3'], check=True)
tok = [{'text': w, 'startMs': round(shift(remap(s)) / TEMPO * 1000), 'endMs': round(shift(remap(e)) / TEMPO * 1000)}
       for w, s, e in words]
json.dump(tok, open(out + '.json', 'w'), ensure_ascii=False)
print(out, 'words', len(tok), 'end', tok[-1]['endMs'] / 1000, ' '.join(t['text'] for t in tok[:12]))

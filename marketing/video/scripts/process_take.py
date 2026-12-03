"""Tighten pauses (>0.45 s -> 0.3 s) and speed up x1.12, keeping word timings in sync.
Usage: python3 scripts/process_take.py voice/ad1-take1-raw public/voice
 -> public/voice.mp3 and public/voice.json; copy the .json to public/tokens.json for the captions.
"""
import json,re,subprocess,sys
src,out=sys.argv[1],sys.argv[2]
d=json.load(open(src+'.json')); a=d['alignment']
ch=a['characters']; st=a['character_start_times_seconds']; en=a['character_end_times_seconds']
words=[];cur='';s=e=None
for c,a1,b1 in zip(ch,st,en):
    if c==' ':
        if cur: words.append([cur,s,e]); cur=''
        continue
    if not cur: s=a1
    cur+=c; e=b1
if cur: words.append([cur,s,e])
words=[w for w in words if not re.fullmatch(r'\[.*\]',w[0])]
TOTAL=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',src+'.mp3']))
MAXGAP,KEEP,TEMPO=0.45,0.30,1.12
cuts=[]
for prev,nxt in zip(words,words[1:]):
    if nxt[1]-prev[2]>MAXGAP: cuts.append((prev[2]+KEEP/2+0.04, nxt[1]-KEEP/2+0.04))
segs=[];t=0
for rs,re_ in cuts: segs.append((t,rs)); t=re_
segs.append((t,TOTAL))
def remap(x):
    sh=0
    for rs,re_ in cuts:
        if x>=re_: sh+=re_-rs
        elif x>rs: sh+=x-rs
    return x-sh
flt=''.join(f"[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st={max(e-s-0.012,0):.3f}:d=0.012[s{i}];" for i,(s,e) in enumerate(segs))
flt+=''.join(f"[s{i}]" for i in range(len(segs)))+f"concat=n={len(segs)}:v=0:a=1,atempo={TEMPO}[o]"
subprocess.run(['ffmpeg','-v','error','-y','-i',src+'.mp3','-filter_complex',flt,'-map','[o]','-c:a','libmp3lame','-b:a','192k',out+'.mp3'],check=True)
tok=[{'text':w,'startMs':round(remap(s)/TEMPO*1000),'endMs':round(remap(e)/TEMPO*1000)} for w,s,e in words]
json.dump(tok,open(out+'.json','w'),ensure_ascii=False)
print(out,'words',len(tok),'end',tok[-1]['endMs']/1000, ' '.join(t['text'] for t in tok[:12]))

import React from 'react'
import { AbsoluteFill, Audio, Img, Sequence, spring, staticFile, useCurrentFrame } from 'remotion'
// T1 "Bikin menu dan resep" narration (plan v1.4, tutorial voice): processed take and its word timings.
import tokensJson from '../public/t1/tokens.json'
import { C, CX, FPS, Token, W, clamp01, lerp, s2f, wordStart } from './components/brand'
import { Captions, Page } from './components/Captions'
import { DemoNote, EndCard } from './components/EndCard'
import { useFonts } from './components/fonts'
import { Camera, Paper, SceneStart, useGlobalSec, useSpring } from './components/motion'
import { Phone } from './components/Phone'
import { Ring } from './components/Ring'
import { Tap } from './components/Tap'

const tokens = tokensJson as Token[]
const t0 = wordStart(tokens)

// Word indexes (T1 narration, cues removed):
//  0 Bikin … 7 semenit, 8 dan 9 bisa 10 langsung 11 dari 12 HP. | 13 Pertama, 14 buka 15 Menu, 16 pilih
// 17 kategorinya, 18 lalu 19 Tambah 20 menu. 21 Isi 22 nama 23 sama 24 harganya, 25 terus 26 simpan.
// 27 Kedua, 28 buka 29 menunya 30 dan 31 isi 32 resepnya: 33 biji 34 kopi 35 delapan 36 belas 37 gram,
// 38 susu 39 seratus 40 lima 41 puluh 42 mililiter, 43 gula 44 aren, 45 cup, 46 tutup, 47 es 48 batu,
// 49 sama 50 sedotan. 51 Simpan 52 resep. | 53 Ketiga, 54 tambahin 55 grup 56 pilihan, 57 misalnya
// 58 ukuran, 59 gula, 60 sama 61 susu. | 62 Terakhir, 63 cek 64 pratinjaunya. 65 Pilih 66 Large 67 sama
// 68 oat 69 milk, 70 dan 71 Zuru 72 langsung 73 nunjukin 74 bahan 75 yang 76 kepake. |
// 77 Gampang, 78 kan? 79 Mau 80 coba 81 di 82 kedaimu? 83 DM 84 kami, 85 ya.
// Step cuts land just before the first word of each step; the voice take has extra silence there.
const CUTS = [0, t0(13) - 0.15, t0(27) - 0.15, t0(53) - 0.15, t0(62) - 0.15, t0(77) - 0.1]
// About 1.8 s after the last word (time to read the end card), rounded up to a whole frame.
export const T1_END = Math.ceil((tokens[tokens.length - 1].endMs / 1000 + 1.8) * FPS) / FPS
const MAIN_END = CUTS[5]

const STEPS = [
  { at: CUTS[1], n: 1, label: 'Tambah menu' },
  { at: CUTS[2], n: 2, label: 'Isi resep' },
  { at: CUTS[3], n: 3, label: 'Pilihan menu' },
  { at: CUTS[4], n: 4, label: 'Cek pemakaian bahan' },
]

// ---------- captions ----------
const PAGES: Page[] = [
  { from: 13, to: 15, key: [15] },
  { from: 16, to: 17, key: [17] },
  { from: 18, to: 20, key: [19, 20] },
  { from: 21, to: 24, key: [22, 24] },
  { from: 25, to: 26, key: [26] },
  { from: 27, to: 29, key: [29] },
  { from: 30, to: 32, key: [32] },
  { from: 33, to: 37, display: { 35: '18', 36: '' }, key: [35, 37] },
  { from: 38, to: 42, display: { 39: '150', 40: '', 41: '', 42: 'ml,' }, key: [39, 42] },
  { from: 43, to: 46 },
  { from: 47, to: 50 },
  { from: 51, to: 52, key: [51, 52] },
  { from: 53, to: 56, key: [55, 56] },
  { from: 57, to: 58, key: [58] },
  { from: 59, to: 61, key: [59, 61] },
  { from: 62, to: 64, key: [64] },
  { from: 65, to: 69, display: { 68: 'Oat' }, key: [66, 68, 69] },
  { from: 70, to: 73 },
  { from: 74, to: 76, key: [74, 76] },
]

// ---------- the phone and its screens ----------
// Dashboard captures: 430 px wide at 2× (860 px), public/screens/dash-*.png, 1864 px tall.
// The phone shows a 1180 px tall window of the screen; `scroll` moves that window (source px).
const SRC_W = 860
const VIEW_H = 1180
const PHONE_W = 800
const PHONE_TOP = 500
const K = (PHONE_W - 40) / SRC_W

type Shot = { at: number; src: string; scroll?: number }
type Box = [number, number, number, number]
// Recipe line k (0-based) in the recipe captures, and the buttons under n lines.
const line = (k: number): Box => [64, 306 + 88 * k, 796, 370 + 88 * k]
const addLineAt = (n: number): [number, number] => [206, 338 + 88 * n]

// Every screen is a real capture of the demo shop; nothing on them is drawn over except taps and rings.
const SHOTS: Shot[] = [
  { at: 0, src: 'dash-menu' },
  // Step 1: Tambah menu
  { at: t0(19) + 0.3, src: 'dash-tambah-menu-kosong', scroll: 300 },
  { at: t0(22) - 0.15, src: 'dash-tambah-menu', scroll: 300 },
  { at: t0(26) + 0.35, src: 'dash-menu', scroll: 0 },
  // Step 2: open the item, fill the recipe line by line
  { at: t0(29) + 0.3, src: 'dash-resep-kosong' },
  { at: t0(32) + 0.25, src: 'dash-resep-pilih-bahan' },
  { at: t0(33) + 0.45, src: 'dash-resep-1' },
  { at: t0(38) - 0.05, src: 'dash-resep-2' },
  { at: t0(43) - 0.05, src: 'dash-resep-3' },
  { at: t0(45) - 0.05, src: 'dash-resep-5' },
  { at: t0(47) - 0.05, src: 'dash-resep-7' },
  // Step 3: modifier groups
  { at: CUTS[3], src: 'dash-grup-kosong' },
  { at: t0(54) + 0.3, src: 'dash-grup-pilih' },
  { at: t0(58) + 0.15, src: 'dash-grup-1' },
  { at: t0(59) + 0.05, src: 'dash-grup-2' },
  { at: t0(61) + 0.05, src: 'dash-grup-3' },
  // Step 4: usage preview, Large then Oat milk, then scroll to the ingredient list
  { at: CUTS[4], src: 'dash-pratinjau-awal' },
  { at: t0(66) + 0.12, src: 'dash-pratinjau-large' },
  { at: t0(68) + 0.12, src: 'dash-pratinjau' },
  { at: t0(71), src: 'dash-pratinjau', scroll: 660 },
]
const TAPS: { at: number; pt: [number, number] }[] = [
  { at: t0(16) + 0.2, pt: [430, 196] }, // Kopi category
  { at: t0(19) + 0.05, pt: [689, 552] }, // Tambah menu
  { at: t0(26) + 0.1, pt: [133, 1365] }, // Simpan
  { at: t0(29) + 0.05, pt: [265, 659] }, // Kopi Susu Gula Aren
  { at: t0(32), pt: [206, 442] }, // Tambah bahan
  { at: t0(33) + 0.15, pt: [198, 492] }, // Biji Kopi Espresso
  { at: t0(38) - 0.3, pt: addLineAt(1) },
  { at: t0(43) - 0.3, pt: addLineAt(2) },
  { at: t0(45) - 0.3, pt: addLineAt(3) },
  { at: t0(47) - 0.3, pt: addLineAt(5) },
  { at: t0(51) + 0.1, pt: [686, 954] }, // Simpan resep
  { at: t0(54), pt: [304, 354] }, // Tambah grup…
  { at: t0(58) - 0.1, pt: [200, 508] }, // Ukuran
  { at: t0(59) - 0.25, pt: [304, 378] }, // Tambah grup… → Gula
  { at: t0(61) - 0.25, pt: [304, 458] }, // Tambah grup… → Susu
  { at: t0(61) + 0.9, pt: [726, 538] }, // Simpan
  { at: t0(66) - 0.1, pt: [262, 598] }, // Large
  { at: t0(68) - 0.1, pt: [308, 958] }, // Oat milk
]
const RINGS: { box: Box; at: number; until?: number }[] = [
  { box: [32, 160, 828, 232], at: t0(17), until: t0(19) - 0.1 }, // Kopi category
  { box: [550, 520, 828, 584], at: t0(19) - 0.1, until: t0(19) + 0.3 }, // Tambah menu
  { box: [64, 644, 796, 706], at: t0(22), until: t0(24) - 0.1 }, // Nama
  { box: [64, 788, 796, 850], at: t0(24), until: t0(26) - 0.1 }, // Harga
  { box: line(0), at: t0(35) - 0.05, until: t0(38) - 0.2 },
  { box: line(1), at: t0(39) - 0.05, until: t0(43) - 0.2 },
  { box: line(2), at: t0(43) + 0.25, until: t0(45) - 0.2 },
  { box: [64, 570, 796, 722], at: t0(45) + 0.2, until: t0(47) - 0.2 }, // cup + tutup
  { box: [64, 746, 796, 898], at: t0(47) + 0.2, until: t0(51) - 0.1 }, // es batu + sedotan
  { box: [576, 922, 796, 986], at: t0(51) - 0.05, until: CUTS[3] - 0.1 }, // Simpan resep
  { box: [32, 260, 828, 500], at: t0(61) + 0.25, until: t0(61) + 0.8 }, // the three groups
  { box: [244, 578, 540, 618], at: t0(66) + 0.1, until: t0(68) - 0.1 }, // Large
  { box: [290, 938, 620, 978], at: t0(68) + 0.1, until: t0(71) - 0.05 }, // Oat milk
  { box: [64, 1404, 796, 1468], at: t0(73) - 0.1, until: MAIN_END }, // Cup 16oz
  { box: [64, 1668, 796, 1732], at: t0(74) + 0.15, until: MAIN_END }, // Susu Oat 200 ml
]

// Window position (source px) at a global time: springs to each shot's scroll.
const useScroll = (start: number) => {
  const frame = useCurrentFrame() + start
  let y = 0
  for (const s of SHOTS) {
    if (s.scroll === undefined) continue
    const p = spring({ frame: frame - s.at * FPS, fps: FPS, config: { damping: 20, stiffness: 110, mass: 0.9 } })
    y = lerp(p, y, s.scroll)
  }
  return y
}

// Screen point (source px, at the current scroll) → frame coords, for camera targets.
const scr = (x: number, y: number, scroll: number): [number, number] => [
  CX - PHONE_W / 2 + 20 + x * K,
  PHONE_TOP + 20 + (y - scroll) * K,
]

const StepLabel: React.FC<{ start: number }> = ({ start }) => {
  const sec = useGlobalSec(start)
  const step = [...STEPS].reverse().find((s) => sec >= s.at)
  const p = useSpring(step?.at ?? 0, { damping: 12, stiffness: 190, mass: 0.6 })
  if (!step) return null
  return (
    <div
      style={{
        position: 'absolute',
        top: 140,
        left: CX - 450,
        width: 900,
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          transform: `translateY(${lerp(p, -30, 0)}px) scale(${lerp(p, 0.8, 1)})`,
          opacity: clamp01(p * 1.6),
          background: C.ink,
          color: C.paper,
          borderRadius: 999,
          padding: '14px 34px',
          fontSize: 46,
          fontWeight: 800,
          letterSpacing: -0.5,
          whiteSpace: 'nowrap',
          display: 'flex',
          gap: 14,
        }}
      >
        <span style={{ color: C.amber }}>Langkah {step.n}:</span>
        {step.label}
      </div>
    </div>
  )
}

const HookTitle: React.FC = () => {
  const sec = useGlobalSec(0)
  const pill = useSpring(t0(6) - 0.05, { damping: 10, stiffness: 210, mass: 0.55 }) // "cuma semenit"
  const out = clamp01((sec - (CUTS[1] - 0.25)) / 0.2)
  if (out >= 1) return null
  return (
    <div
      style={{
        position: 'absolute',
        top: 128,
        left: CX - 450,
        width: 900,
        textAlign: 'center',
        color: C.ink,
        opacity: 1 - out,
      }}
    >
      <div style={{ fontSize: 104, fontWeight: 900, letterSpacing: -3, lineHeight: 1.02 }}>
        Bikin menu
        <br />
        dan resep
      </div>
      <div
        style={{
          display: 'inline-block',
          marginTop: 18,
          transform: `scale(${pill})`,
          background: C.amber,
          color: C.ink,
          borderRadius: 999,
          padding: '6px 34px',
          fontSize: 50,
          fontWeight: 800,
        }}
      >
        1 menit
      </div>
    </div>
  )
}

const HookSticker: React.FC = () => {
  const sec = useGlobalSec(0)
  const p = useSpring(t0(10) - 0.05, { damping: 9, stiffness: 210, mass: 0.6 }) // "langsung dari HP"
  const out = clamp01((sec - (CUTS[1] - 0.3)) / 0.2)
  if (out >= 1 || p <= 0.001) return null
  return (
    <div
      style={{
        position: 'absolute',
        top: 1330,
        left: CX - 280,
        width: 560,
        textAlign: 'center',
        transform: `rotate(-4deg) scale(${p * (1 - out)})`,
        background: C.ink,
        color: C.paper,
        borderRadius: 999,
        padding: '26px 0',
        border: `6px solid ${C.amber}`,
        boxShadow: '0 24px 50px rgba(70,45,15,0.3)',
        fontSize: 64,
        fontWeight: 900,
        letterSpacing: -1.5,
      }}
    >
      Bisa dari HP
    </div>
  )
}

const Main: React.FC = () => {
  const start = 0
  const sec = useGlobalSec(start)
  const scroll = useScroll(start)
  const shot = [...SHOTS].reverse().find((s) => sec >= s.at) ?? SHOTS[0]
  const pt = (x: number, y: number) => scr(x, y, 0)
  // Gentle zooms toward the part being talked about (≤ ×1.12), back to 1 between steps.
  const cam = [
    { at: CUTS[1], zoom: 1, pt: pt(430, 640) },
    { at: t0(21), zoom: 1.12, pt: scr(430, 760, 300) },
    { at: t0(26) + 0.35, zoom: 1, pt: pt(430, 640) },
    { at: t0(32), zoom: 1.12, pt: pt(430, 560) },
    { at: CUTS[3], zoom: 1.12, pt: pt(430, 420) },
    { at: CUTS[4], zoom: 1, pt: pt(430, 640) },
    { at: t0(72), zoom: 1.1, pt: scr(430, 1560, 660) },
  ].map((c) => ({ at: c.at, zoom: c.zoom, x: c.pt[0], y: c.pt[1] }))
  const toScreen = (x: number, y: number): [number, number] => [x * K, (y - scroll) * K]
  return (
    <Paper>
      <Camera start={start} keys={cam}>
        <div style={{ position: 'absolute', top: PHONE_TOP, left: CX - PHONE_W / 2 }}>
          <Phone src={`screens/${shot.src}.png`} width={PHONE_W} imgH={VIEW_H} srcW={SRC_W} scrollY={scroll}>
            {RINGS.map((r, j) => {
              const [x0, y0] = toScreen(r.box[0], r.box[1])
              const [x1, y1] = toScreen(r.box[2], r.box[3])
              return <Ring key={j} box={[x0, y0, x1, y1]} at={r.at} until={r.until} start={start} scale={1} />
            })}
            {TAPS.map((tp, j) => {
              const [x, y] = toScreen(...tp.pt)
              return <Tap key={j} x={x} y={y} at={tp.at} start={start} />
            })}
          </Phone>
        </div>
      </Camera>
      {/* caption band stays fixed above the camera layer */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: W,
          height: 500,
          // solid down to the phone's top edge, so a zoomed phone slides under the band cleanly
          background: `linear-gradient(${C.paper} 484px, rgba(246,240,228,0) 500px)`,
        }}
      />
      <HookTitle />
      <StepLabel start={start} />
      <Captions start={start} tokens={tokens} pages={PAGES} top={236} height={200} fontSize={80} />
      <DemoNote top={446} />
      <HookSticker />
    </Paper>
  )
}

// Cashier screen (1920×1200, public/screens/kasir-03-menu.png) as a card: the menu grid, with the item tile ringed.
const KASIR_WIN: [number, number, number, number] = [150, 70, 1330, 940]
const KASIR_CARD_W = 860
const KK = KASIR_CARD_W / (KASIR_WIN[2] - KASIR_WIN[0])

const End: React.FC = () => {
  const start = s2f(CUTS[5])
  const card = useSpring(CUTS[5] + 0.05, { damping: 15, stiffness: 170, mass: 0.7 })
  const tag = useSpring(CUTS[5] + 0.45, { damping: 10, stiffness: 210, mass: 0.55 })
  const cardTop = 370
  const tile: [number, number, number, number] = [184, 198, 448, 364]
  return (
    <EndCard
      start={start}
      logoAt={CUTS[5] + 0.02}
      logoTop={130}
      headlineAt={t0(79) - 0.05} // "Mau coba"
      headlineTop={1050}
      buttonAt={t0(83) - 0.1} // "DM kami"
      pulseAt={t0(83)}
      buttonTop={1310}
      headline={
        <div style={{ fontSize: 104, fontWeight: 900, letterSpacing: -3, lineHeight: 1.04 }}>
          Mau coba
          <br />
          di kedaimu?
        </div>
      }
    >
      <div
        style={{
          position: 'absolute',
          top: cardTop,
          left: CX - KASIR_CARD_W / 2,
          width: KASIR_CARD_W,
          height: (KASIR_WIN[3] - KASIR_WIN[1]) * KK,
          borderRadius: 36,
          overflow: 'hidden',
          background: '#FFF8F2',
          boxShadow: '0 30px 60px rgba(70,45,15,0.3)',
          transform: `translateY(${lerp(card, 260, 0)}px) scale(${lerp(card, 0.9, 1)})`,
          opacity: clamp01(card * 2),
        }}
      >
        <Img
          src={staticFile('screens/kasir-03-menu.png')}
          style={{ position: 'absolute', width: 1920 * KK, left: -KASIR_WIN[0] * KK, top: -KASIR_WIN[1] * KK }}
        />
        <Ring
          box={[
            (tile[0] - KASIR_WIN[0]) * KK,
            (tile[1] - KASIR_WIN[1]) * KK,
            (tile[2] - KASIR_WIN[0]) * KK,
            (tile[3] - KASIR_WIN[1]) * KK,
          ]}
          at={CUTS[5] + 0.35}
          start={start}
          scale={1}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          top: cardTop - 34,
          left: CX + 40,
          transform: `rotate(-3deg) scale(${tag})`,
          transformOrigin: 'left center',
          background: C.ink,
          color: C.paper,
          borderRadius: 999,
          padding: '12px 30px',
          fontSize: 42,
          fontWeight: 800,
          whiteSpace: 'nowrap',
        }}
      >
        ✓ Sudah ada di kasir
      </div>
    </EndCard>
  )
}

export const T1: React.FC = () => {
  useFonts()
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Sequence from={0} durationInFrames={s2f(MAIN_END)}>
        <SceneStart.Provider value={0}>
          <Main />
        </SceneStart.Provider>
      </Sequence>
      <Sequence from={s2f(MAIN_END)} durationInFrames={s2f(T1_END) - s2f(MAIN_END)}>
        <SceneStart.Provider value={s2f(MAIN_END)}>
          <End />
        </SceneStart.Provider>
      </Sequence>
      <Audio src={staticFile('t1/voice.mp3')} />
    </AbsoluteFill>
  )
}

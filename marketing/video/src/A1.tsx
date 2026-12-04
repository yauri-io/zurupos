import React from 'react'
import { AbsoluteFill, Audio, Img, Sequence, spring, staticFile } from 'remotion'
import { C, CX, FPS, Token, W, clamp01, lerp, s2f } from './components/brand'
import { Captions as A1Captions, Page } from './components/Captions'
import { DemoNote, EndCard } from './components/EndCard'
import { useFonts } from './components/fonts'
import { Camera, CountUp, Enter, Paper, SceneStart, useGlobalSec, useSpring } from './components/motion'
import { Phone } from './components/Phone'
import { Ring } from './components/Ring'
import { Tap } from './components/Tap'
// A1 "Modalnya berapa?" narration (plan v1.3): processed take and its word timings.
import tokensJson from '../public/a1/tokens.json'

const tokens = tokensJson as Token[]
const t0 = (i: number) => tokens[i].startMs / 1000

// Word indexes (A1 narration, cues removed):
//  0 Kopi … 8 coba? | 9 Nah, … 18 bayarnya. | 19 Tunai, 20 kris, 21 debit, 22 semua 23 kecatat!
// 24 Terus … 35 shot-nya. | 36 Jadi 37 margin … 41 jelas! | 42 Penjualan, 43 stok … 46 habis?
// 47 Cek 48 aja 49 dari 50 HP, 51 di 52 mana 53 aja. | 54 Satu 55 harga, 56 semua 57 fitur,
// 58 laporan 59 online 60 juga 61 udah 62 termasuk. 63 Seratus 64 dua 65 puluh 66 ribu 67 sebulan!
// 68 Kita 69 lagi 70 cari 71 lima 72 kedai 73 kopi 74 buat 75 coba 76 gratis 77 tiga 78 bulan.
// 79 DM 80 kami, 81 ya!
// Scene cuts land just before the first word of each beat.
const CUTS = [0, t0(9) - 0.06, t0(24) - 0.1, t0(36) - 0.1, t0(42) - 0.1, t0(54) - 0.1, t0(68) - 0.1]
// About 1.1 s after the last word, rounded up to a whole frame.
export const A1_END = Math.ceil((tokens[tokens.length - 1].endMs / 1000 + 1.1) * FPS) / FPS
const sceneFrom = (i: number) => s2f(CUTS[i])
const sceneLen = (i: number) => s2f(i + 1 < CUTS.length ? CUTS[i + 1] : A1_END) - sceneFrom(i)

// ---------- word-timed captions ----------
const PAGES: Page[] = [
  { from: 9, to: 11 },
  { from: 12, to: 14 },
  { from: 15, to: 16 },
  { from: 17, to: 18 },
  { from: 19, to: 20, display: { 20: 'QRIS,' }, key: [20] },
  { from: 21, to: 21 },
  { from: 22, to: 23, key: [23] },
  { from: 24, to: 25 },
  { from: 26, to: 27, key: [27] },
  { from: 28, to: 29 },
  { from: 30, to: 32, key: [31, 32] },
  { from: 33, to: 35, key: [34, 35] },
  { from: 36, to: 37, key: [37] },
  { from: 38, to: 39 },
  { from: 40, to: 41, key: [41] },
  { from: 42, to: 43 },
  { from: 44, to: 46, key: [46] },
  { from: 47, to: 48 },
  { from: 49, to: 50, key: [50] },
  { from: 51, to: 53, key: [52, 53] },
]

const Captions: React.FC<{ start: number }> = ({ start }) => (
  <A1Captions start={start} tokens={tokens} pages={PAGES} />
)

// ---------- scenes ----------
const Cup: React.FC<{ start: number }> = ({ start }) => {
  const sec = useGlobalSec(start)
  const wob = Math.sin(sec * 3.2) * 1.5
  return (
    <div style={{ position: 'relative', width: 300, height: 380, transform: `rotate(${wob}deg)` }}>
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: -10,
          width: 320,
          height: 46,
          background: C.ink,
          borderRadius: 14,
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 40,
          left: 10,
          width: 280,
          height: 340,
          background: '#FFFDF8',
          border: `10px solid ${C.ink}`,
          clipPath: 'polygon(0 0, 100% 0, 88% 100%, 12% 100%)',
          boxSizing: 'border-box',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 150,
          left: 24,
          width: 252,
          height: 120,
          background: C.amber,
          clipPath: 'polygon(0 0, 100% 0, 95% 100%, 5% 100%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 186,
          width: 300,
          textAlign: 'center',
          fontWeight: 900,
          fontSize: 40,
          color: C.ink,
          letterSpacing: 2,
        }}
      >
        zuru
      </div>
    </div>
  )
}

const Hook: React.FC = () => {
  const start = sceneFrom(0)
  const sec = useGlobalSec(start)
  const priceP = useSpring(t0(4)) // "dua ribu" lands
  const qP = useSpring(t0(6) - 0.05, { damping: 9, stiffness: 200, mass: 0.6 })
  const tagP = useSpring(t0(7), { damping: 8, stiffness: 220, mass: 0.5 })
  const shift = lerp(qP, 0, -150)
  const wiggle = sec > t0(8) ? Math.sin((sec - t0(8)) * 26) * Math.exp(-(sec - t0(8)) * 4) * 10 : 0
  return (
    <Paper>
      <div
        style={{
          position: 'absolute',
          top: 210 + shift,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.ink,
        }}
      >
        <div style={{ fontSize: 104, fontWeight: 800, letterSpacing: -2 }}>Kopi susu</div>
        <div
          style={{
            fontSize: 168,
            fontWeight: 900,
            letterSpacing: -5,
            lineHeight: 1,
            transform: `scale(${1 + 0.1 * Math.sin(Math.PI * clamp01(priceP))})`,
          }}
        >
          Rp 22.000
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 560 + shift,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          fontSize: 112,
          fontWeight: 900,
          color: C.amberDark,
          letterSpacing: -3,
          lineHeight: 1.02,
          transform: `translateY(${lerp(qP, 80, 0)}px) scale(${lerp(qP, 0.6, 1)})`,
          opacity: clamp01(qP * 1.5),
        }}
      >
        Modalnya
        <br />
        berapa<span style={{ display: 'inline-block', transform: `rotate(${wiggle}deg)` }}>?</span>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 980,
          left: CX - 150,
          transform: `scale(${lerp(clamp01(sec / 0.01), 1, 1)})`,
        }}
      >
        <Cup start={start} />
        <div
          style={{
            position: 'absolute',
            top: 70,
            left: 250,
            transform: `rotate(-8deg) scale(${tagP})`,
            transformOrigin: 'left center',
            background: C.ink,
            color: C.paper,
            fontWeight: 800,
            fontSize: 46,
            padding: '14px 26px',
            borderRadius: 16,
            whiteSpace: 'nowrap',
          }}
        >
          Modal = Rp ?
        </div>
      </div>
    </Paper>
  )
}

// Cashier (tablet, 1920×1200 captures from public/screens/) shown as a square card:
// a 960×960 window into the screen. Each step shows its own real screen.
const KASIR = 'screens/'
const CARD_W = 840
const CARD_K = CARD_W / 960
type KasirStep = { src: string; from: number; win: [number, number] }

const Cashier: React.FC = () => {
  const start = sceneFrom(1)
  const sec = useGlobalSec(start)
  const doneAt = t0(23) + 0.12 // "kecatat!" → Selesai tapped, order done
  // [chip, tap point in source px, time]
  const chips: [string, number, number, number][] = [
    ['Tunai', 1063, 156, t0(19)],
    ['QRIS', 1190, 156, t0(20)],
    ['Debit', 1302, 156, t0(21)],
  ]
  // Right half of the payment screen (method chips + keypad), then the left half (Lunas), then Done.
  const steps: KasirStep[] = [
    { src: 'kasir-07-bayar.png', from: 0, win: [960, 90] },
    { src: 'kasir-09-bayar-qris-sisa.png', from: t0(20) + 0.1, win: [960, 90] },
    { src: 'kasir-12-bayar-debit.png', from: t0(21) + 0.1, win: [960, 90] },
    { src: 'kasir-10-bayar-lunas.png', from: t0(22) - 0.08, win: [0, 90] },
    { src: 'kasir-11-selesai.png', from: doneAt, win: [480, 120] },
  ]
  const cur = [...steps].reverse().find((s) => sec >= s.from) ?? steps[0]
  const swap = useSpring(cur.from, { damping: 15, stiffness: 190, mass: 0.6 })
  const bump = cur.from > 0 ? lerp(clamp01(swap), 0.96, 1) : 1
  const toCard = (x: number, y: number, win: [number, number]): [number, number] => [
    (x - win[0]) * CARD_K,
    (y - win[1]) * CARD_K,
  ]
  const lunasWin: [number, number] = [0, 90]
  return (
    <Paper>
      <Captions start={start} />
      <div style={{ position: 'absolute', top: 500, left: CX - CARD_W / 2 }}>
        <Enter>
          <div
            style={{
              position: 'relative',
              width: CARD_W,
              height: CARD_W,
              borderRadius: 40,
              overflow: 'hidden',
              background: '#FFF8F2',
              boxShadow: '0 40px 80px rgba(70,45,15,0.25)',
              transform: `scale(${bump})`,
            }}
          >
            <Img
              src={staticFile(KASIR + cur.src)}
              style={{
                position: 'absolute',
                width: 1920 * CARD_K,
                left: -cur.win[0] * CARD_K,
                top: -cur.win[1] * CARD_K,
              }}
            />
            {chips.map(([name, x, y, at]) => {
              const [cx, cy] = toCard(x, y, [960, 90])
              return <Tap key={name} x={cx} y={cy} at={at} start={start} />
            })}
            {sec < doneAt && (
              <Tap x={toCard(480, 545, lunasWin)[0]} y={toCard(480, 545, lunasWin)[1]} at={doneAt - 0.25} start={start} />
            )}
          </div>
        </Enter>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 1390,
          left: CX - 450,
          width: 900,
          display: 'flex',
          justifyContent: 'center',
          gap: 18,
        }}
      >
        {chips.map(([name, , , at]) => {
          const p = spring({
            frame: Math.round(sec * FPS) - at * FPS,
            fps: FPS,
            config: { damping: 10, stiffness: 220, mass: 0.5 },
          })
          return (
            <div
              key={name}
              style={{
                transform: `scale(${p})`,
                background: C.ink,
                color: C.paper,
                fontWeight: 800,
                fontSize: 48,
                padding: '16px 34px',
                borderRadius: 999,
              }}
            >
              {name}
            </div>
          )
        })}
      </div>
    </Paper>
  )
}

const PHONE_W = 780
const PHONE_SCALE = (PHONE_W - 40) / 1212
const PHONE_TOP = 470
// Screen point (source px) → frame coords, for camera targets.
const scr = (x: number, y: number): [number, number] => [
  CX - PHONE_W / 2 + 20 + x * PHONE_SCALE,
  PHONE_TOP + 20 + y * PHONE_SCALE,
]

const PhoneScene: React.FC<{
  i: number
  src: string
  rings: { box: [number, number, number, number]; at: number; until?: number }[]
  cam: { at: number; zoom: number; pt: [number, number] }[]
  extra?: React.ReactNode
  from?: 'bottom' | 'right'
}> = ({ i, src, rings, cam, extra, from }) => {
  const start = sceneFrom(i)
  return (
    <Paper>
      <Camera
        start={start}
        keys={cam.map((c) => {
          const [x, y] = scr(...c.pt)
          return { at: c.at, zoom: c.zoom, x, y }
        })}
      >
        <div style={{ position: 'absolute', top: PHONE_TOP, left: CX - PHONE_W / 2 }}>
          <Enter from={from}>
            <Phone src={src} width={PHONE_W} imgH={1690}>
              {rings.map((r, j) => (
                <Ring key={j} box={r.box} at={r.at} until={r.until} start={start} scale={PHONE_SCALE} />
              ))}
            </Phone>
          </Enter>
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
          background: `linear-gradient(${C.paper} 88%, rgba(246,240,228,0))`,
        }}
      />
      <Captions start={start} />
      {extra}
    </Paper>
  )
}

const Recipe: React.FC = () => (
  <PhoneScene
    i={2}
    src="recipe.png"
    from="right"
    rings={[
      { box: [40, 844 + 320, 1172, 844 + 795], at: t0(26), until: t0(31) - 0.1 },
      { box: [40, 844 + 650, 1172, 844 + 715], at: t0(31) },
      { box: [56, 844 + 80, 430, 844 + 136], at: t0(34) },
      { box: [40, 844 + 320, 1172, 844 + 386], at: t0(34) + 0.15 },
    ]}
    cam={[
      { at: t0(26), zoom: 1.18, pt: [606, 844 + 520] },
      { at: t0(34), zoom: 1.26, pt: [606, 844 + 260] },
    ]}
  />
)

const Margin: React.FC = () => {
  const start = sceneFrom(3)
  const stickerP = useSpring(t0(40), { damping: 9, stiffness: 210, mass: 0.6 })
  return (
    <PhoneScene
      i={3}
      src="margin.png"
      rings={[{ box: [618, 488, 1180, 628], at: t0(37) }]}
      cam={[{ at: t0(37), zoom: 1.2, pt: [760, 560] }]}
      extra={
        <div
          style={{
            position: 'absolute',
            top: 1180,
            left: CX - 330,
            width: 660,
            transform: `rotate(-4deg) scale(${stickerP})`,
            background: C.amber,
            color: C.ink,
            borderRadius: 32,
            padding: '26px 0',
            textAlign: 'center',
            boxShadow: '0 24px 50px rgba(70,45,15,0.3)',
            border: `6px solid ${C.ink}`,
          }}
        >
          <div style={{ fontSize: 40, fontWeight: 700 }}>Margin 7 hari</div>
          <div style={{ fontSize: 132, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>
            <CountUp
              at={t0(40)}
              to={66.55}
              dur={0.9}
              start={start}
              fmt={(v) => `${v.toFixed(2).replace('.', ',')}%`}
            />
          </div>
        </div>
      }
    />
  )
}

const Home: React.FC = () => {
  const start = sceneFrom(4)
  const sec = useGlobalSec(start)
  const badgeAt = t0(49) // "dari HP"
  const badge = useSpring(badgeAt, { damping: 9, stiffness: 210, mass: 0.6 })
  const blink = 0.55 + 0.45 * Math.cos(Math.max(0, sec - badgeAt) * 6)
  return (
    <PhoneScene
      i={4}
      src="home.png"
      rings={[
        { box: [34, 266, 1180, 566], at: t0(42), until: t0(44) - 0.1 },
        { box: [20, 615, 1192, 745], at: t0(46) - 0.1 },
      ]}
      cam={[
        { at: t0(42), zoom: 1.12, pt: [606, 420] },
        { at: t0(46) - 0.1, zoom: 1.3, pt: [606, 690] },
        { at: t0(49), zoom: 0.94, pt: [606, 845] },
      ]}
      extra={
        <div
          style={{
            position: 'absolute',
            top: 1230,
            left: CX - 330,
            width: 660,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 26,
            transform: `rotate(-4deg) scale(${badge})`,
            background: C.ink,
            color: C.paper,
            borderRadius: 999,
            padding: '30px 0',
            boxShadow: '0 24px 50px rgba(70,45,15,0.3)',
            border: `6px solid ${C.amber}`,
            fontSize: 72,
            fontWeight: 900,
            letterSpacing: -1.5,
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: C.amber,
              opacity: blink,
              boxShadow: `0 0 0 8px rgba(200,135,58,${0.25 * blink})`,
            }}
          />
          Laporan online
        </div>
      }
    />
  )
}

const Price: React.FC = () => {
  const start = sceneFrom(5)
  const a = useSpring(t0(54)) // "Satu harga"
  const b = useSpring(t0(56)) // "semua fitur"
  const inc = useSpring(t0(58), { damping: 10, stiffness: 210, mass: 0.55 }) // "laporan online … termasuk"
  const n = useSpring(t0(63) - 0.05, { damping: 12, stiffness: 170, mass: 0.7 }) // "Seratus"
  const per = useSpring(t0(67), { damping: 10, stiffness: 220, mass: 0.5 }) // "sebulan"
  const sub = useSpring(t0(65))
  return (
    <Paper>
      <div
        style={{
          position: 'absolute',
          top: 290,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.ink,
          fontWeight: 800,
          fontSize: 100,
          letterSpacing: -2,
          lineHeight: 1.08,
        }}
      >
        <div style={{ transform: `translateY(${lerp(a, 60, 0)}px)`, opacity: clamp01(a * 1.5) }}>
          Satu harga,
        </div>
        <div style={{ transform: `translateY(${lerp(b, 60, 0)}px)`, opacity: clamp01(b * 1.5) }}>
          semua fitur.
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 570,
          left: CX - 440,
          width: 880,
          whiteSpace: 'nowrap',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          transform: `scale(${inc})`,
          background: 'rgba(200,135,58,0.18)',
          border: `5px solid ${C.amber}`,
          borderRadius: 999,
          padding: '20px 0',
          color: C.amberDark,
          fontSize: 50,
          fontWeight: 800,
          fontStyle: 'italic',
          letterSpacing: -1,
        }}
      >
        <span style={{ fontStyle: 'normal', fontWeight: 900 }}>✓</span>
        Laporan online sudah termasuk
      </div>
      <div
        style={{
          position: 'absolute',
          top: 760,
          left: CX - 470,
          width: 940,
          textAlign: 'center',
          color: C.amberDark,
          fontWeight: 900,
          fontSize: 158,
          letterSpacing: -5,
          whiteSpace: 'nowrap',
          transform: `scale(${lerp(n, 0.5, 1)})`,
          opacity: clamp01(n * 2),
        }}
      >
        Rp{' '}
        <CountUp
          at={t0(63)}
          to={120000}
          dur={1.1}
          start={start}
          fmt={(v) => (Math.round(v / 1000) * 1000).toLocaleString('id-ID')}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          top: 970,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          fontSize: 64,
          fontWeight: 700,
          color: C.ink,
          transform: `scale(${per})`,
        }}
      >
        per bulan
      </div>
      <div
        style={{
          position: 'absolute',
          top: 1140,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          fontSize: 42,
          fontWeight: 600,
          color: C.quiet,
          lineHeight: 1.45,
          opacity: clamp01(sub),
          transform: `translateY(${lerp(sub, 30, 0)}px)`,
        }}
      >
        Tanpa paket bertingkat.
        <br />
        QRIS, EDC dan laci kasir tetap dipakai.
      </div>
    </Paper>
  )
}

const Cta: React.FC = () => (
  <EndCard
    start={sceneFrom(6)}
    logoAt={CUTS[6] + 0.05}
    headlineAt={t0(71) - 0.05} // "lima kedai"
    buttonAt={t0(79) - 0.1} // "DM kami"
    pulseAt={t0(79)}
    headline={
      <>
        <div style={{ fontSize: 128, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>Gratis 3 bulan</div>
        <div style={{ fontSize: 56, fontWeight: 700, marginTop: 22 }}>untuk 5 kedai kopi pertama</div>
      </>
    }
  />
)

export const A1: React.FC = () => {
  useFonts()
  const scenes = [Hook, Cashier, Recipe, Margin, Home, Price, Cta]
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      {scenes.map((S, i) => (
        <Sequence key={i} from={sceneFrom(i)} durationInFrames={sceneLen(i)}>
          <SceneStart.Provider value={sceneFrom(i)}>
            <S />
            {i >= 2 && i <= 4 && <DemoNote />}
          </SceneStart.Provider>
        </Sequence>
      ))}
      <Audio src={staticFile('a1/voice.mp3')} />
    </AbsoluteFill>
  )
}

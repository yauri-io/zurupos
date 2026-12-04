import React from 'react'
import { AbsoluteFill, Audio, Img, Sequence, staticFile } from 'remotion'
// A3 "Lagi nggak di kedai?" narration (plan v1.5): processed take and its word timings.
import tokensJson from '../public/a3/tokens.json'
import { C, CX, FPS, Token, W, clamp01, lerp, s2f, wordStart } from './components/brand'
import { Captions, Page } from './components/Captions'
import { DemoNote, EndCard } from './components/EndCard'
import { useFonts } from './components/fonts'
import { Camera, CountUp, Enter, Paper, SceneStart, useGlobalSec, useSpring } from './components/motion'
import { Phone } from './components/Phone'
import { Ring } from './components/Ring'

const tokens = tokensJson as Token[]
const t0 = wordStart(tokens)

// Word indexes (A3 narration, cues removed):
//  0 Lagi 1 nggak 2 di 3 kedai? 4 Hari 5 ini 6 laku 7 berapa, 8 ya? | 9 Buka 10 Zuru 11 di 12 HP,
// 13 dari 14 mana 15 aja. 16 Penjualan, 17 jumlah 18 pesanan, 19 semua 20 langsung 21 kelihatan. |
// 22 Tunai, 23 kris, 24 debit, 25 dipisah 26 per 27 cara 28 bayar. 29 Tinggal 30 cocokin 31 sama
// 32 mutasi 33 bank 34 dan 35 uang 36 di 37 laci. | 38 Stok 39 mau 40 habis? 41 Kelihatan 42 juga,
// 43 plus 44 dapat 45 email. | 46 Semua 47 laporan 48 online 49 udah 50 termasuk, | 51 nggak 52 perlu
// 53 upgrade. 54 Seratus 55 dua 56 puluh 57 ribu 58 sebulan. | 59 Kita 60 lagi 61 cari 62 lima 63 kedai
// 64 kopi 65 buat 66 coba 67 gratis 68 tiga 69 bulan. 70 DM 71 kami, 72 ya!
// Scene cuts land just before the first word of each beat. The sales-by-hour scene carries
// "Semua laporan online udah termasuk"; the price card starts on "nggak perlu upgrade".
const CUTS = [0, t0(9) - 0.1, t0(22) - 0.1, t0(38) - 0.1, t0(46) - 0.1, t0(51) - 0.1, t0(59) - 0.1]
// About 1.1 s after the last word, rounded up to a whole frame.
export const A3_END = Math.ceil((tokens[tokens.length - 1].endMs / 1000 + 1.1) * FPS) / FPS
const sceneFrom = (i: number) => s2f(CUTS[i])
const sceneLen = (i: number) => s2f(i + 1 < CUTS.length ? CUTS[i + 1] : A3_END) - sceneFrom(i)

// ---------- word-timed captions ----------
const PAGES: Page[] = [
  { from: 9, to: 12, key: [10, 12] },
  { from: 13, to: 15, key: [14, 15] },
  { from: 16, to: 16, key: [16] },
  { from: 17, to: 18, key: [18] },
  { from: 19, to: 21, key: [21] },
  { from: 22, to: 24, display: { 23: 'QRIS,' }, key: [22, 23, 24] },
  { from: 25, to: 28, key: [25] },
  { from: 29, to: 31, key: [30] },
  { from: 32, to: 33, key: [32, 33] },
  { from: 34, to: 37, key: [35, 37] },
  { from: 38, to: 40, key: [40] },
  { from: 41, to: 42 },
  { from: 43, to: 45, key: [45] },
  { from: 46, to: 48, key: [47, 48] },
  { from: 49, to: 50, key: [50] },
]

const Caps: React.FC<{ start: number }> = ({ start }) => <Captions start={start} tokens={tokens} pages={PAGES} />

// ---------- phone with a dashboard capture (860 px wide sources from public/screens/) ----------
const SRC_W = 860
const PHONE_W = 780
const PHONE_SCALE = (PHONE_W - 40) / SRC_W
const PHONE_TOP = 450
// Screen point (source px, after scrolling) → frame coords, for camera targets.
const scr = (x: number, y: number): [number, number] => [
  CX - PHONE_W / 2 + 20 + x * PHONE_SCALE,
  PHONE_TOP + 20 + y * PHONE_SCALE,
]

type RingSpec = { box: [number, number, number, number]; at: number; until?: number }

const PhoneScene: React.FC<{
  i: number
  src: string
  rings: RingSpec[]
  cam: { at: number; zoom: number; pt: [number, number] }[]
  scrollY?: number
  over?: React.ReactNode // inside the camera layer, above the phone
  extra?: React.ReactNode // fixed, above the caption band
}> = ({ i, src, rings, cam, scrollY = 0, over, extra }) => {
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
          <Enter>
            <Phone src={src} width={PHONE_W} imgH={1690} srcW={SRC_W} scrollY={scrollY}>
              {rings.map((r, j) => (
                <Ring
                  key={j}
                  box={[r.box[0], r.box[1] - scrollY, r.box[2], r.box[3] - scrollY]}
                  at={r.at}
                  until={r.until}
                  start={start}
                  scale={PHONE_SCALE}
                />
              ))}
            </Phone>
          </Enter>
        </div>
        {over}
      </Camera>
      {/* caption band stays fixed above the camera layer */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: W,
          height: 480,
          background: `linear-gradient(${C.paper} 88%, rgba(246,240,228,0))`,
        }}
      />
      <Caps start={start} />
      {extra}
    </Paper>
  )
}

// Tilted sticker that springs in at `at` (global seconds).
const Sticker: React.FC<{
  at: number
  top: number
  width: number
  rot?: number
  dark?: boolean
  left?: number
  children: React.ReactNode
}> = ({ at, top, width, rot = -4, dark = false, left, children }) => {
  const p = useSpring(at, { damping: 9, stiffness: 210, mass: 0.6 })
  return (
    <div
      style={{
        position: 'absolute',
        top,
        left: left ?? CX - width / 2,
        width,
        transform: `rotate(${rot}deg) scale(${p})`,
        background: dark ? C.ink : C.amber,
        color: dark ? C.paper : C.ink,
        border: `6px solid ${dark ? C.amber : C.ink}`,
        borderRadius: 32,
        boxShadow: '0 24px 50px rgba(70,45,15,0.3)',
        textAlign: 'center',
        fontFamily: 'Inter',
      }}
    >
      {children}
    </div>
  )
}

// ---------- scene 0: hook ----------
const Shop: React.FC = () => (
  // A small shopfront, drawn in brand colours: the shop the owner is away from.
  <div style={{ position: 'relative', width: 230, height: 200 }}>
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: 230,
        height: 62,
        borderRadius: '14px 14px 0 0',
        border: `6px solid ${C.ink}`,
        boxSizing: 'border-box',
        background: `repeating-linear-gradient(90deg, ${C.amber} 0 32px, #FFFDF8 32px 64px)`,
      }}
    />
    <div
      style={{
        position: 'absolute',
        top: 56,
        left: 14,
        width: 202,
        height: 144,
        border: `6px solid ${C.ink}`,
        borderTop: 'none',
        boxSizing: 'border-box',
        background: '#FFFDF8',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 18,
          left: 18,
          width: 78,
          height: 56,
          border: `5px solid ${C.ink}`,
          boxSizing: 'border-box',
          background: 'rgba(200,135,58,0.25)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          right: 22,
          width: 58,
          height: 100,
          border: `5px solid ${C.ink}`,
          borderBottom: 'none',
          boxSizing: 'border-box',
          background: C.amber,
        }}
      />
    </div>
    <div
      style={{
        position: 'absolute',
        top: 210,
        width: 230,
        textAlign: 'center',
        fontSize: 34,
        fontWeight: 800,
        color: C.quiet,
        letterSpacing: 1,
      }}
    >
      KEDAI
    </div>
  </div>
)

const HOOK_PHONE_W = 470
const Hook: React.FC = () => {
  const start = sceneFrom(0)
  const sec = useGlobalSec(start)
  const q = useSpring(t0(4) - 0.05, { damping: 10, stiffness: 200, mass: 0.6 }) // "Hari ini laku berapa"
  const rpP = useSpring(t0(6), { damping: 9, stiffness: 220, mass: 0.5 }) // "laku"
  const wiggle = sec > t0(8) ? Math.sin((sec - t0(8)) * 26) * Math.exp(-(sec - t0(8)) * 4) * 10 : 0
  const bob = Math.sin(sec * 2.2) * 6
  return (
    <Paper>
      <div
        style={{
          position: 'absolute',
          top: 170,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.ink,
          fontSize: 116,
          fontWeight: 900,
          letterSpacing: -4,
          lineHeight: 1.0,
        }}
      >
        Lagi nggak
        <br />
        di kedai?
      </div>
      <div
        style={{
          position: 'absolute',
          top: 420,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.amberDark,
          fontSize: 92,
          fontWeight: 900,
          letterSpacing: -3,
          lineHeight: 1.02,
          transform: `translateY(${lerp(q, 70, 0)}px) scale(${lerp(q, 0.6, 1)})`,
          opacity: clamp01(q * 1.5),
        }}
      >
        Hari ini laku
        <br />
        berapa<span style={{ display: 'inline-block', transform: `rotate(${wiggle}deg)` }}>?</span>
      </div>
      {/* dashed path from the phone to the shop */}
      <svg style={{ position: 'absolute', top: 0, left: 0 }} width={W} height={1920}>
        <path
          d="M 600 1170 C 700 1200, 700 1290, 760 1320"
          fill="none"
          stroke={C.quiet}
          strokeWidth={6}
          strokeDasharray="4 18"
          strokeLinecap="round"
        />
      </svg>
      <div style={{ position: 'absolute', top: 1300, left: 715, opacity: 0.9 }}>
        <Shop />
      </div>
      <div
        style={{
          position: 'absolute',
          top: 690 + bob,
          left: CX - 90 - HOOK_PHONE_W / 2,
          transform: 'rotate(-6deg)',
        }}
      >
        <Phone src="screens/dash-beranda.png" width={HOOK_PHONE_W} imgH={1000} srcW={SRC_W}>
          <AbsoluteFill
            style={{
              background: 'rgba(26,26,26,0.6)',
              backdropFilter: 'blur(7px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: C.paper,
              fontFamily: 'Inter',
              fontWeight: 900,
              fontSize: 120,
              letterSpacing: -4,
            }}
          >
            <span style={{ transform: `scale(${1 + 0.12 * Math.sin(Math.PI * clamp01(rpP))})` }}>
              Rp ?
            </span>
          </AbsoluteFill>
        </Phone>
      </div>
    </Paper>
  )
}

// ---------- scene 1: home ----------
const Home: React.FC = () => {
  const start = sceneFrom(1)
  const sec = useGlobalSec(start)
  const badgeAt = t0(13) // "dari mana aja"
  const badge = useSpring(badgeAt, { damping: 9, stiffness: 210, mass: 0.6 })
  const blink = 0.55 + 0.45 * Math.cos(Math.max(0, sec - badgeAt) * 6)
  return (
    <PhoneScene
      i={1}
      src="screens/dash-beranda.png"
      rings={[
        { box: [34, 266, 416, 402], at: t0(16), until: t0(19) - 0.1 },
        { box: [444, 266, 826, 402], at: t0(17), until: t0(19) - 0.1 },
        { box: [34, 266, 826, 566], at: t0(19) },
      ]}
      cam={[
        { at: t0(9) + 0.2, zoom: 1.0, pt: [430, 700] },
        { at: t0(16) - 0.05, zoom: 1.14, pt: [430, 250] },
      ]}
      extra={
        <>
          <Sticker at={t0(16)} top={1040} width={720} rot={-3}>
            <div style={{ fontSize: 40, fontWeight: 700, paddingTop: 22 }}>Penjualan bersih hari ini</div>
            <div
              style={{
                fontSize: 108,
                fontWeight: 900,
                letterSpacing: -4,
                lineHeight: 1.05,
                paddingBottom: 18,
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Rp{' '}
              <CountUp
                at={t0(16)}
                to={819200}
                dur={1.0}
                start={start}
                fmt={(v) => (Math.round(v / 100) * 100).toLocaleString('id-ID')}
              />
            </div>
          </Sticker>
          <div
            style={{
              position: 'absolute',
              top: 1320,
              left: CX - 340,
              width: 680,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 24,
              transform: `rotate(3deg) scale(${badge})`,
              background: C.ink,
              color: C.paper,
              borderRadius: 999,
              padding: '26px 0',
              boxShadow: '0 24px 50px rgba(70,45,15,0.3)',
              border: `6px solid ${C.amber}`,
              fontFamily: 'Inter',
              fontSize: 64,
              fontWeight: 900,
              letterSpacing: -1.5,
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: C.amber,
                opacity: blink,
                boxShadow: `0 0 0 8px rgba(200,135,58,${0.25 * blink})`,
              }}
            />
            Online, real-time
          </div>
        </>
      }
    />
  )
}

// ---------- scene 2: payments ----------
// Rows in dash-laporan-pembayaran (source px): Tunai, Kartu debit, then four QRIS rows.
const ROW_TUNAI: [number, number, number, number] = [34, 498, 826, 594]
const ROW_DEBIT: [number, number, number, number] = [34, 596, 826, 692]
const ROWS_QRIS: [number, number, number, number] = [34, 694, 826, 1084]
const Payments: React.FC = () => (
  <PhoneScene
    i={2}
    src="screens/dash-laporan-pembayaran.png"
    rings={[
      { box: ROW_TUNAI, at: t0(22), until: t0(25) - 0.1 },
      { box: ROWS_QRIS, at: t0(23), until: t0(25) - 0.1 },
      { box: ROW_DEBIT, at: t0(24), until: t0(25) - 0.1 },
      { box: [34, 498, 826, 1084], at: t0(25), until: t0(32) - 0.15 },
      { box: [34, 596, 826, 1084], at: t0(32), until: t0(35) - 0.1 },
      { box: ROW_TUNAI, at: t0(35) },
    ]}
    cam={[
      { at: t0(22) - 0.05, zoom: 1.08, pt: [430, 560] },
      { at: t0(29), zoom: 0.94, pt: [430, 420] },
    ]}
    extra={
      <>
        <Sticker at={t0(32)} top={1385} width={700} rot={-2} dark>
          <div style={{ fontSize: 46, fontWeight: 800, padding: '14px 0' }}>
            QRIS + debit <span style={{ color: C.amber }}>→</span> mutasi bank
          </div>
        </Sticker>
        <Sticker at={t0(35)} top={1505} width={620} rot={1.5}>
          <div style={{ fontSize: 46, fontWeight: 800, padding: '14px 0' }}>Tunai → uang di laci</div>
        </Sticker>
      </>
    }
  />
)

// ---------- scene 3: stock + low-stock email ----------
// Two real crops of the low-stock email (Mailpit capture, 860 px wide): headers, then the body.
const EMAIL_SRC = 'screens/email-stok-menipis-susu-segar-mailpit.png'
const EMAIL_W = 700
const EMAIL_SCALE = (EMAIL_W - 40) / SRC_W
const CROPS = [
  { y0: 140, y1: 335, at: 20 },
  { y0: 595, y1: 905, at: 235 },
]
const Crop: React.FC<{ y0: number; y1: number; at: number }> = ({ y0, y1, at }) => (
  <div
    style={{
      position: 'absolute',
      top: at * EMAIL_SCALE,
      left: 0,
      width: SRC_W * EMAIL_SCALE,
      height: (y1 - y0) * EMAIL_SCALE,
      overflow: 'hidden',
    }}
  >
    <Img src={staticFile(EMAIL_SRC)} style={{ width: SRC_W * EMAIL_SCALE, marginTop: -y0 * EMAIL_SCALE }} />
  </div>
)

const Stock: React.FC = () => {
  const start = sceneFrom(3)
  const emailAt = t0(43) - 0.1 // "plus dapat email"
  const p = useSpring(emailAt, { damping: 15, stiffness: 160, mass: 0.8 })
  // email-crop coords → screen coords for its rings
  const subj: [number, number, number, number] = [250, 20 + (240 - 140), 760, 20 + (335 - 140)]
  const row: [number, number, number, number] = [26, 235 + (770 - 595), 560, 235 + (825 - 595)]
  return (
    <PhoneScene
      i={3}
      src="screens/dash-stok-menipis.png"
      rings={[
        { box: [34, 394, 826, 652], at: t0(38), until: t0(41) - 0.1 },
        { box: [34, 524, 826, 652], at: t0(41) },
      ]}
      cam={[{ at: t0(38) - 0.05, zoom: 1.12, pt: [430, 520] }]}
      extra={
        <div
          style={{
            position: 'absolute',
            top: 1060,
            left: CX - EMAIL_W / 2 + 50,
            transform: `translateX(${lerp(p, 1100, 0)}px) rotate(${lerp(p, 10, 3)}deg)`,
          }}
        >
          <Phone width={EMAIL_W} imgH={560} srcW={SRC_W} bg="#FFFFFF">
            {CROPS.map((c) => (
              <Crop key={c.y0} {...c} />
            ))}
            <Ring box={subj} at={t0(44)} start={start} scale={EMAIL_SCALE} />
            <Ring box={row} at={t0(45)} start={start} scale={EMAIL_SCALE} />
          </Phone>
        </div>
      }
    />
  )
}

// ---------- scene 4: sales by hour ----------
const Hours: React.FC = () => {
  const start = sceneFrom(4)
  const scrollP = useSpring(CUTS[4] + 0.12, { damping: 18, stiffness: 150, mass: 0.8 })
  const scrollY = 640 * scrollP
  return (
    <PhoneScene
      i={4}
      src="screens/dash-laporan-penjualan-per-jam.png"
      scrollY={scrollY}
      rings={[
        { box: [138, 1392, 310, 1672], at: t0(48) - 0.1 },
        { box: [586, 1392, 702, 1672], at: t0(48) },
      ]}
      cam={[]}
      extra={
        <Sticker at={t0(48) + 0.1} top={1400} width={420} rot={-3} dark>
          <div style={{ fontSize: 52, fontWeight: 900, padding: '14px 0' }}>Jam ramai</div>
        </Sticker>
      }
    />
  )
}
// ---------- scene 5: price card ----------
const Price: React.FC = () => {
  const start = sceneFrom(5)
  const a = useSpring(CUTS[5] + 0.02) // "Semua laporan online" (just said)
  const inc = useSpring(CUTS[5] + 0.25, { damping: 10, stiffness: 210, mass: 0.55 })
  const n = useSpring(t0(54) - 0.05, { damping: 12, stiffness: 170, mass: 0.7 }) // "Seratus"
  const per = useSpring(t0(58), { damping: 10, stiffness: 220, mass: 0.5 }) // "sebulan"
  return (
    <Paper>
      <div
        style={{
          position: 'absolute',
          top: 340,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.ink,
          fontWeight: 800,
          fontSize: 108,
          letterSpacing: -3,
          lineHeight: 1.04,
          transform: `translateY(${lerp(a, 60, 0)}px)`,
          opacity: clamp01(a * 1.5),
        }}
      >
        Semua laporan
        <br />
        online
      </div>
      <div
        style={{
          position: 'absolute',
          top: 610,
          left: CX - 380,
          width: 760,
          whiteSpace: 'nowrap',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          transform: `rotate(-2deg) scale(${inc})`,
          background: C.amber,
          border: `6px solid ${C.ink}`,
          borderRadius: 999,
          padding: '22px 0',
          color: C.ink,
          fontSize: 72,
          fontWeight: 900,
          letterSpacing: -2,
          boxShadow: '0 20px 40px rgba(70,45,15,0.25)',
        }}
      >
        <span>✓</span>
        sudah termasuk.
      </div>
      <div
        style={{
          position: 'absolute',
          top: 820,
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
          at={t0(54)}
          to={120000}
          dur={1.1}
          start={start}
          fmt={(v) => (Math.round(v / 1000) * 1000).toLocaleString('id-ID')}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          top: 1030,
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
    </Paper>
  )
}

// ---------- scene 6: end card ----------
const Cta: React.FC = () => (
  <EndCard
    start={sceneFrom(6)}
    logoAt={CUTS[6] + 0.05}
    headlineAt={t0(62) - 0.05} // "lima kedai"
    buttonAt={t0(70) - 0.1} // "DM kami"
    pulseAt={t0(70)}
    headline={
      <>
        <div style={{ fontSize: 128, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>Gratis 3 bulan</div>
        <div style={{ fontSize: 56, fontWeight: 700, marginTop: 22 }}>untuk 5 kedai kopi pertama</div>
      </>
    }
  />
)

export const A3: React.FC = () => {
  useFonts()
  const scenes = [Hook, Home, Payments, Stock, Hours, Price, Cta]
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      {scenes.map((S, i) => (
        <Sequence key={i} from={sceneFrom(i)} durationInFrames={sceneLen(i)}>
          <SceneStart.Provider value={sceneFrom(i)}>
            <S />
            {i >= 1 && i <= 4 && <DemoNote />}
          </SceneStart.Provider>
        </Sequence>
      ))}
      <Audio src={staticFile('a3/voice.mp3')} />
    </AbsoluteFill>
  )
}

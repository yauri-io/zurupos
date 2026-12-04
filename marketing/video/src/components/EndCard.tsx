import React from 'react'
import { Img, staticFile } from 'remotion'
import { C, CX, clamp01, lerp } from './brand'
import { Paper, useGlobalSec, useSpring } from './motion'

// Amber end card: full logo, a headline block, and the "DM kami @zurupos" button.
// All times are global seconds; `start` is the scene's first frame.
export const EndCard: React.FC<{
  start: number
  logoAt: number
  headlineAt: number
  buttonAt: number
  pulseAt: number
  headline: React.ReactNode
  headlineTop?: number
  logoTop?: number
  buttonTop?: number
  children?: React.ReactNode
}> = ({
  start,
  logoAt,
  headlineAt,
  buttonAt,
  pulseAt,
  headline,
  headlineTop = 600,
  logoTop = 260,
  buttonTop = 1000,
  children,
}) => {
  const sec = useGlobalSec(start)
  const logo = useSpring(logoAt)
  const l1 = useSpring(headlineAt, { damping: 10, stiffness: 200, mass: 0.6 })
  const btn = useSpring(buttonAt, { damping: 9, stiffness: 200, mass: 0.6 })
  const pulse = sec > pulseAt ? 1 + 0.05 * Math.sin((sec - pulseAt) * 7) : 1
  return (
    <Paper bg={C.amber}>
      <div
        style={{
          position: 'absolute',
          top: logoTop,
          left: CX - 300,
          width: 600,
          transform: `scale(${lerp(logo, 0.6, 1)})`,
          opacity: clamp01(logo * 2),
        }}
      >
        <Img src={staticFile('logo.png')} style={{ width: 600 }} />
      </div>
      <div
        style={{
          position: 'absolute',
          top: headlineTop,
          left: CX - 450,
          width: 900,
          textAlign: 'center',
          color: C.ink,
          transform: `scale(${lerp(l1, 0.5, 1)})`,
          opacity: clamp01(l1 * 2),
        }}
      >
        {headline}
      </div>
      <div
        style={{
          position: 'absolute',
          top: buttonTop,
          left: CX - 380,
          width: 760,
          height: 150,
          borderRadius: 999,
          background: C.ink,
          color: C.paper,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          fontSize: 60,
          fontWeight: 800,
          letterSpacing: -1,
          transform: `scale(${btn * pulse})`,
          boxShadow: '0 20px 40px rgba(26,26,26,0.3)',
        }}
      >
        DM kami <span style={{ color: C.amber, fontWeight: 900 }}>@zurupos</span>
      </div>
      {children}
    </Paper>
  )
}

// Small "demo data" note (style guide §6), under the captions and above the bottom UI zone.
export const DemoNote: React.FC<{ top?: number }> = ({ top = 412 }) => (
  <div
    style={{
      position: 'absolute',
      top,
      left: CX - 450,
      width: 900,
      textAlign: 'center',
      fontFamily: 'Inter',
      fontWeight: 600,
      fontSize: 26,
      color: C.quiet,
    }}
  >
    Data contoh dari toko demo
  </div>
)

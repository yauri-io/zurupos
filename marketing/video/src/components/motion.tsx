import React from 'react'
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { C, FPS, H, W, lerp } from './brand'

// Frame where the current <Sequence> starts, so helpers can work in global seconds.
export const SceneStart = React.createContext(0)

// Spring that starts at a global time (seconds).
export const useSpring = (atSec: number, cfg = { damping: 14, stiffness: 160, mass: 0.7 }) => {
  const frame = useCurrentFrame() + React.useContext(SceneStart)
  const { fps } = useVideoConfig()
  return spring({ frame: frame - atSec * fps, fps, config: cfg })
}

// Global time inside a <Sequence>: pass the scene start.
export const useGlobalSec = (sceneStartFrame: number) => (useCurrentFrame() + sceneStartFrame) / FPS

// Scene entrance: a quick rise + scale, no fade from blank.
export const Enter: React.FC<{ children: React.ReactNode; from?: 'bottom' | 'right'; delay?: number }> = ({
  children,
  from = 'bottom',
  delay = 0,
}) => {
  const frame = useCurrentFrame()
  const p = spring({ frame: frame - delay, fps: FPS, config: { damping: 16, stiffness: 170, mass: 0.8 } })
  const tx = from === 'right' ? lerp(p, 700, 0) : 0
  const ty = from === 'bottom' ? lerp(p, 520, 0) : 0
  const rot = from === 'right' ? lerp(p, 8, 0) : lerp(p, 4, 0)
  return (
    <div style={{ transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg) scale(${lerp(p, 0.9, 1)})` }}>
      {children}
    </div>
  )
}

// Camera: zoom/pan a whole layer toward a point at given times.
export const Camera: React.FC<{
  children: React.ReactNode
  keys: { at: number; zoom: number; x: number; y: number }[]
  start: number
}> = ({ children, keys, start }) => {
  const frame = useCurrentFrame()
  let zoom = 1,
    x = W / 2,
    y = H / 2
  for (const k of keys) {
    const p = spring({
      frame: frame + start - k.at * FPS,
      fps: FPS,
      config: { damping: 18, stiffness: 120, mass: 0.9 },
    })
    zoom = lerp(p, zoom, k.zoom)
    x = lerp(p, x, k.x)
    y = lerp(p, y, k.y)
  }
  return (
    <AbsoluteFill
      style={{
        transform: `translate(${((W / 2 - x) * (zoom - 1)) / zoom}px, ${((H / 2 - y) * (zoom - 1)) / zoom}px) scale(${zoom})`,
        transformOrigin: `${x}px ${y}px`,
      }}
    >
      {children}
    </AbsoluteFill>
  )
}

export const Paper: React.FC<{ children: React.ReactNode; bg?: string }> = ({ children, bg = C.paper }) => (
  <AbsoluteFill style={{ background: bg, fontFamily: 'Inter' }}>
    {/* subtle receipt-paper texture: faint horizontal rules */}
    <AbsoluteFill
      style={{
        backgroundImage: 'repeating-linear-gradient(0deg, rgba(26,26,26,0.025) 0 2px, transparent 2px 46px)',
      }}
    />
    {children}
  </AbsoluteFill>
)

// Number that counts up from 0 with an ease-out.
export const CountUp: React.FC<{
  at: number
  to: number
  dur: number
  start: number
  fmt: (v: number) => string
}> = ({ at, to, dur, start, fmt }) => {
  const sec = useGlobalSec(start)
  const p = 1 - Math.pow(1 - Math.max(0, Math.min(1, (sec - at) / dur)), 3)
  return <>{fmt(to * p)}</>
}

import React from 'react'
import { C, clamp01, lerp } from './brand'
import { useGlobalSec } from './motion'

// A finger tap at (x, y): the dot presses in before `at`, then a ring ripples out.
export const Tap: React.FC<{ x: number; y: number; at: number; start: number }> = ({ x, y, at, start }) => {
  const sec = useGlobalSec(start)
  const t = sec - at
  if (t < -0.25 || t > 0.7) return null
  const pressIn = clamp01((t + 0.25) / 0.25)
  const ripple = clamp01(t / 0.5)
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: x - 70 * ripple,
          top: y - 70 * ripple,
          width: 140 * ripple,
          height: 140 * ripple,
          borderRadius: '50%',
          border: `5px solid ${C.amber}`,
          opacity: t > 0 ? 1 - ripple : 0,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: x - 34,
          top: y - 34,
          width: 68,
          height: 68,
          borderRadius: '50%',
          background: 'rgba(26,26,26,0.35)',
          border: '4px solid rgba(255,255,255,0.9)',
          transform: `scale(${t < 0 ? lerp(pressIn, 1.3, 1) : lerp(clamp01(t / 0.12), 0.82, 1)})`,
          opacity: t > 0.5 ? 1 - (t - 0.5) / 0.2 : pressIn,
        }}
      />
    </>
  )
}

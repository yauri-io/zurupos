import React from 'react'
import { C, clamp01, lerp } from './brand'
import { useGlobalSec, useSpring } from './motion'

// Highlight ring around a box given in source-image pixels, drawn on the phone screen.
// `scale` converts source pixels to screen pixels; `at`/`until` are global seconds.
export const Ring: React.FC<{
  box: [number, number, number, number]
  at: number
  until?: number
  start: number
  scale: number
}> = ({ box, at, until, start, scale }) => {
  const sec = useGlobalSec(start)
  const p = useSpring(at, { damping: 13, stiffness: 180, mass: 0.6 })
  const out = until ? clamp01((sec - until) / 0.2) : 0
  const [x0, y0, x1, y1] = box.map((v) => v * scale)
  const pad = lerp(p, 30, 8)
  return (
    <div
      style={{
        position: 'absolute',
        left: x0 - pad,
        top: y0 - pad,
        width: x1 - x0 + 2 * pad,
        height: y1 - y0 + 2 * pad,
        border: `7px solid ${C.amber}`,
        borderRadius: 22,
        opacity: clamp01(p) * (1 - out),
        background: 'rgba(200,135,58,0.10)',
        boxShadow: '0 0 0 6px rgba(246,240,228,0.5)',
      }}
    />
  )
}

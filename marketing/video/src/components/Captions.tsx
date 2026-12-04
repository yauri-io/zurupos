import React from 'react'
import { spring, useCurrentFrame } from 'remotion'
import { C, CX, FPS, Token, clamp01, lerp } from './brand'

// A caption page: words from..to (indexes into the tokens), optional display text per word
// (e.g. "kris" → "QRIS,"; '' hides a word, e.g. "delapan belas" → "18" + ''), and the key words
// shown in amber once said.
export type Page = { from: number; to: number; display?: Record<number, string>; key?: number[] }

// Word-by-word captions synced to the voice. `start` is the scene's first frame.
export const Captions: React.FC<{
  start: number
  tokens: Token[]
  pages: Page[]
  top?: number
  height?: number
  fontSize?: number
}> = ({ start, tokens, pages, top = 150, height = 270, fontSize = 84 }) => {
  const frame = useCurrentFrame()
  const sec = (frame + start) / FPS
  const t0 = (i: number) => tokens[i].startMs / 1000
  const idx = pages.findIndex(
    (p, i) => sec >= t0(p.from) - 0.05 && (i + 1 >= pages.length || sec < t0(pages[i + 1].from) - 0.05),
  )
  if (idx < 0) return null
  const page = pages[idx]
  const words = []
  for (let i = page.from; i <= page.to; i++) {
    const tk = tokens[i]
    if (page.display?.[i] === '') continue
    const p = spring({
      frame: frame + start - (tk.startMs / 1000) * FPS,
      fps: FPS,
      config: { damping: 11, mass: 0.55, stiffness: 190 },
    })
    const active = sec * 1000 >= tk.startMs - 30 && sec * 1000 < tk.endMs + 120
    const isKey = page.key?.includes(i)
    const said = sec * 1000 >= tk.startMs - 30
    words.push(
      <span
        key={i}
        style={{
          display: 'inline-block',
          margin: '0 12px',
          transform: `translateY(${lerp(p, 26, 0)}px) scale(${lerp(p, 0.7, 1)})`,
          opacity: clamp01(p * 1.4),
          color: isKey && said ? C.amberDark : C.ink,
          background: active ? 'rgba(200,135,58,0.22)' : 'transparent',
          borderRadius: 18,
          padding: '0 10px',
        }}
      >
        {page.display?.[i] ?? tk.text}
      </span>,
    )
  }
  return (
    <div
      style={{
        position: 'absolute',
        top,
        left: CX - 450,
        width: 900,
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        flexWrap: 'wrap',
        fontFamily: 'Inter',
        fontWeight: 800,
        fontSize,
        lineHeight: 1.12,
        letterSpacing: -1.5,
      }}
    >
      <div>{words}</div>
    </div>
  )
}

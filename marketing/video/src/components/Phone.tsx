import React from 'react'
import { Img, staticFile } from 'remotion'
import { C } from './brand'

// Phone frame around a dashboard capture. `imgH` and `srcW` are the visible screen height
// and the width of the source image in source pixels (1212 for the A1 captures,
// 860 for public/screens/dash-*). Without `src` the screen is empty and `children` fill it
// (A3 puts two crops of the low-stock email there).
export const Phone: React.FC<{
  src?: string
  width: number
  imgH: number
  srcW?: number
  children?: React.ReactNode
  // Screen colour behind the capture (or behind the children when there is no `src`).
  bg?: string
  // Optional: shift the image up by this many source pixels (scroll inside the screen).
  scrollY?: number
}> = ({ src, width, children, imgH, srcW = 1212, scrollY = 0, bg = C.screen }) => {
  const bez = 20
  const screenW = width - 2 * bez
  const h = (imgH * screenW) / srcW + 2 * bez
  return (
    <div
      style={{
        width,
        height: h,
        background: C.ink,
        borderRadius: 78,
        padding: bez,
        boxSizing: 'border-box',
        boxShadow: '0 40px 80px rgba(70,45,15,0.28), 0 8px 20px rgba(70,45,15,0.18)',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: screenW,
          height: h - 2 * bez,
          borderRadius: 60,
          overflow: 'hidden',
          background: bg,
        }}
      >
        {src && (
        <Img
          src={staticFile(src)}
          style={
            scrollY
              ? { width: screenW, display: 'block', marginTop: (-scrollY * screenW) / srcW }
              : { width: screenW, display: 'block' }
          }
        />
        )}
        {children}
      </div>
    </div>
  )
}

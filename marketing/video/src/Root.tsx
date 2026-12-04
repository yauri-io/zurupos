import React from 'react'
import { Composition } from 'remotion'
import { A1, A1_END } from './A1'
import { T1, T1_END } from './T1'
import { FPS, H, W, s2f } from './components/brand'

export const Root: React.FC = () => (
  <>
    <Composition id="A1" component={A1} durationInFrames={s2f(A1_END)} fps={FPS} width={W} height={H} />
    <Composition id="T1" component={T1} durationInFrames={s2f(T1_END)} fps={FPS} width={W} height={H} />
  </>
)

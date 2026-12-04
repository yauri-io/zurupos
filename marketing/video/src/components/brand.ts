// Brand colours, frame size and small maths helpers shared by every video.
export const C = {
  paper: '#F6F0E4',
  ink: '#1A1A1A',
  amber: '#C8873A',
  amberDark: '#8F5B1E',
  quiet: '#6E6458',
  screen: '#F5EFE3',
}
export const FPS = 30
export const W = 1080
export const H = 1920
// 9:16 safe area: keep clear top 120, bottom 320, right rail 120. Content centre x ≈ 510.
export const CX = 510
export const s2f = (s: number) => Math.round(s * FPS)

export const lerp = (p: number, a: number, b: number) => a + (b - a) * p
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

// One narration word with its timing in the processed voice file.
export type Token = { text: string; startMs: number; endMs: number }
// Start of word i in seconds.
export const wordStart = (tokens: Token[]) => (i: number) => tokens[i].startMs / 1000

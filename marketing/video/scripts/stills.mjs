// Render review stills of a composition: one PNG per time (seconds), bundled once.
// Usage: node scripts/stills.mjs A1 out/stills 2.5 7.9 ...   (BROWSER=/path/to/chrome optional)
import path from 'node:path'
import fs from 'node:fs'
import { bundle } from '@remotion/bundler'
import { renderStill, selectComposition } from '@remotion/renderer'

const [id, outDir, ...times] = process.argv.slice(2)
if (!id || !outDir || times.length === 0) {
  console.error('Usage: node scripts/stills.mjs <composition> <outDir> <sec> [sec...]')
  process.exit(1)
}
const browserExecutable = process.env.BROWSER || null
fs.mkdirSync(outDir, { recursive: true })
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') })
const composition = await selectComposition({ serveUrl, id, browserExecutable })
for (const t of times) {
  const frame = Math.min(Math.round(Number(t) * composition.fps), composition.durationInFrames - 1)
  const output = path.join(outDir, `${id}-${String(frame).padStart(4, '0')}.png`)
  await renderStill({ serveUrl, composition, frame, output, browserExecutable })
  console.log(output)
}

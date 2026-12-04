import React from 'react'
import { continueRender, delayRender, staticFile } from 'remotion'

// Load Inter from public/ before the first frame renders.
export const useFonts = () => {
  const [handle] = React.useState(() => delayRender('fonts'))
  React.useEffect(() => {
    const faces = [
      ['Inter', 'Inter-Medium.otf', '500'],
      ['Inter', 'Inter-SemiBold.otf', '600'],
      ['Inter', 'Inter-Bold.otf', '700'],
      ['Inter', 'Inter-ExtraBold.otf', '800'],
      ['Inter', 'Inter-Black.otf', '900'],
    ].map(([fam, file, weight]) => new FontFace(fam, `url(${staticFile(file)})`, { weight }))
    Promise.all(faces.map((f) => f.load())).then((loaded) => {
      loaded.forEach((f) => document.fonts.add(f))
      continueRender(handle)
    })
  }, [handle])
}

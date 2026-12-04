// Brand colours and type for HTML emails (docs/BRAND.md §5–6). Mostly paper and
// ink; amber is decoration and button fill only, amberDark is amber for text.
export const COLOR = {
  ink: '#1A1A1A',
  paper: '#F6F0E4',
  card: '#FFFFFF',
  tile: '#FBF8F2',
  line: '#EAE2D2',
  muted: '#6B6153',
  amber: '#C8873A',
  amberDark: '#8F5B1E',
  amberSoft: '#F7EBDA',
  track: '#F1EADD',
  upBg: '#E6F2EA',
  upText: '#1E6B43',
  downBg: '#FBE9E5',
  downText: '#A03A28',
} as const

// Plus Jakarta Sans where the reader has it, the system sans everywhere else.
export const FONT =
  "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

// The few XML helpers the .xlsx reader and writer need. Spreadsheet parts are
// machine-written and flat, so a full XML parser isn't needed: tags are matched
// with an optional namespace prefix, attributes with either quote style.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export const decodeXml = (text: string): string =>
  text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, ref: string) => {
    if (ref.startsWith('#x')) return codePoint(parseInt(ref.slice(2), 16), whole)
    if (ref.startsWith('#')) return codePoint(parseInt(ref.slice(1), 10), whole)
    return ENTITIES[ref] ?? whole
  })

const codePoint = (n: number, fallback: string) =>
  Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback

// Characters XML 1.0 can't carry are dropped rather than written.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g

export const encodeXml = (text: string): string =>
  text
    .replace(INVALID_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export const attributes = (raw: string): Map<string, string> => {
  const out = new Map<string, string>()
  for (const m of raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out.set(m[1] ?? '', decodeXml(m[2] ?? m[3] ?? ''))
  }
  return out
}

// <name ...>inner</name> or <name .../>, with an optional prefix (x:name).
export const elements = (xml: string, name: string): { attrs: string; inner: string }[] => {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${name}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${name}\\s*>)`,
    'g',
  )
  return [...xml.matchAll(re)].map((m) => ({ attrs: m[1] ?? '', inner: m[2] ?? '' }))
}

export const firstElement = (xml: string, name: string) => elements(xml, name)[0] ?? null

// The text of every <t> inside a run of rich text, phonetic hints left out.
export const textOf = (inner: string): string =>
  elements(inner.replace(/<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh\s*>/g, ''), 't')
    .map((t) => decodeXml(t.inner))
    .join('')

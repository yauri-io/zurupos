// Dates as the operator reads them. Billing dates are a shop's business dates
// (YYYY-MM-DD, no time zone); instants are shown in Asia/Jakarta.
const MONTHS = {
  id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

// "2026-12-10" → "10 Des 2026".
export const formatDay = (date: string | null, locale: string): string => {
  if (!date) return '–'
  const [y, m, d] = date.split('-').map(Number)
  const names = locale === 'en' ? MONTHS.en : MONTHS.id
  return `${d} ${names[(m ?? 1) - 1]} ${y}`
}

// An ISO instant → "10 Des 2026 14.05" in Jakarta time.
export const formatInstant = (iso: string | null, locale: string): string => {
  if (!iso) return '–'
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

// Whole days from `from` to `to` (both YYYY-MM-DD).
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const todayInJakarta = (now = new Date()): string =>
  new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)

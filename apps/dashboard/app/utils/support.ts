// Zuru support in the dashboard (SPEC §20.4). The tab that entered through a
// handoff remembers it, so when the session ends (turned off, expired, Keluar)
// it shows "session ended" instead of the owner's login form.
const KEY = 'zuru.support'

export const markSupportTab = () => {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    // Storage blocked: the tab falls back to the login page when the session ends.
  }
}

export const clearSupportTab = () => {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing stored.
  }
}

export const isSupportTab = (): boolean => {
  if (import.meta.server) return false
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

// The subscription as the dashboard shows it (SPEC §19.3, §19.7).
// Statuses come from the API's subscriptionState(); nothing is computed here.

// Pages an ended shop's owner may still open: pay, and take the menu down (D-103).
export const ENDED_OWNER_PATHS = ['/billing', '/online-menu']

export const endedOwnerMayOpen = (path: string): boolean =>
  ENDED_OWNER_PATHS.some((p) => path === p || path.startsWith(`${p}/`))

// The owner's WhatsApp to us, for a copy of the data or help with a payment
// (the same number as the landing page and the privacy page).
export const SUPPORT_WHATSAPP = '6281806907777'

export const supportLink = (text: string): string =>
  `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(text)}`

// A banner on every page for these (SPEC §19.3).
export const bannerStatuses = ['past_due', 'paused', 'ended'] as const

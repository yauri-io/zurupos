// Subscription statuses (SPEC §19.2) and how the console shows them.
export const STATUSES = ['trial', 'active', 'free', 'past_due', 'paused', 'ended'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_COLOR: Record<Status, 'info' | 'success' | 'primary' | 'warning' | 'error' | 'neutral'> =
  {
    trial: 'info',
    active: 'success',
    free: 'primary',
    past_due: 'warning',
    paused: 'error',
    ended: 'neutral',
  }

// Closing an item's bottom sheet with its slide-down (D-100). Browsers can't
// animate a popover out of the top layer everywhere (Safari and Firefox drop
// it at once), so the page marks the sheet `data-closing`, lets the CSS
// transitions run while it is still open, then hides it.

const isOpen = (sheet: HTMLElement): boolean => {
  try {
    return sheet.matches(':popover-open')
  } catch {
    return false
  }
}

const seconds = (list: string): number[] =>
  list
    .split(',')
    .map((v) => (v.trim().endsWith('ms') ? Number.parseFloat(v) / 1000 : Number.parseFloat(v) || 0))

// The longest transition (duration + delay, ms) on the sheet's parts. Timing
// the close by the CSS, not by the running animations, also works when the
// close interrupts the opening slide (which the browser reverses).
export const closingMs = (sheet: HTMLElement): number => {
  let longest = 0
  for (const el of sheet.querySelectorAll<HTMLElement>('.zm-sheet-panel, .zm-sheet-scrim')) {
    const css = getComputedStyle(el)
    const durations = seconds(css.transitionDuration)
    const delays = seconds(css.transitionDelay)
    durations.forEach((d, i) => {
      longest = Math.max(longest, (d + (delays[i % delays.length] ?? 0)) * 1000)
    })
  }
  return Math.min(longest, 1000)
}

export const closeSheet = async (sheet: HTMLElement): Promise<void> => {
  if (!isOpen(sheet) || sheet.hasAttribute('data-closing')) return
  sheet.setAttribute('data-closing', '')
  const ms = closingMs(sheet)
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
  // Hide first, so the panel doesn't slide back up for a frame.
  if (isOpen(sheet)) sheet.hidePopover()
  sheet.removeAttribute('data-closing')
}

// The open sheet inside `root`, if any.
export const openSheet = (root: ParentNode): HTMLElement | null => {
  try {
    return root.querySelector<HTMLElement>('.zm-sheet:popover-open')
  } catch {
    return null
  }
}

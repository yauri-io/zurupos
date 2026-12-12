// Public download of the release cashier APK (D-055); same link as the landing page footer.
export const CASHIER_APK_URL = 'https://dl.zurupos.com/cashier/zurupos-cashier.apk'

// ZuruPOS support on WhatsApp (D-108); same number as the landing page (0818-0690-7777).
export const SUPPORT_WHATSAPP = '6281806907777'

// A click-to-chat link with the message prefilled; the user still presses send.
export function whatsappHelpUrl(message: string): string {
  return `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(message)}`
}

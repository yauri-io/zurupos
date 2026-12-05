// Head data for a published menu (SPEC §12.7, D-097): title, description, link
// preview image with its size and alt text, and JSON-LD FoodEstablishment with
// hours, contact, price range and the menu (sections and items with offers).
import { formatIdr } from './format'
import { translate, type Locale } from './i18n'
import { instagramLink } from './links'
import type { PublicImg, PublicMenu } from './types'

const SCHEMA_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export type MenuSeo = {
  title: string
  description: string
  // Cover 1600, else logo 512, else none.
  image: string | null
  imageWidth: number | null
  imageHeight: number | null
  imageAlt: string | null
  twitterCard: 'summary_large_image' | 'summary'
  jsonLd: Record<string, unknown>
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`

export const menuSeo = (menu: PublicMenu, canonicalUrl: string, locale: Locale): MenuSeo => {
  const { shop } = menu
  const description = clip(
    shop.description ??
      translate(locale, 'description', {
        name: shop.name,
        categories: menu.categories.map((c) => c.name).join(', '),
      }),
    200,
  )
  const picture: PublicImg | null = shop.cover ?? shop.logo ?? null
  const image = picture?.url_large ?? null
  const prices = menu.categories.flatMap((c) => c.items.map((i) => i.price))
  const low = prices.length ? Math.min(...prices) : null
  const high = prices.length ? Math.max(...prices) : null
  const priceRange =
    low === null || high === null
      ? null
      : low === high
        ? formatIdr(low)
        : `${formatIdr(low)}–${formatIdr(high)}`
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'FoodEstablishment',
    '@id': `${canonicalUrl}#shop`,
    name: shop.name,
    url: canonicalUrl,
    ...(shop.description ? { description: shop.description } : {}),
    ...(image ? { image } : {}),
    ...(shop.logo ? { logo: shop.logo.url_large } : {}),
    ...(shop.whatsapp ? { telephone: `+${shop.whatsapp}` } : {}),
    ...(priceRange ? { priceRange } : {}),
    ...(shop.address
      ? { address: { '@type': 'PostalAddress', streetAddress: shop.address, addressCountry: 'ID' } }
      : {}),
    ...(shop.instagram ? { sameAs: [instagramLink(shop.instagram)] } : {}),
    ...(shop.maps_url ? { hasMap: shop.maps_url } : {}),
    currenciesAccepted: 'IDR',
    openingHoursSpecification: shop.hours.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${SCHEMA_DAYS[h.weekday - 1] ?? 'Monday'}`,
      opens: h.opens,
      closes: h.closes,
    })),
    hasMenu: {
      '@type': 'Menu',
      '@id': `${canonicalUrl}#menu`,
      name: translate(locale, 'title', { name: shop.name }),
      url: canonicalUrl,
      inLanguage: locale,
      hasMenuSection: menu.categories.map((c) => ({
        '@type': 'MenuSection',
        name: c.name,
        url: `${canonicalUrl}#zm-c-${c.id}`,
        hasMenuItem: c.items.map((i) => ({
          '@type': 'MenuItem',
          name: i.name,
          ...(i.photo ? { image: i.photo.url_large } : {}),
          // Modifiers as add-on sections with their extra price (D-098).
          ...(i.modifiers.length
            ? {
                menuAddOn: i.modifiers.map((g) => ({
                  '@type': 'MenuSection',
                  name: g.name,
                  hasMenuItem: g.options.map((o) => ({
                    '@type': 'MenuItem',
                    name: o.name,
                    offers: { '@type': 'Offer', price: String(o.price_delta), priceCurrency: 'IDR' },
                  })),
                })),
              }
            : {}),
          offers: {
            '@type': 'Offer',
            price: String(i.price),
            priceCurrency: 'IDR',
            availability: i.sold_out ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
          },
        })),
      })),
    },
  }
  return {
    title: translate(locale, 'title', { name: shop.name }),
    description,
    image,
    imageWidth: picture?.width ?? null,
    imageHeight: picture?.height ?? null,
    imageAlt: picture ? shop.name : null,
    twitterCard: shop.cover ? 'summary_large_image' : 'summary',
    jsonLd,
  }
}

// Safe inside <script type="application/ld+json">: no "</script>" can close it.
export const jsonLdString = (data: Record<string, unknown>): string =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')

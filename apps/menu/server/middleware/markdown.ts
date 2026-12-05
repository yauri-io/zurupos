// /<slug>.md: the menu as Markdown for AI agents and other tools (D-097). Same
// data and 15 s cache as the page; an old slug redirects like the page does.
// Not indexed (the page is the canonical address, sent as a Link header).
import { pickLocale } from '@zurupos/menu-ui/i18n'
import { menuMarkdown } from '@zurupos/menu-ui/markdown'

const MD_PATH = /^\/([a-z0-9-]{1,64})\.md$/i

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const match = MD_PATH.exec(event.path.split('?')[0] ?? '')
  const slug = match?.[1]
  if (!slug) return
  setResponseHeaders(event, {
    'cache-control': 'no-cache',
    vary: 'Accept-Language',
    'x-robots-tag': 'noindex',
    'x-content-type-options': 'nosniff',
  })
  const data = await fetchMenuData(event, slug, clientIpOf(event))
  if (data.kind === 'moved') return sendRedirect(event, `/${data.slug}.md`, 308)
  if (data.kind === 'not_found') {
    setResponseStatus(event, 404)
    setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
    return 'Not found\n'
  }
  const canonical = `${useRuntimeConfig(event).public.siteUrl}/${slug}`
  const locale = pickLocale(getRequestHeader(event, 'accept-language'))
  setResponseHeaders(event, {
    'content-type': 'text/markdown; charset=utf-8',
    'content-language': locale,
    link: `<${canonical}>; rel="canonical"`,
  })
  return menuMarkdown(data.menu, canonical, locale)
})

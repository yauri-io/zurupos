// Pages are private unless they declare `meta.public`. A page may also require
// a permission (`meta.permission`); the API enforces the same rules regardless.
declare module '#app' {
  interface PageMeta {
    public?: boolean
    permission?: string
  }
}

export default defineNuxtRouteMiddleware(async (to) => {
  const { load, can } = useAuth()
  const me = await load()
  if (to.meta.public) return me && to.path === '/login' ? navigateTo('/') : undefined
  if (!me) {
    // A support tab whose session ended (SPEC §20.4): no login form for it.
    if (isSupportTab()) return navigateTo('/support/selesai')
    return navigateTo({ path: '/login', query: { next: to.fullPath } })
  }
  if (!can('dashboard.access')) return navigateTo('/login')
  // SPEC §19.3, D-103: once ended, the owner keeps Langganan and Menu online only;
  // a manager (whose session predates the end) sees why and can sign out.
  const ended = me.subscription.status === 'ended'
  if (ended && !can('billing.view')) return to.path === '/ended' ? undefined : navigateTo('/ended')
  if (to.path === '/ended') return navigateTo('/')
  if (ended && !endedOwnerMayOpen(to.path)) return navigateTo('/billing')
  if (to.meta.permission && !can(to.meta.permission)) return navigateTo('/menu')
})

// Every page needs a signed-in operator except those with `meta.public`.
// The operator API enforces the same regardless.
declare module '#app' {
  interface PageMeta {
    public?: boolean
  }
}

export default defineNuxtRouteMiddleware(async (to) => {
  const me = await useSession().load()
  if (to.meta.public) return me && to.path === '/login' ? navigateTo('/') : undefined
  if (!me) return navigateTo({ path: '/login', query: { next: to.fullPath } })
})

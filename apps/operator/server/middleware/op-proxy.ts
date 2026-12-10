// Local only: passes /op/* to the operator API, so the console and its API
// share an origin as they do in production, where Caddy routes /op/* to the
// operator service before a request ever reaches this server.
// NUXT_OPERATOR_API_INTERNAL is unset in production.
export default defineEventHandler(async (event) => {
  const target = useRuntimeConfig(event).operatorApiInternal
  if (!target || !event.path.startsWith('/op/')) return
  return proxyRequest(event, `${target}${event.path}`)
})

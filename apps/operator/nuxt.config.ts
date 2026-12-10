// The operator console (SPEC §19.8): a single-page app on ops.zurupos.com. The
// operator API is served from the same origin under /op (Caddy in production,
// server/middleware/op-proxy.ts locally), so the session cookie is first-party
// and SameSite=Strict.
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  modules: ['@nuxt/ui', '@nuxtjs/i18n', '@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },
  ssr: false,
  app: {
    head: {
      link: [{ rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' }],
      meta: [
        { name: 'robots', content: 'noindex, nofollow' },
        { name: 'theme-color', content: '#C8873A' },
      ],
    },
  },
  runtimeConfig: {
    // Local only (NUXT_OPERATOR_API_INTERNAL): where /op/* is proxied to.
    operatorApiInternal: '',
    public: {
      // Build version (D-057), set by NUXT_PUBLIC_APP_VERSION in the image.
      appVersion: 'dev',
    },
  },
  nitro: {
    routeRules: { '/**': { headers: { 'x-robots-tag': 'noindex, nofollow' } } },
  },
  icon: {
    clientBundle: { scan: { globInclude: ['app/**/*.{vue,ts}'] } },
    fallbackToApi: false,
  },
  i18n: {
    defaultLocale: 'id',
    strategy: 'no_prefix',
    locales: [
      { code: 'id', language: 'id-ID', name: 'Bahasa Indonesia', file: 'id.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
    ],
  },
  typescript: { strict: true, typeCheck: false },
})

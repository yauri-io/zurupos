<script setup lang="ts">
// Zuru support entering a shop (SPEC §20.4): the console opens this page with a
// 60-second, single-use token in the fragment (never sent to a server log or
// Referer). It is posted once, then removed from the address bar.
import { ApiFailure } from '~/composables/useApi'

definePageMeta({ layout: 'auth', public: true })
const { t } = useI18n()
const api = useApi()
const { load } = useAuth()
useHead({ title: () => t('support.enter.title'), meta: [{ name: 'referrer', content: 'no-referrer' }] })

const failed = ref(false)

onMounted(async () => {
  const token = window.location.hash.slice(1)
  history.replaceState(null, '', window.location.pathname)
  if (!token) {
    failed.value = true
    return
  }
  try {
    await unwrap(api.POST('/v1/auth/support', { body: { token } }))
    markSupportTab()
    await load(true)
    await navigateTo('/menu', { replace: true })
  } catch (err) {
    if (!(err instanceof ApiFailure)) throw err
    failed.value = true
  }
})
</script>

<template>
  <div class="flex flex-col gap-4 text-center" data-testid="support-enter">
    <template v-if="failed">
      <UIcon name="i-lucide-link-2-off" class="size-10 mx-auto text-error" />
      <h1 class="text-lg font-semibold">{{ t('support.enter.failed_title') }}</h1>
      <p class="text-sm text-muted">{{ t('support.enter.failed_body') }}</p>
    </template>
    <template v-else>
      <UIcon name="i-lucide-loader-circle" class="size-10 mx-auto animate-spin text-muted" />
      <p class="text-sm text-muted">{{ t('support.enter.opening') }}</p>
    </template>
  </div>
</template>

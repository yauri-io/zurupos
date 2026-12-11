<script setup lang="ts">
// A support session is over (SPEC §20.4): turned off by the owner, expired, or
// Keluar. Not the login form: the operator opens a shop again from the console.
definePageMeta({ layout: 'auth', public: true })
const { t } = useI18n()
const { me } = useAuth()
useHead({ title: () => t('support.ended.title') })
onMounted(() => {
  clearSupportTab()
  me.value = null
})
</script>

<template>
  <div class="flex flex-col gap-4 text-center" data-testid="support-ended">
    <UIcon name="i-lucide-door-closed" class="size-10 mx-auto text-muted" />
    <h1 class="text-lg font-semibold">{{ t('support.ended.title') }}</h1>
    <p class="text-sm text-muted">{{ t('support.ended.body') }}</p>
  </div>
</template>

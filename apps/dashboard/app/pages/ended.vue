<script setup lang="ts">
// A manager whose dashboard session predates the shop's end (SPEC §19.3): the
// dashboard is closed to them; only the owner can pay.
definePageMeta({ layout: 'auth' })
const { t } = useI18n()
const { logout } = useAuth()
useHead({ title: () => t('ended.title') })
</script>

<template>
  <div class="flex flex-col gap-4 text-center" data-testid="ended">
    <UIcon name="i-lucide-circle-off" class="size-10 mx-auto text-error" />
    <h1 class="text-lg font-semibold">{{ t('ended.title') }}</h1>
    <p class="text-sm text-muted">{{ t('ended.body') }}</p>
    <UButton block color="neutral" variant="outline" :label="t('auth.logout')" @click="logout" />
  </div>
</template>

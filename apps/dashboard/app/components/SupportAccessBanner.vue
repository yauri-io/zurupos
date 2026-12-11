<script setup lang="ts">
// SPEC §20.5: owner and managers see when Zuru support has access, until when.
// The owner gets a link to the card where it is turned off.
const { t, locale } = useI18n()
const { me, can } = useAuth()
const route = useRoute()
const until = computed(() => me.value?.support_access?.expires_at ?? null)
const show = computed(() => until.value !== null && me.value?.session.kind !== 'support')
const text = computed(() =>
  until.value
    ? t('support.banner', {
        until: formatDateTime(until.value, me.value?.tenant.timezone ?? 'Asia/Jakarta', locale.value),
      })
    : '',
)
</script>

<template>
  <UAlert
    v-if="show"
    data-testid="support-banner"
    color="info"
    variant="subtle"
    icon="i-lucide-life-buoy"
    :description="text"
    :actions="
      can('support.manage') && route.path !== '/settings'
        ? [{ label: t('support.manage'), to: '/settings#bantuan', color: 'neutral' }]
        : []
    "
    :ui="{ description: 'text-default' }"
    class="rounded-none border-x-0 border-t-0"
  />
</template>

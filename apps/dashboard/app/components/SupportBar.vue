<script setup lang="ts">
// SPEC §20.4: a fixed bar while Zuru support works in the shop, with Keluar.
const { t, locale } = useI18n()
const { me, logout } = useAuth()
const support = computed(() => (me.value?.session.kind === 'support' ? me.value.session.support : null))
const until = computed(() =>
  support.value
    ? formatDateTime(support.value.expires_at, me.value?.tenant.timezone ?? 'Asia/Jakarta', locale.value)
    : '',
)
</script>

<template>
  <div
    v-if="support"
    data-testid="support-bar"
    class="flex items-center gap-3 px-4 py-2 bg-inverted text-inverted text-sm"
  >
    <UIcon name="i-lucide-life-buoy" class="size-4 shrink-0" />
    <p class="flex-1 min-w-0 break-words">
      {{ t('support.bar', { shop: me?.tenant.name ?? '', until, name: support.operator_name }) }}
    </p>
    <UButton size="xs" color="neutral" variant="solid" :label="t('support.leave')" @click="logout" />
  </div>
</template>

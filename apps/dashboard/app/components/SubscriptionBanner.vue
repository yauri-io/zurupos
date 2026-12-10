<script setup lang="ts">
// SPEC §19.3: past due, paused or ended, on every page. The owner gets the days
// and a link to pay; a manager gets the same news without the page or amounts.
const { t, locale } = useI18n()
const { me, can } = useAuth()

const sub = computed(() => me.value?.subscription)
const owner = computed(() => can('billing.view'))
const show = computed(() => {
  const s = sub.value?.status
  return s === 'past_due' || s === 'paused' || s === 'ended'
})
const day = (d: string | null | undefined) => (d ? formatDay(d, locale.value) : '')
const text = computed(() => {
  const s = sub.value
  if (!s) return ''
  const who = owner.value ? 'owner' : 'manager'
  if (s.status === 'past_due') {
    return t(`banner.past_due_${who}`, { days: s.days_until_pause ?? 0, date: day(s.pause_from) })
  }
  if (s.status === 'paused') return t(`banner.paused_${who}`, { date: day(s.ends_from) })
  return t(`banner.ended_${who}`, { date: day(s.delete_after) })
})
const route = useRoute()
</script>

<template>
  <UAlert
    v-if="show"
    data-testid="subscription-banner"
    :color="sub?.status === 'past_due' ? 'warning' : 'error'"
    variant="subtle"
    icon="i-lucide-circle-alert"
    :title="t(`banner.title_${sub?.status}`)"
    :description="text"
    :actions="
      owner && route.path !== '/billing' ? [{ label: t('banner.pay'), to: '/billing', color: 'neutral' }] : []
    "
    :ui="{ description: 'text-default' }"
    class="rounded-none border-x-0 border-t-0"
  />
</template>

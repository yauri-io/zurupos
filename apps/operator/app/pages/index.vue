<script setup lang="ts">
const { t, locale } = useI18n()
useHead({ title: () => t('summary.title') })
const { data, error, refresh } = await useAsyncData('summary', () => ops<Summary>('/summary'))
const notify = useNotify()
watch(error, (e) => e && notify.failed(e))

const lists = computed(() => {
  const s = data.value
  if (!s) return []
  const day = (d: string | null) => formatDay(d, locale.value)
  return [
    {
      key: 'pausing_tomorrow',
      items: s.pausing_tomorrow.map((x) => ({
        ...x,
        note: t('summary.pauses', { date: day(x.coverage_end) }),
      })),
    },
    {
      key: 'past_due',
      items: s.past_due.map((x) => ({ ...x, note: t('summary.pauses', { date: day(x.pause_from) }) })),
    },
    {
      key: 'trials_ending',
      items: s.trials_ending.map((x) => ({ ...x, note: t('summary.ends', { date: day(x.coverage_end) }) })),
    },
    {
      key: 'due_for_deletion',
      items: s.due_for_deletion.map((x) => ({
        ...x,
        note: t('summary.delete_after', { date: day(x.delete_after) }),
      })),
    },
    {
      key: 'gone_quiet',
      items: s.gone_quiet.map((x) => ({
        ...x,
        note: t('summary.last_order', { when: formatInstant(x.last_order_at, locale.value) }),
      })),
    },
  ]
})
</script>

<template>
  <PagePanel :title="t('summary.title')">
    <template #right>
      <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" @click="refresh()" />
    </template>
    <div v-if="data" class="flex flex-col gap-6">
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <NuxtLink v-for="s in STATUSES" :key="s" :to="{ path: '/shops', query: { status: s } }">
          <UCard :ui="{ body: 'p-3 sm:p-3' }">
            <p class="text-sm text-muted">{{ t(`status.${s}`) }}</p>
            <p class="text-2xl font-semibold" :data-testid="`count-${s}`">{{ data.counts[s] }}</p>
          </UCard>
        </NuxtLink>
      </div>
      <div class="grid sm:grid-cols-2 gap-3">
        <UCard :ui="{ body: 'p-3 sm:p-3' }">
          <p class="text-sm text-muted">{{ t('summary.paid_this_month') }}</p>
          <p class="text-2xl font-semibold">{{ formatIdr(data.paid_this_month.rupiah) }}</p>
          <p class="text-sm text-muted">{{ t('summary.paid_shops', { n: data.paid_this_month.shops }) }}</p>
        </UCard>
        <NuxtLink to="/claims">
          <UCard :ui="{ body: 'p-3 sm:p-3' }">
            <p class="text-sm text-muted">{{ t('summary.claims_waiting') }}</p>
            <p class="text-2xl font-semibold" data-testid="claims-waiting">{{ data.claims_waiting }}</p>
          </UCard>
        </NuxtLink>
      </div>
      <section v-for="list in lists" :key="list.key">
        <h2 class="font-semibold mb-2">{{ t(`summary.${list.key}`) }}</h2>
        <p v-if="list.items.length === 0" class="text-sm text-muted">{{ t('common.none') }}</p>
        <ul v-else class="divide-y divide-default border border-default rounded-md">
          <li v-for="item in list.items" :key="item.id" class="flex items-center gap-3 px-3 py-2">
            <NuxtLink :to="`/shops/${item.id}`" class="font-medium hover:underline truncate">{{
              item.name
            }}</NuxtLink>
            <StatusBadge :status="item.status" />
            <span class="ml-auto text-sm text-muted">{{ item.note }}</span>
          </li>
        </ul>
      </section>
    </div>
  </PagePanel>
</template>

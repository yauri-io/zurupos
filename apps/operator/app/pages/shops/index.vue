<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

const { t, locale } = useI18n()
useHead({ title: () => t('shops.title') })
const route = useRoute()
const router = useRouter()

const status = computed({
  get: () =>
    (STATUSES as readonly string[]).includes(String(route.query.status)) ? String(route.query.status) : 'all',
  set: (v: string) => router.replace({ query: { ...route.query, status: v === 'all' ? undefined : v } }),
})
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const q = ref(search.value)
let timer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => (q.value = v), 300)
})

const { data, error } = await useAsyncData(
  'shops',
  () =>
    ops<{ shops: Shop[] }>('/shops', {
      query: { status: status.value === 'all' ? undefined : status.value, q: q.value.trim() || undefined },
    }),
  { watch: [status, q] },
)
const notify = useNotify()
watch(error, (e) => e && notify.failed(e))

const statusItems = computed(() => [
  { label: t('common.all'), value: 'all' },
  ...STATUSES.map((s) => ({ label: t(`status.${s}`), value: s })),
])

const columns = computed<TableColumn<Shop>[]>(() => [
  { accessorKey: 'name', header: t('shops.name') },
  { accessorKey: 'owner_name', header: t('shops.owner') },
  { accessorKey: 'status', header: t('shops.status') },
  { accessorKey: 'coverage_end', header: t('shops.coverage_end') },
  { accessorKey: 'last_order_at', header: t('shops.last_order') },
  { accessorKey: 'orders_7d', header: t('shops.orders_7d') },
  { accessorKey: 'last_device_seen_at', header: t('shops.last_device') },
  { accessorKey: 'support_until', header: t('shops.support') },
  { accessorKey: 'promoter_name', header: t('shops.promoter') },
])
</script>

<template>
  <PagePanel :title="t('shops.title')">
    <div class="flex flex-wrap gap-2 mb-4">
      <UInput
        v-model="search"
        icon="i-lucide-search"
        :placeholder="t('shops.search_placeholder')"
        class="w-full sm:w-80"
      />
      <USelect v-model="status" :items="statusItems" class="w-44" />
    </div>
    <UTable :data="data?.shops ?? []" :columns="columns" :empty="t('shops.empty')">
      <template #name-cell="{ row }">
        <NuxtLink :to="`/shops/${row.original.id}`" class="font-medium hover:underline">
          {{ row.original.name }}
        </NuxtLink>
        <UBadge
          v-if="row.original.gone_quiet"
          class="ml-2"
          color="warning"
          variant="outline"
          :label="t('shops.quiet')"
        />
      </template>
      <template #owner_name-cell="{ row }">
        <div class="text-sm">{{ row.original.owner_name ?? '–' }}</div>
        <div class="text-xs text-muted">{{ row.original.owner_email }}</div>
      </template>
      <template #status-cell="{ row }">
        <StatusBadge :status="row.original.status" />
      </template>
      <template #coverage_end-cell="{ row }">
        {{
          row.original.coverage_end === null && row.original.status === 'free'
            ? t('shops.open_ended')
            : formatDay(row.original.coverage_end, locale)
        }}
      </template>
      <template #last_order_at-cell="{ row }">{{
        formatInstant(row.original.last_order_at, locale)
      }}</template>
      <template #last_device_seen_at-cell="{ row }">
        {{ formatInstant(row.original.last_device_seen_at, locale) }}
      </template>
      <template #support_until-cell="{ row }">
        <span :data-testid="`support-${row.original.id}`">{{
          row.original.support_until
            ? t('shops.support_until', { when: formatInstant(row.original.support_until, locale) })
            : '–'
        }}</span>
      </template>
      <template #promoter_name-cell="{ row }">
        <span :data-testid="`promoter-${row.original.id}`">{{ row.original.promoter_name ?? '–' }}</span>
      </template>
    </UTable>
  </PagePanel>
</template>

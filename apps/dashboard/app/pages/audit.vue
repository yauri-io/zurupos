<script setup lang="ts">
// Riwayat perubahan: the shop's audit log (SPEC §4.1), newest first. Changes
// Zuru support made show as *Zuru Support (operator)* (SPEC §20.3). Owner only.
import type { AuditEntry } from '~/utils/api-types'

definePageMeta({ permission: 'audit.view' })
const { t, te, locale } = useI18n()
const api = useApi()
const { me } = useAuth()
useHead({ title: () => t('nav.audit') })

const first = await unwrap(api.GET('/v1/audit'))
const entries = ref<AuditEntry[]>(first.entries)
const cursor = ref(first.next_cursor)
const loading = ref(false)

const more = async () => {
  if (!cursor.value) return
  loading.value = true
  try {
    const page = await unwrap(api.GET('/v1/audit', { params: { query: { cursor: cursor.value } } }))
    entries.value.push(...page.entries)
    cursor.value = page.next_cursor
  } finally {
    loading.value = false
  }
}

const tz = computed(() => me.value?.tenant.timezone ?? 'Asia/Jakarta')
const who = (e: AuditEntry) =>
  e.support_operator !== null
    ? t('support.who', { name: e.support_operator })
    : `${e.actor.name} · ${t(`roles.${e.actor.role}`)}`
// vue-i18n reads dots as nesting, so `recipe.change` is stored as `recipe_change`.
const what = (e: AuditEntry) => {
  const key = `audit.actions.${e.action.replaceAll('.', '_')}`
  return te(key) ? t(key) : e.action
}
// A short, readable line of what changed: the entry's own scalar values.
const detail = (e: AuditEntry) =>
  Object.entries(e.data)
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ')
</script>

<template>
  <PagePanel :title="t('nav.audit')">
    <p class="text-sm text-muted mb-4 max-w-2xl">{{ t('audit.intro') }}</p>
    <EmptyState v-if="entries.length === 0" icon="i-lucide-history" :title="t('audit.empty')" />
    <ul v-else class="divide-y divide-default max-w-3xl" data-testid="audit-list">
      <li v-for="e in entries" :key="e.id" class="py-3 flex flex-col gap-0.5" data-testid="audit-entry">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4">
          <span class="font-medium">{{ what(e) }}</span>
          <span class="text-xs text-muted tabular-nums">{{ formatDateTime(e.created_at, tz, locale) }}</span>
        </div>
        <span class="text-sm" :class="e.support_operator !== null ? 'text-info' : 'text-muted'">
          <UIcon v-if="e.support_operator !== null" name="i-lucide-life-buoy" class="size-3.5 align-[-2px]" />
          {{ who(e) }}
        </span>
        <span v-if="detail(e)" class="text-xs text-muted break-all">{{ detail(e) }}</span>
      </li>
    </ul>
    <UButton
      v-if="cursor"
      class="mt-4"
      color="neutral"
      variant="outline"
      :loading="loading"
      :label="t('audit.more')"
      @click="more"
    />
  </PagePanel>
</template>

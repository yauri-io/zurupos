<script setup lang="ts">
// Pengaturan → Akses bantuan Zuru (SPEC §20.2, §20.5): only the owner opens the
// door, for a time they choose; extend, or turn off at any moment. What Zuru
// support can and can't do is listed next to the buttons, in plain words.
import type { SupportAccess } from '~/utils/api-types'

const { t, locale } = useI18n()
const api = useApi()
const run = useAction()
const { me, load } = useAuth()

const access = ref<SupportAccess>(await unwrap(api.GET('/v1/support-access')))
const tz = computed(() => me.value?.tenant.timezone ?? 'Asia/Jakarta')
const at = (iso: string) => formatDateTime(iso, tz.value, locale.value)
const confirmOff = ref(false)

const apply = async (fn: () => Promise<SupportAccess>, success: string) => {
  const ok = await run(
    async () => {
      access.value = await fn()
    },
    { success },
  )
  // The banner reads /auth/me.
  if (ok) await load(true)
}
const grant = (days: number) =>
  apply(
    () => unwrap(api.POST('/v1/support-access/grant', { body: { days: days as 1 | 3 | 7 | 14 | 30 } })),
    t('support.card.granted'),
  )
const extend = (days: number) =>
  apply(
    () => unwrap(api.POST('/v1/support-access/extend', { body: { days: days as 3 | 7 | 14 | 30 } })),
    t('support.card.extended'),
  )
const turnOff = async () => {
  confirmOff.value = false
  await apply(() => unwrap(api.POST('/v1/support-access/revoke')), t('support.card.turned_off'))
}
const daysLabel = (n: number) => t('support.card.days', { n }, n)
</script>

<template>
  <UCard id="bantuan" data-testid="support-card">
    <template #header>
      <h2 class="font-semibold">{{ t('support.card.title') }}</h2>
      <p class="text-sm text-muted mt-1">{{ t('support.card.intro') }}</p>
    </template>
    <div class="flex flex-col gap-5">
      <div v-if="access.grant" class="flex flex-col gap-3">
        <UBadge color="success" variant="subtle" class="self-start" data-testid="support-status">
          {{ t('support.card.on_until', { until: at(access.grant.expires_at) }) }}
        </UBadge>
        <p class="text-sm text-muted">
          {{
            t('support.card.granted_by', { name: access.grant.granted_by, at: at(access.grant.starts_at) })
          }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm">{{ t('support.card.extend') }}</span>
          <UButton
            v-for="d in access.extend_days"
            :key="d"
            size="sm"
            color="neutral"
            variant="outline"
            :label="`+${daysLabel(d)}`"
            :data-testid="`support-extend-${d}`"
            @click="extend(d)"
          />
        </div>
        <p class="text-xs text-muted">{{ t('support.card.cap') }}</p>
        <UButton
          color="error"
          variant="soft"
          class="self-start"
          icon="i-lucide-power"
          :label="t('support.card.turn_off')"
          data-testid="support-turn-off"
          @click="confirmOff = true"
        />
      </div>
      <div v-else class="flex flex-col gap-3">
        <UBadge color="neutral" variant="subtle" class="self-start" data-testid="support-status">
          {{ t('support.card.off') }}
        </UBadge>
        <template v-if="access.can_grant">
          <span class="text-sm">{{ t('support.card.grant_for') }}</span>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="d in access.grant_days"
              :key="d"
              size="sm"
              :label="daysLabel(d)"
              :data-testid="`support-grant-${d}`"
              @click="grant(d)"
            />
          </div>
        </template>
        <p v-else class="text-sm text-muted">{{ t('support.card.ended') }}</p>
      </div>

      <div class="grid sm:grid-cols-2 gap-4 text-sm">
        <div>
          <p class="font-medium mb-1">{{ t('support.card.can_title') }}</p>
          <ul class="list-disc ps-5 text-muted space-y-0.5">
            <li v-for="k in ['menu', 'modifiers', 'recipes', 'stock', 'online']" :key="k">
              {{ t(`support.card.can.${k}`) }}
            </li>
          </ul>
        </div>
        <div>
          <p class="font-medium mb-1">{{ t('support.card.cannot_title') }}</p>
          <ul class="list-disc ps-5 text-muted space-y-0.5">
            <li v-for="k in ['orders', 'sales', 'staff', 'settings', 'billing']" :key="k">
              {{ t(`support.card.cannot.${k}`) }}
            </li>
          </ul>
        </div>
      </div>
      <p class="text-xs text-muted">{{ t('support.card.audit_note') }}</p>

      <div v-if="access.sessions.length > 0">
        <p class="font-medium text-sm mb-2">{{ t('support.card.sessions') }}</p>
        <ul class="text-sm divide-y divide-default" data-testid="support-sessions">
          <li v-for="s in access.sessions" :key="s.id" class="py-1.5 flex flex-wrap justify-between gap-x-4">
            <span>{{ t('support.who', { name: s.operator_name }) }}</span>
            <span class="text-muted tabular-nums">{{ at(s.started_at) }} – {{ at(s.ended_at) }}</span>
          </li>
        </ul>
      </div>
    </div>

    <UModal v-model:open="confirmOff" :title="t('support.card.turn_off_title')">
      <template #body>
        <p class="text-sm">{{ t('support.card.turn_off_body') }}</p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOff = false" />
          <UButton
            color="error"
            :label="t('support.card.turn_off')"
            data-testid="support-turn-off-confirm"
            @click="turnOff"
          />
        </div>
      </template>
    </UModal>
  </UCard>
</template>

<script setup lang="ts">
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const id = computed(() => String(route.params.id))
const notify = useNotify()
const act = useAction()

const { data, error } = await useAsyncData(`shop-${id.value}`, () => ops<ShopDetail>(`/shops/${id.value}`))
watch(error, (e) => e && notify.failed(e))
useHead({ title: () => data.value?.shop.name ?? t('shops.title') })

const shop = computed(() => data.value?.shop)
const day = (d: string | null) => formatDay(d, locale.value)
// Pause, end and deletion dates are projections until the shop gets there.
const projected = computed(() => ['trial', 'active', 'free'].includes(shop.value?.status ?? ''))
const maxOrders = computed(() => Math.max(1, ...(data.value?.daily ?? []).map((d) => d.orders_paid)))
const inTrial = computed(
  () => !!shop.value && (shop.value.paid_until === null || shop.value.paid_until <= shop.value.trial_ends_at),
)

// One dialog for every action; `form` holds the fields any of them uses.
type ActionKey =
  | 'add-days'
  | 'record-payment'
  | 'pause'
  | 'resume'
  | 'correct-dates'
  | 'end'
  | 'free'
  | 'end-free'
  | 'unpublish-menu'
const open = ref<ActionKey | null>(null)
const busy = ref(false)
const form = reactive({
  days: 7,
  months: 1 as 1 | 12,
  amount: '',
  paid_on: '',
  bank_reference: '',
  claim_id: null as string | null,
  reason_public: '',
  note_internal: '',
  trial_ends_at: '',
  paid_until: '',
  free_until: '',
  confirm_name: '',
})

const start = (key: ActionKey, preset: Partial<typeof form> = {}) => {
  const s = shop.value
  Object.assign(form, {
    days: 7,
    months: 1,
    amount: '120.000',
    paid_on: todayInJakarta(),
    bank_reference: '',
    claim_id: null,
    reason_public: '',
    note_internal: '',
    trial_ends_at: s?.trial_ends_at ?? '',
    paid_until: s?.paid_until ?? '',
    free_until: '',
    confirm_name: '',
    ...preset,
  })
  open.value = key
}

const titleOf = (key: ActionKey) =>
  ({
    'add-days': inTrial.value ? t('actions.extend_trial') : t('actions.add_days'),
    'record-payment': t('actions.record_payment'),
    pause: t('actions.pause'),
    resume: t('actions.resume'),
    'correct-dates': t('actions.correct_dates'),
    end: t('actions.end'),
    free: t('actions.free'),
    'end-free': t('actions.end_free'),
    'unpublish-menu': t('actions.unpublish'),
  })[key]

const optional = (v: string) => (v.trim() ? v.trim() : undefined)
const bodyOf = (key: ActionKey): object => {
  const reason = { reason_public: form.reason_public.trim(), note_internal: optional(form.note_internal) }
  switch (key) {
    case 'add-days':
      return { days: Number(form.days), ...reason }
    case 'record-payment':
      return {
        months: form.months,
        amount: parseRupiah(form.amount) ?? 0,
        paid_on: form.paid_on,
        bank_reference: optional(form.bank_reference) ?? null,
        claim_id: form.claim_id,
        note_internal: optional(form.note_internal),
      }
    case 'pause':
      return reason
    case 'correct-dates':
      return { trial_ends_at: form.trial_ends_at, paid_until: form.paid_until || null, ...reason }
    case 'end':
      return {
        confirm_name: form.confirm_name,
        reason_public: optional(form.reason_public),
        note_internal: optional(form.note_internal),
      }
    case 'free':
      return { free_until: form.free_until || null, ...reason }
    case 'resume':
    case 'end-free':
      return { reason_public: optional(form.reason_public), note_internal: optional(form.note_internal) }
    case 'unpublish-menu':
      return {}
  }
}

const submit = async () => {
  const key = open.value
  if (!key) return
  busy.value = true
  const ok = await act(async () => {
    data.value = await ops<ShopDetail>(`/shops/${id.value}/${key}`, { method: 'POST', body: bodyOf(key) })
  })
  busy.value = false
  if (ok) {
    open.value = null
    if (route.query.terima) await router.replace({ query: {} })
  }
}

const toggleYearly = () =>
  act(async () => {
    data.value = await ops<ShopDetail>(`/shops/${id.value}/yearly`, {
      method: 'POST',
      body: { offered: !shop.value?.yearly_offered },
    })
  })

// From the claim queue: *Terima* opens Record payment filled in from the claim.
onMounted(() => {
  const claimId = route.query.terima
  const claim = data.value?.claims.find((c) => c.id === claimId && c.status === 'pending')
  if (claim) {
    start('record-payment', {
      months: claim.months === 12 ? 12 : 1,
      amount: String(claim.amount),
      paid_on: claim.transferred_on,
      claim_id: claim.id,
    })
  }
})

const needsReason = computed(() => ['add-days', 'pause', 'correct-dates', 'free'].includes(open.value ?? ''))
const canSubmit = computed(() => {
  if (!open.value) return false
  if (needsReason.value && form.reason_public.trim() === '') return false
  if (open.value === 'record-payment') return parseRupiah(form.amount) !== null && form.paid_on !== ''
  if (open.value === 'end') return form.confirm_name === shop.value?.name
  return true
})

// Support access (SPEC §20.4, §20.5). The handoff link works once, for 60 s,
// so it opens straight away; if the browser blocks the tab, it's shown instead.
const support = computed(() => data.value?.support)
const supportBusy = ref(false)
const blockedLink = ref<string | null>(null)
const openShop = async () => {
  supportBusy.value = true
  blockedLink.value = null
  const tab = window.open('', '_blank')
  try {
    const { url } = await ops<{ url: string }>(`/shops/${id.value}/support/open`, {
      method: 'POST',
      body: {},
    })
    if (tab) {
      tab.opener = null
      tab.location.href = url
    } else blockedLink.value = url
  } catch (err) {
    tab?.close()
    notify.failed(err)
  } finally {
    supportBusy.value = false
  }
}
const requestSupport = async () => {
  supportBusy.value = true
  const ok = await act(
    () => ops(`/shops/${id.value}/support/request`, { method: 'POST', body: {} }),
    t('support.requested_toast'),
  )
  if (ok) data.value = await ops<ShopDetail>(`/shops/${id.value}`)
  supportBusy.value = false
}

const eventLabel = (e: BillingEvent) => {
  const base = t(`events.${e.kind}`, { n: e.days ?? 0 })
  const parts = [base]
  if (e.amount !== null) parts.push(formatIdr(e.amount))
  if (e.months) parts.push(t('claims.months', { n: e.months }))
  if (e.receipt_number) parts.push(t('events.receipt', { n: e.receipt_number }))
  return parts.join(' · ')
}
const changes = (e: BillingEvent) => {
  if (!e.before || !e.after) return []
  return Object.keys(e.after)
    .filter((k) => JSON.stringify(e.before?.[k]) !== JSON.stringify(e.after?.[k]))
    .map((k) => `${k}: ${String(e.before?.[k] ?? '–')} → ${String(e.after?.[k] ?? '–')}`)
}
</script>

<template>
  <PagePanel :title="shop?.name ?? ''">
    <template #right>
      <UButton
        to="/shops"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        :label="t('common.back')"
      />
    </template>
    <div v-if="data && shop" class="grid lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 flex flex-col gap-6">
        <UCard>
          <template #header>
            <div class="flex items-center gap-2">
              <h2 class="font-semibold">{{ t('detail.facts') }}</h2>
              <StatusBadge :status="shop.status" data-testid="shop-status" />
            </div>
          </template>
          <dl class="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <dt class="text-muted">{{ t('detail.today') }}</dt>
            <dd>{{ day(shop.today) }}</dd>
            <dt class="text-muted">{{ t('detail.trial_ends_at') }}</dt>
            <dd>{{ day(shop.trial_ends_at) }}</dd>
            <dt class="text-muted">{{ t('detail.paid_until') }}</dt>
            <dd data-testid="paid-until">{{ day(shop.paid_until) }}</dd>
            <template v-if="shop.free">
              <dt class="text-muted">{{ t('detail.free_until') }}</dt>
              <dd>{{ shop.free_until ? day(shop.free_until) : t('shops.open_ended') }}</dd>
            </template>
            <template v-if="shop.pause_from">
              <dt class="text-muted">
                {{ t('detail.pause_from') }}{{ projected ? ` ${t('detail.if_unpaid')}` : '' }}
              </dt>
              <dd>{{ day(shop.pause_from) }}</dd>
            </template>
            <template v-if="shop.paused_manually_at">
              <dt class="text-muted">{{ t('detail.manual_pause') }}</dt>
              <dd>{{ shop.pause_reason_public }}</dd>
            </template>
            <template v-if="shop.ends_from">
              <dt class="text-muted">
                {{ t('detail.ends_from') }}{{ projected ? ` ${t('detail.if_unpaid')}` : '' }}
              </dt>
              <dd>{{ day(shop.ends_from) }}</dd>
            </template>
            <template v-if="shop.delete_after">
              <dt class="text-muted">
                {{ t('detail.delete_after') }}{{ projected ? ` ${t('detail.if_unpaid')}` : '' }}
              </dt>
              <dd>{{ day(shop.delete_after) }}</dd>
            </template>
            <dt class="text-muted">{{ t('detail.reference_code') }}</dt>
            <dd class="font-mono">{{ shop.reference_code }}</dd>
            <dt class="text-muted">{{ t('detail.menu') }}</dt>
            <dd>{{ data.menu_published ? t('detail.menu_published') : t('detail.menu_off') }}</dd>
            <template v-if="shop.promoter_name">
              <dt class="text-muted">{{ t('detail.promoter') }}</dt>
              <dd data-testid="shop-promoter">{{ shop.promoter_name }}</dd>
            </template>
            <dt class="text-muted">{{ t('detail.owner') }}</dt>
            <dd>
              {{ shop.owner_name ?? '–' }}<br />
              <a v-if="shop.owner_email" :href="`mailto:${shop.owner_email}`" class="hover:underline">{{
                shop.owner_email
              }}</a>
              <template v-if="shop.phone">
                <br />{{ shop.phone }}
                <a
                  v-if="shop.whatsapp"
                  :href="shop.whatsapp"
                  target="_blank"
                  rel="noopener"
                  class="ml-2 hover:underline"
                >
                  {{ t('detail.whatsapp') }}
                </a>
              </template>
            </dd>
          </dl>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-semibold">{{ t('detail.chart') }}</h2>
          </template>
          <div class="flex items-end gap-0.5 h-32" role="img" :aria-label="t('detail.chart')">
            <div
              v-for="d in data.daily"
              :key="d.date"
              class="flex-1 bg-primary/70 rounded-t-sm min-h-px"
              :style="{ height: `${(d.orders_paid / maxOrders) * 100}%` }"
              :title="`${day(d.date)}: ${d.orders_paid}`"
            />
          </div>
          <div class="flex justify-between text-xs text-muted mt-1">
            <span>{{ day(data.daily[0]?.date ?? null) }}</span>
            <span>{{ day(data.daily.at(-1)?.date ?? null) }}</span>
          </div>
        </UCard>

        <UCard v-if="data.claims.length">
          <template #header>
            <h2 class="font-semibold">{{ t('detail.claims') }}</h2>
          </template>
          <ul class="divide-y divide-default text-sm">
            <li v-for="c in data.claims" :key="c.id" class="py-2 flex flex-wrap items-center gap-2">
              <UBadge
                variant="subtle"
                :color="c.status === 'pending' ? 'warning' : c.status === 'accepted' ? 'success' : 'neutral'"
                :label="c.status"
              />
              <span>{{ formatIdr(c.amount) }} · {{ t('claims.months', { n: c.months }) }}</span>
              <span class="text-muted"
                >{{ c.sender_name }}, {{ c.sender_bank }}, {{ day(c.transferred_on) }}</span
              >
              <a
                v-if="c.has_proof"
                :href="`/op/v1/claims/${c.id}/proof`"
                target="_blank"
                class="hover:underline"
              >
                {{ t('detail.proof') }}
              </a>
              <UButton
                v-if="c.status === 'pending'"
                size="xs"
                class="ml-auto"
                :label="t('claims.accept')"
                @click="
                  start('record-payment', {
                    months: c.months === 12 ? 12 : 1,
                    amount: String(c.amount),
                    paid_on: c.transferred_on,
                    claim_id: c.id,
                  })
                "
              />
              <p v-if="c.reject_reason_public" class="w-full text-muted">{{ c.reject_reason_public }}</p>
            </li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-semibold">{{ t('detail.events') }}</h2>
          </template>
          <p v-if="data.events.length === 0" class="text-sm text-muted">{{ t('detail.no_events') }}</p>
          <ol class="flex flex-col gap-3 text-sm" data-testid="events">
            <li v-for="e in data.events" :key="e.id">
              <p class="font-medium">{{ eventLabel(e) }}</p>
              <p class="text-xs text-muted">
                {{ formatInstant(e.created_at, locale)
                }}<template v-if="e.by_operator"> · {{ t('events.by_operator') }}</template>
              </p>
              <p v-if="e.reason_public">{{ e.reason_public }}</p>
              <p v-if="e.note_internal" class="italic text-muted">{{ e.note_internal }}</p>
              <p v-for="c in changes(e)" :key="c" class="font-mono text-xs text-muted">{{ c }}</p>
            </li>
          </ol>
        </UCard>
      </div>

      <div class="flex flex-col gap-6 self-start">
        <UCard v-if="support" data-testid="support-card">
          <template #header>
            <h2 class="font-semibold">{{ t('support.title') }}</h2>
          </template>
          <div class="flex flex-col gap-3 text-sm">
            <p v-if="support.active_until" data-testid="support-active">
              {{ t('support.active_until', { when: formatInstant(support.active_until, locale) }) }}
            </p>
            <p v-else class="text-muted">{{ t('support.off') }}</p>
            <UButton
              v-if="support.active_until"
              icon="i-lucide-external-link"
              :label="t('support.open')"
              :loading="supportBusy"
              data-testid="support-open"
              @click="openShop"
            />
            <p v-if="blockedLink" class="break-all">
              {{ t('support.popup_blocked') }}
              <a :href="blockedLink" target="_blank" rel="noopener noreferrer" class="underline">{{
                blockedLink
              }}</a>
            </p>
            <UButton
              v-if="!shop.ended_at"
              color="neutral"
              variant="outline"
              icon="i-lucide-mail"
              :label="support.active_until ? t('support.request_more') : t('support.request')"
              :loading="supportBusy"
              data-testid="support-request"
              @click="requestSupport"
            />
            <p v-if="support.requested_at" class="text-xs text-muted">
              {{ t('support.requested', { when: formatInstant(support.requested_at, locale) }) }}
            </p>
            <div>
              <h3 class="font-medium mb-1">{{ t('support.history') }}</h3>
              <p v-if="support.grants.length === 0" class="text-muted">{{ t('support.no_grants') }}</p>
              <ul class="flex flex-col gap-1 text-xs text-muted">
                <li v-for="(g, i) in support.grants" :key="i">
                  {{ t('support.grant_row', { until: formatInstant(g.expires_at, locale) }) }}
                  <template v-if="g.revoked_at">
                    · {{ t('support.revoked', { when: formatInstant(g.revoked_at, locale) }) }}</template
                  >
                </li>
              </ul>
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-semibold">{{ t('actions.title') }}</h2>
          </template>
          <div class="flex flex-col gap-2">
            <UButton
              :label="t('actions.record_payment')"
              icon="i-lucide-banknote"
              @click="start('record-payment')"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-calendar-plus"
              :label="inTrial ? t('actions.extend_trial') : t('actions.add_days')"
              @click="start('add-days')"
            />
            <UButton
              v-if="!shop.free || shop.free_until"
              color="neutral"
              variant="outline"
              icon="i-lucide-gift"
              :label="t('actions.free')"
              @click="start('free')"
            />
            <UButton
              v-if="shop.free"
              color="neutral"
              variant="outline"
              icon="i-lucide-gift"
              :label="t('actions.end_free')"
              @click="start('end-free')"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-repeat"
              :label="shop.yearly_offered ? t('actions.yearly_off') : t('actions.yearly_on')"
              @click="toggleYearly"
            />
            <UButton
              v-if="!shop.paused_manually_at"
              color="warning"
              variant="outline"
              icon="i-lucide-pause"
              :label="t('actions.pause')"
              @click="start('pause')"
            />
            <UButton
              v-else
              color="neutral"
              variant="outline"
              icon="i-lucide-play"
              :label="t('actions.resume')"
              @click="start('resume')"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-calendar-cog"
              :label="t('actions.correct_dates')"
              @click="start('correct-dates')"
            />
            <UButton
              v-if="data.menu_published"
              color="neutral"
              variant="outline"
              icon="i-lucide-eye-off"
              :label="t('actions.unpublish')"
              @click="start('unpublish-menu')"
            />
            <UButton
              v-if="!shop.ended_at"
              color="error"
              variant="outline"
              icon="i-lucide-circle-stop"
              :label="t('actions.end')"
              @click="start('end')"
            />
          </div>
        </UCard>
      </div>
    </div>

    <UModal
      :open="open !== null"
      :title="open ? titleOf(open) : ''"
      @update:open="(v) => !v && (open = null)"
    >
      <template #body>
        <UForm :state="form" class="flex flex-col gap-4" @submit="submit">
          <template v-if="open === 'add-days'">
            <UFormField :label="t('actions.days')" name="days" required>
              <UInputNumber v-model="form.days" :min="1" :max="366" />
            </UFormField>
          </template>
          <template v-if="open === 'record-payment'">
            <UAlert
              v-if="form.claim_id"
              color="info"
              variant="subtle"
              :description="t('actions.accept_claim')"
            />
            <UFormField :label="t('actions.months')" name="months" required>
              <URadioGroup
                v-model="form.months"
                orientation="horizontal"
                :items="[
                  { label: t('actions.month_1'), value: 1 },
                  { label: t('actions.month_12'), value: 12 },
                ]"
              />
            </UFormField>
            <UFormField :label="t('actions.amount')" name="amount" required>
              <UInput v-model="form.amount" inputmode="numeric" class="w-full" />
            </UFormField>
            <UFormField :label="t('actions.paid_on')" name="paid_on" required>
              <UInput v-model="form.paid_on" type="date" class="w-full" />
            </UFormField>
            <UFormField :label="t('actions.bank_reference')" name="bank_reference">
              <UInput v-model="form.bank_reference" class="w-full" />
            </UFormField>
          </template>
          <template v-if="open === 'correct-dates'">
            <UFormField :label="t('actions.trial_ends_at')" name="trial_ends_at" required>
              <UInput v-model="form.trial_ends_at" type="date" class="w-full" />
            </UFormField>
            <UFormField :label="t('actions.paid_until')" name="paid_until">
              <UInput v-model="form.paid_until" type="date" class="w-full" />
            </UFormField>
          </template>
          <template v-if="open === 'free'">
            <UFormField :label="t('actions.free_until')" name="free_until">
              <UInput v-model="form.free_until" type="date" class="w-full" />
            </UFormField>
          </template>
          <UAlert
            v-if="open === 'end'"
            color="error"
            variant="subtle"
            :description="t('actions.end_warning')"
          />
          <UAlert
            v-if="open === 'end-free'"
            color="warning"
            variant="subtle"
            :description="t('actions.end_free_warning')"
          />
          <UAlert
            v-if="open === 'resume'"
            color="info"
            variant="subtle"
            :description="t('actions.resume_warning')"
          />
          <UAlert
            v-if="open === 'unpublish-menu'"
            color="warning"
            variant="subtle"
            :description="t('actions.unpublish_warning')"
          />
          <UFormField
            v-if="open === 'end'"
            :label="t('actions.confirm_name', { name: shop?.name })"
            name="confirm_name"
            required
          >
            <UInput v-model="form.confirm_name" class="w-full" />
          </UFormField>
          <template v-if="open !== 'record-payment' && open !== 'unpublish-menu'">
            <UFormField :label="t('common.reason_public')" name="reason_public" :required="needsReason">
              <UTextarea v-model="form.reason_public" :maxlength="300" :rows="2" class="w-full" />
            </UFormField>
          </template>
          <UFormField
            v-if="open !== 'unpublish-menu'"
            :label="t('common.note_internal')"
            name="note_internal"
          >
            <UTextarea v-model="form.note_internal" :maxlength="2000" :rows="2" class="w-full" />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = null" />
            <UButton
              type="submit"
              :loading="busy"
              :disabled="!canSubmit"
              :color="open === 'end' ? 'error' : 'primary'"
              :label="open ? titleOf(open) : ''"
            />
          </div>
        </UForm>
      </template>
    </UModal>
  </PagePanel>
</template>

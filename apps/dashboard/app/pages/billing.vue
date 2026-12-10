<script setup lang="ts">
// Langganan (SPEC §19.7): the owner's subscription. Status, how to pay (bank
// transfer or QRIS with the shop's reference code), *Saya sudah transfer*, the
// pending claim and the history. Owner only (billing.view).
definePageMeta({ permission: 'billing.view' })
const { t, locale } = useI18n()
const api = useApi()
const post = usePostForm()
const notify = useNotify()
const { me, load: loadMe } = useAuth()
useHead({ title: () => t('nav.billing') })

const page = ref<BillingPage>(await unwrap(api.GET('/v1/billing')))
const sub = computed(() => page.value.subscription)
const day = (d: string | null) => (d ? formatDay(d, locale.value) : '')
const tz = computed(() => me.value?.tenant.timezone ?? 'Asia/Jakarta')

const STATUS_COLOR = {
  trial: 'info',
  active: 'success',
  free: 'success',
  past_due: 'warning',
  paused: 'error',
  ended: 'error',
} as const
const statusText = computed(() => {
  const s = sub.value
  const n = Math.max(s.days_left ?? 0, 0)
  switch (s.status) {
    case 'trial':
      return t('billing.status_text.trial', { date: day(s.coverage_end), days: n })
    case 'active':
      return t('billing.status_text.active', { date: day(s.coverage_end), days: n })
    case 'free':
      return s.free_until
        ? t('billing.status_text.free_until', { date: day(s.free_until) })
        : t('billing.status_text.free')
    case 'past_due':
      return t('billing.status_text.past_due', {
        end: day(s.coverage_end),
        date: day(s.pause_from),
        days: s.days_until_pause ?? 0,
      })
    case 'paused':
      return t('billing.status_text.paused', { date: day(s.ends_from) })
    default:
      return t('billing.status_text.ended', { date: day(s.delete_after) })
  }
})
// Open-ended free: nothing to pay, so no price or transfer details (D-102).
const pays = computed(() => !(sub.value.status === 'free' && sub.value.free_until === null))
const transfer = computed(() => page.value.transfer)
const hasBank = computed(() => !!transfer.value.bank_name && !!transfer.value.account_number)

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    notify.saved(t('billing.copied'))
  } catch {
    // Clipboard blocked (http, old browser): the text is on screen to copy by hand.
  }
}

// *Saya sudah transfer*
const form = reactive({
  months: 1,
  transferred_on: sub.value.today,
  sender_name: '',
  sender_bank: '',
})
const proof = ref<File | null>(null)
const busy = ref(false)
const monthOptions = computed(() => [
  { value: 1, label: t('billing.months_one', { price: formatIdr(page.value.price.monthly) }) },
  ...(page.value.price.yearly !== null
    ? [{ value: 12, label: t('billing.months_twelve', { price: formatIdr(page.value.price.yearly) }) }]
    : []),
])
const amount = computed(() =>
  form.months === 12 && page.value.price.yearly !== null ? page.value.price.yearly : page.value.price.monthly,
)
const valid = computed(
  () =>
    form.sender_name.trim() !== '' &&
    form.sender_bank.trim() !== '' &&
    /^\d{4}-\d{2}-\d{2}$/.test(form.transferred_on) &&
    form.transferred_on <= sub.value.today,
)
const onFile = (e: Event) => {
  const input = e.target as HTMLInputElement
  proof.value = input.files?.[0] ?? null
}
const submit = async () => {
  if (!valid.value || busy.value) return
  busy.value = true
  try {
    const body = new FormData()
    body.append('months', String(form.months))
    body.append('transferred_on', form.transferred_on)
    body.append('sender_name', form.sender_name.trim())
    body.append('sender_bank', form.sender_bank.trim())
    // Phone photos are often over 2 MB; shrink in the browser first (D-079).
    if (proof.value) body.append('proof', await downsizeForUpload(proof.value), 'bukti-transfer.jpg')
    page.value = await post<BillingPage>('/v1/billing/claims', body)
    proof.value = null
    notify.saved(t('billing.claim_sent'))
    await loadMe(true)
  } catch (err) {
    notify.failed(err)
  } finally {
    busy.value = false
  }
}

type HistoryEvent = BillingPage['events'][number]
const eventText = (e: HistoryEvent) =>
  t(`billing.event.${e.kind}`, {
    days: e.days ?? 0,
    months: e.months ?? 0,
    amount: e.amount === null ? '' : formatIdr(e.amount),
    receipt: e.receipt_number ?? '',
    date: day(e.free_until ?? e.paid_until ?? e.trial_ends_at),
  })
const CLAIM_COLOR = { pending: 'warning', accepted: 'success', rejected: 'error' } as const
const copyLink = computed(() =>
  supportLink(t('billing.copy_request_text', { shop: me.value?.tenant.name ?? '' })),
)
</script>

<template>
  <PagePanel :title="t('nav.billing')">
    <div class="flex flex-col gap-6 max-w-2xl" data-testid="billing">
      <UCard>
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 class="font-semibold">{{ t('billing.status_title') }}</h2>
            <UBadge :color="STATUS_COLOR[sub.status]" variant="subtle" data-testid="billing-status">
              {{ t(`billing.status.${sub.status}`) }}
            </UBadge>
          </div>
          <p class="text-sm">{{ statusText }}</p>
          <p v-if="sub.status === 'ended'" class="text-sm">
            <ULink :to="copyLink" external target="_blank" class="text-primary">
              {{ t('billing.copy_request') }}
            </ULink>
          </p>
        </div>
      </UCard>

      <UCard v-if="pays">
        <template #header>
          <h2 class="font-semibold">{{ t('billing.how_title') }}</h2>
        </template>
        <div class="flex flex-col gap-4">
          <p class="text-sm">
            {{ t('billing.price', { price: formatIdr(page.price.monthly) }) }}
            <template v-if="page.price.yearly !== null">
              {{ t('billing.price_yearly', { price: formatIdr(page.price.yearly) }) }}
            </template>
          </p>
          <dl v-if="hasBank" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm" data-testid="bank">
            <dt class="text-muted">{{ t('billing.bank') }}</dt>
            <dd>{{ transfer.bank_name }}</dd>
            <dt class="text-muted">{{ t('billing.account_number') }}</dt>
            <dd class="flex items-center gap-2 min-w-0">
              <span class="font-mono tabular-nums break-all">{{ transfer.account_number }}</span>
              <UButton
                size="xs"
                variant="ghost"
                icon="i-lucide-copy"
                :aria-label="t('billing.copy')"
                @click="copy(transfer.account_number ?? '')"
              />
            </dd>
            <dt class="text-muted">{{ t('billing.account_holder') }}</dt>
            <dd>{{ transfer.account_holder }}</dd>
          </dl>
          <p v-else class="text-sm text-muted">
            {{ t('billing.no_bank') }}
            <ULink
              :to="supportLink(t('billing.ask_bank_text'))"
              external
              target="_blank"
              class="text-primary"
            >
              {{ t('billing.contact_us') }}
            </ULink>
          </p>
          <img
            v-if="transfer.qris_image_url"
            :src="transfer.qris_image_url"
            :alt="t('billing.qris_alt')"
            class="w-56 max-w-full rounded-md border border-default"
          />
          <div class="rounded-md bg-elevated p-3 flex flex-col gap-1">
            <p class="text-xs text-muted">{{ t('billing.reference_label') }}</p>
            <div class="flex items-center gap-2">
              <span class="font-mono text-lg font-semibold" data-testid="reference-code">{{
                page.reference_code
              }}</span>
              <UButton
                size="xs"
                variant="ghost"
                icon="i-lucide-copy"
                :aria-label="t('billing.copy')"
                @click="copy(page.reference_code)"
              />
            </div>
            <p class="text-xs text-muted">{{ t('billing.reference_help') }}</p>
          </div>
        </div>
      </UCard>

      <UCard v-if="page.pending_claim" data-testid="pending-claim">
        <template #header>
          <h2 class="font-semibold">{{ t('billing.pending_title') }}</h2>
        </template>
        <p class="text-sm">
          {{
            t('billing.pending_text', {
              amount: formatIdr(page.pending_claim.amount),
              date: day(page.pending_claim.transferred_on),
              sender: page.pending_claim.sender_name,
              bank: page.pending_claim.sender_bank,
            })
          }}
        </p>
        <p class="text-xs text-muted mt-2">{{ t('billing.pending_help') }}</p>
      </UCard>

      <UCard v-else-if="page.can_claim">
        <template #header>
          <h2 class="font-semibold">{{ t('billing.claim_title') }}</h2>
        </template>
        <UForm :state="form" class="flex flex-col gap-4" @submit="submit">
          <UFormField :label="t('billing.months')" name="months">
            <USelect v-model="form.months" :items="monthOptions" class="w-full" />
          </UFormField>
          <UFormField :label="t('billing.transferred_on')" name="transferred_on" required>
            <UInput v-model="form.transferred_on" type="date" :max="sub.today" class="w-full" />
          </UFormField>
          <div class="grid sm:grid-cols-2 gap-4">
            <UFormField :label="t('billing.sender_name')" :help="t('billing.sender_name_help')" required>
              <UInput v-model="form.sender_name" maxlength="120" class="w-full" />
            </UFormField>
            <UFormField :label="t('billing.sender_bank')" required>
              <UInput v-model="form.sender_bank" maxlength="60" :placeholder="'BCA'" class="w-full" />
            </UFormField>
          </div>
          <UFormField :label="t('billing.proof')" :help="t('billing.proof_help')">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              class="block w-full text-sm file:me-3 file:rounded-md file:border-0 file:bg-elevated file:px-3 file:py-1.5"
              data-testid="proof"
              @change="onFile"
            />
          </UFormField>
          <p class="text-sm">{{ t('billing.claim_amount', { amount: formatIdr(amount) }) }}</p>
          <UButton
            type="submit"
            :loading="busy"
            :disabled="!valid"
            :label="t('billing.claim_submit')"
            block
          />
        </UForm>
      </UCard>

      <UCard v-if="page.claims.length > 0">
        <template #header>
          <h2 class="font-semibold">{{ t('billing.claims_title') }}</h2>
        </template>
        <ul class="flex flex-col divide-y divide-(--ui-border) text-sm">
          <li v-for="c in page.claims" :key="c.id" class="py-2 flex flex-col gap-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-medium">{{ formatIdr(c.amount) }}</span>
              <span class="text-muted">{{ t('billing.claim_months', { months: c.months }) }}</span>
              <UBadge :color="CLAIM_COLOR[c.status]" variant="subtle" size="sm">
                {{ t(`billing.claim_status.${c.status}`) }}
              </UBadge>
            </div>
            <span class="text-muted">{{ formatDateTime(c.created_at, tz, locale) }}</span>
            <span v-if="c.reject_reason_public">{{ c.reject_reason_public }}</span>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">{{ t('billing.history_title') }}</h2>
        </template>
        <ul class="flex flex-col divide-y divide-(--ui-border) text-sm" data-testid="history">
          <li v-for="e in page.events" :key="e.id" class="py-2 flex flex-col gap-1">
            <span class="font-medium">{{ eventText(e) }}</span>
            <span v-if="e.reason_public">{{ e.reason_public }}</span>
            <span class="text-muted">{{ formatDateTime(e.created_at, tz, locale) }}</span>
          </li>
        </ul>
      </UCard>
    </div>
  </PagePanel>
</template>

<script setup lang="ts">
// *Daftarkan toko* and Undangan (SPEC §19.6, §20.7). With the shop and owner
// filled in, the invite is pre-filled and emailed to the owner; without them it
// is a plain link. Either way the link is shown once, to copy to WhatsApp.
const { t, locale } = useI18n()
useHead({ title: () => t('invites.title') })
const notify = useNotify()
const act = useAction()
const { data, error, refresh } = await useAsyncData('invites', () => ops<{ invites: Invite[] }>('/invites'))
watch(error, (e) => e && notify.failed(e))

const blank = () => ({
  shop_name: '',
  owner_name: '',
  owner_email: '',
  owner_phone: '',
  trial_days: 14,
  promoter_name: '',
  note: '',
})
const form = reactive(blank())
const prefilled = computed(() =>
  [form.shop_name, form.owner_name, form.owner_email, form.owner_phone].some((v) => v.trim() !== ''),
)
const busy = ref(false)

type Issued = { link: string; emailed_to: string | null; trial_days: number }
type Shown = Issued & { shop_name: string | null; owner_name: string | null; owner_phone: string | null }
const shown = ref<Shown | null>(null)

const create = async () => {
  busy.value = true
  const body: Record<string, string | number> = { trial_days: Number(form.trial_days) }
  for (const key of [
    'shop_name',
    'owner_name',
    'owner_email',
    'owner_phone',
    'promoter_name',
    'note',
  ] as const) {
    const v = form[key].trim()
    if (v) body[key] = v
  }
  await act(async () => {
    const res = await ops<Issued>('/invites', { method: 'POST', body })
    shown.value = {
      ...res,
      shop_name: form.shop_name.trim() || null,
      owner_name: form.owner_name.trim() || null,
      owner_phone: form.owner_phone.trim() || null,
    }
    Object.assign(form, blank())
    await refresh()
  })
  busy.value = false
}

// The link and a WhatsApp message carrying it (to the owner's number when known).
const waHref = (s: Shown) => {
  const text = s.shop_name
    ? t('invites.wa_message', { name: s.owner_name ?? '', shop: s.shop_name, link: s.link })
    : t('invites.wa_message_plain', { link: s.link })
  const digits = (s.owner_phone ?? '').replace(/[^0-9]/g, '').replace(/^0/, '62')
  return `https://wa.me/${digits.length >= 8 ? digits : ''}?text=${encodeURIComponent(text)}`
}
const copy = async () => {
  if (!shown.value) return
  await navigator.clipboard.writeText(shown.value.link)
  notify.done(t('common.copied'))
}

const isOpen = (i: Invite) => !i.used_at && !i.revoked_at
const isLive = (i: Invite) => isOpen(i) && Date.parse(i.expires_at) > Date.now()
const waiting = computed(() => (data.value?.invites ?? []).filter((i) => i.owner_email && isOpen(i)))

const reissue = async (i: Invite, path: 'resend' | 'email', body?: { owner_email: string }) => {
  await act(
    async () => {
      const res = await ops<Issued>(`/invites/${i.id}/${path}`, { method: 'POST', ...(body ? { body } : {}) })
      shown.value = {
        ...res,
        shop_name: i.shop_name,
        owner_name: i.owner_name,
        owner_phone: i.owner_phone,
      }
      editing.value = null
      await refresh()
    },
    t('invites.sent', { email: body?.owner_email ?? i.owner_email ?? '' }),
  )
}
const editing = ref<string | null>(null)
const newEmail = ref('')
const startEdit = (i: Invite) => {
  editing.value = i.id
  newEmail.value = i.owner_email ?? ''
}
const revoke = (id: string) =>
  act(async () => {
    await ops(`/invites/${id}/revoke`, { method: 'POST' })
    await refresh()
  })

const stateOf = (i: Invite) => {
  if (i.used_at) return t('invites.state_used', { shop: i.used_by ?? '–' })
  if (i.revoked_at) return t('invites.state_revoked')
  if (!isLive(i)) return t('invites.state_expired')
  return t('invites.state_open')
}
</script>

<template>
  <PagePanel :title="t('invites.title')">
    <div class="grid lg:grid-cols-3 gap-6">
      <UCard class="self-start">
        <template #header>
          <h2 class="font-semibold">{{ t('invites.register') }}</h2>
          <p class="text-xs text-muted mt-1">{{ t('invites.register_help') }}</p>
        </template>
        <UForm :state="form" class="flex flex-col gap-4" @submit="create">
          <UFormField :label="t('invites.shop_name')" name="shop_name">
            <UInput v-model="form.shop_name" :maxlength="120" class="w-full" data-testid="invite-shop" />
          </UFormField>
          <UFormField :label="t('invites.owner_name')" name="owner_name">
            <UInput v-model="form.owner_name" :maxlength="80" class="w-full" data-testid="invite-owner" />
          </UFormField>
          <UFormField :label="t('invites.owner_email')" name="owner_email">
            <UInput
              v-model="form.owner_email"
              type="email"
              :maxlength="254"
              class="w-full"
              data-testid="invite-email"
            />
          </UFormField>
          <UFormField :label="t('invites.owner_phone')" name="owner_phone">
            <UInput
              v-model="form.owner_phone"
              inputmode="tel"
              :maxlength="40"
              placeholder="0812…"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('invites.trial_days')" name="trial_days" required>
            <div class="flex flex-wrap items-center gap-2">
              <UInputNumber v-model="form.trial_days" :min="1" :max="90" data-testid="invite-trial" />
              <UButton
                v-for="n in [14, 90]"
                :key="n"
                size="xs"
                color="neutral"
                :variant="form.trial_days === n ? 'solid' : 'outline'"
                :label="n === 90 ? t('invites.pilot_days') : t('common.days', { n })"
                @click="form.trial_days = n"
              />
            </div>
          </UFormField>
          <UFormField :label="t('invites.promoter')" name="promoter_name">
            <UInput
              v-model="form.promoter_name"
              :maxlength="80"
              class="w-full"
              data-testid="invite-promoter"
            />
          </UFormField>
          <UFormField :label="t('invites.note')" name="note">
            <UTextarea v-model="form.note" :maxlength="300" :rows="2" class="w-full" />
          </UFormField>
          <UButton
            type="submit"
            :loading="busy"
            :label="prefilled ? t('invites.register_submit') : t('invites.create')"
            data-testid="invite-submit"
          />
        </UForm>
        <div v-if="shown" class="mt-4 flex flex-col gap-2">
          <p class="text-sm font-semibold">{{ t('invites.link_title') }}</p>
          <UInput :model-value="shown.link" readonly class="w-full font-mono" data-testid="invite-link" />
          <p v-if="shown.emailed_to" class="text-xs text-success" data-testid="invite-emailed">
            {{ t('invites.emailed', { email: shown.emailed_to }) }}
          </p>
          <p class="text-xs text-muted">{{ t('invites.link_help') }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-copy"
              :label="t('common.copy')"
              @click="copy"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-message-circle"
              :label="t('invites.send_wa')"
              :href="waHref(shown)"
              target="_blank"
              rel="noopener"
            />
          </div>
        </div>
      </UCard>

      <div class="lg:col-span-2 flex flex-col gap-6">
        <section>
          <h2 class="font-semibold mb-2">{{ t('invites.waiting') }}</h2>
          <p v-if="waiting.length === 0" class="text-sm text-muted">{{ t('invites.waiting_empty') }}</p>
          <ul
            v-else
            class="divide-y divide-default border border-default rounded-md"
            data-testid="invites-waiting"
          >
            <li v-for="i in waiting" :key="i.id" class="flex flex-col gap-2 px-3 py-2 text-sm">
              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span class="font-medium">{{ i.shop_name }}</span>
                <span>{{ i.owner_name }} · {{ i.owner_email }}</span>
                <span v-if="i.owner_phone" class="text-muted">{{ i.owner_phone }}</span>
                <UBadge
                  :color="isLive(i) ? 'neutral' : 'warning'"
                  variant="outline"
                  :label="isLive(i) ? t('common.days', { n: i.trial_days }) : t('invites.state_expired')"
                />
              </div>
              <div class="text-xs text-muted">
                {{ t('invites.sent_at') }} {{ formatInstant(i.created_at, locale) }} ·
                {{ t('invites.expires') }}
                {{ formatInstant(i.expires_at, locale) }}
                <template v-if="i.promoter_name">
                  · {{ t('invites.promoter') }}: {{ i.promoter_name }}</template
                >
              </div>
              <div v-if="editing === i.id" class="flex flex-wrap gap-2">
                <UInput v-model="newEmail" type="email" class="w-full sm:w-72" :maxlength="254" />
                <UButton
                  size="xs"
                  :label="t('invites.change_email_send')"
                  @click="reissue(i, 'email', { owner_email: newEmail.trim() })"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :label="t('common.cancel')"
                  @click="editing = null"
                />
              </div>
              <div v-else class="flex flex-wrap gap-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-send"
                  :label="t('invites.resend')"
                  @click="reissue(i, 'resend')"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-mail"
                  :label="t('invites.change_email')"
                  @click="startEdit(i)"
                />
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  :label="t('invites.revoke')"
                  @click="revoke(i.id)"
                />
              </div>
            </li>
          </ul>
        </section>

        <section>
          <h2 class="font-semibold mb-2">{{ t('invites.all') }}</h2>
          <p v-if="data && data.invites.length === 0" class="text-muted">{{ t('invites.empty') }}</p>
          <ul class="divide-y divide-default border border-default rounded-md">
            <li
              v-for="i in data?.invites ?? []"
              :key="i.id"
              class="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
            >
              <span class="font-medium">{{ t('common.days', { n: i.trial_days }) }}</span>
              <span v-if="i.shop_name">{{ i.shop_name }}</span>
              <span>{{ stateOf(i) }}</span>
              <span class="text-muted">
                {{ t('invites.created') }} {{ formatInstant(i.created_at, locale) }} ·
                {{ t('invites.expires') }}
                {{ formatInstant(i.expires_at, locale) }}
              </span>
              <UButton
                v-if="isLive(i) && !i.owner_email"
                class="ml-auto"
                size="xs"
                color="neutral"
                variant="outline"
                :label="t('invites.revoke')"
                @click="revoke(i.id)"
              />
            </li>
          </ul>
        </section>
      </div>
    </div>
  </PagePanel>
</template>

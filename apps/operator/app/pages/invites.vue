<script setup lang="ts">
const { t, locale } = useI18n()
useHead({ title: () => t('invites.title') })
const notify = useNotify()
const act = useAction()
const { data, error, refresh } = await useAsyncData('invites', () => ops<{ invites: Invite[] }>('/invites'))
watch(error, (e) => e && notify.failed(e))

const form = reactive({ trial_days: 14, note: '' })
const busy = ref(false)
const link = ref<string | null>(null)
const create = async () => {
  busy.value = true
  await act(async () => {
    const res = await ops<{ link: string }>('/invites', {
      method: 'POST',
      body: { trial_days: Number(form.trial_days), ...(form.note.trim() ? { note: form.note.trim() } : {}) },
    })
    link.value = res.link
    form.note = ''
    await refresh()
  })
  busy.value = false
}
const copy = async () => {
  if (!link.value) return
  await navigator.clipboard.writeText(link.value)
  notify.done(t('common.copied'))
}
const revoke = (id: string) =>
  act(async () => {
    await ops(`/invites/${id}/revoke`, { method: 'POST' })
    await refresh()
  })

const stateOf = (i: Invite) => {
  if (i.used_at) return t('invites.state_used', { shop: i.used_by ?? '–' })
  if (i.revoked_at) return t('invites.state_revoked')
  if (Date.parse(i.expires_at) <= Date.now()) return t('invites.state_expired')
  return t('invites.state_open')
}
const isOpen = (i: Invite) => !i.used_at && !i.revoked_at && Date.parse(i.expires_at) > Date.now()
</script>

<template>
  <PagePanel :title="t('invites.title')">
    <div class="grid lg:grid-cols-3 gap-6">
      <UCard class="self-start">
        <template #header>
          <h2 class="font-semibold">{{ t('invites.create') }}</h2>
        </template>
        <UForm :state="form" class="flex flex-col gap-4" @submit="create">
          <UFormField :label="t('invites.trial_days')" name="trial_days" required>
            <UInputNumber v-model="form.trial_days" :min="1" :max="30" />
          </UFormField>
          <UFormField :label="t('invites.note')" name="note">
            <UTextarea v-model="form.note" :maxlength="300" :rows="2" class="w-full" />
          </UFormField>
          <UButton type="submit" :loading="busy" :label="t('invites.create')" />
        </UForm>
        <div v-if="link" class="mt-4 flex flex-col gap-2">
          <p class="text-sm font-semibold">{{ t('invites.link_title') }}</p>
          <UInput :model-value="link" readonly class="w-full font-mono" data-testid="invite-link" />
          <p class="text-xs text-muted">{{ t('invites.link_help') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-copy"
            :label="t('common.copy')"
            @click="copy"
          />
        </div>
      </UCard>
      <div class="lg:col-span-2">
        <p v-if="data && data.invites.length === 0" class="text-muted">{{ t('invites.empty') }}</p>
        <ul class="divide-y divide-default border border-default rounded-md">
          <li
            v-for="i in data?.invites ?? []"
            :key="i.id"
            class="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
          >
            <span class="font-medium">{{ t('common.days', { n: i.trial_days }) }}</span>
            <span>{{ stateOf(i) }}</span>
            <span class="text-muted">
              {{ t('invites.created') }} {{ formatInstant(i.created_at, locale) }} ·
              {{ t('invites.expires') }}
              {{ formatInstant(i.expires_at, locale) }}
            </span>
            <UButton
              v-if="isOpen(i)"
              class="ml-auto"
              size="xs"
              color="neutral"
              variant="outline"
              :label="t('invites.revoke')"
              @click="revoke(i.id)"
            />
          </li>
        </ul>
      </div>
    </div>
  </PagePanel>
</template>

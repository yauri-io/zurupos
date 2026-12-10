<script setup lang="ts">
const { t, locale } = useI18n()
useHead({ title: () => t('claims.title') })
const notify = useNotify()
const act = useAction()
const { data, error, refresh } = await useAsyncData('claims', () => ops<{ claims: QueuedClaim[] }>('/claims'))
watch(error, (e) => e && notify.failed(e))

const rejecting = ref<QueuedClaim | null>(null)
const reason = ref('')
const note = ref('')
const busy = ref(false)
const reject = async () => {
  const claim = rejecting.value
  if (!claim) return
  busy.value = true
  const ok = await act(() =>
    ops(`/claims/${claim.id}/reject`, {
      method: 'POST',
      body: {
        reason_public: reason.value.trim(),
        ...(note.value.trim() ? { note_internal: note.value.trim() } : {}),
      },
    }),
  )
  busy.value = false
  if (ok) {
    rejecting.value = null
    await refresh()
  }
}
const startReject = (c: QueuedClaim) => {
  reason.value = ''
  note.value = ''
  rejecting.value = c
}
</script>

<template>
  <PagePanel :title="t('claims.title')">
    <p v-if="data && data.claims.length === 0" class="text-muted">{{ t('claims.empty') }}</p>
    <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
      <UCard v-for="c in data?.claims ?? []" :key="c.id" data-testid="claim">
        <template #header>
          <NuxtLink :to="`/shops/${c.tenant_id}`" class="font-semibold hover:underline">{{
            c.shop_name
          }}</NuxtLink>
          <p class="text-xs text-muted">
            {{ t('claims.submitted') }} {{ formatInstant(c.created_at, locale) }}
          </p>
        </template>
        <a v-if="c.has_proof" :href="`/op/v1/claims/${c.id}/proof`" target="_blank">
          <img
            :src="`/op/v1/claims/${c.id}/proof`"
            alt=""
            class="w-full max-h-72 object-contain rounded-md bg-(--ui-bg-muted) mb-3"
          />
        </a>
        <p v-else class="text-sm text-muted mb-3">{{ t('claims.no_proof') }}</p>
        <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt class="text-muted">{{ t('claims.amount') }}</dt>
          <dd class="font-semibold">{{ formatIdr(c.amount) }} · {{ t('claims.months', { n: c.months }) }}</dd>
          <dt class="text-muted">{{ t('claims.sender') }}</dt>
          <dd>{{ c.sender_name }}, {{ c.sender_bank }}</dd>
          <dt class="text-muted">{{ t('claims.transferred_on') }}</dt>
          <dd>{{ formatDay(c.transferred_on, locale) }}</dd>
          <dt class="text-muted">{{ t('claims.reference') }}</dt>
          <dd class="font-mono">{{ c.reference_code }}</dd>
        </dl>
        <template #footer>
          <div class="flex gap-2 justify-end">
            <UButton color="neutral" variant="outline" :label="t('claims.reject')" @click="startReject(c)" />
            <UButton
              :to="{ path: `/shops/${c.tenant_id}`, query: { terima: c.id } }"
              :label="t('claims.accept')"
            />
          </div>
        </template>
      </UCard>
    </div>

    <UModal
      :open="rejecting !== null"
      :title="t('claims.reject_title')"
      @update:open="(v) => !v && (rejecting = null)"
    >
      <template #body>
        <UForm :state="{ reason }" class="flex flex-col gap-4" @submit="reject">
          <p class="text-sm">
            {{ rejecting?.shop_name }} · {{ rejecting ? formatIdr(rejecting.amount) : '' }}
          </p>
          <UFormField :label="t('common.reason_public')" name="reason" required>
            <UTextarea v-model="reason" :maxlength="300" :rows="2" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.note_internal')" name="note">
            <UTextarea v-model="note" :maxlength="2000" :rows="2" class="w-full" />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="rejecting = null" />
            <UButton
              type="submit"
              color="error"
              :loading="busy"
              :disabled="reason.trim() === ''"
              :label="t('claims.reject')"
            />
          </div>
        </UForm>
      </template>
    </UModal>
  </PagePanel>
</template>

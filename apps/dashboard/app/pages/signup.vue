<script setup lang="ts">
// Create a shop and its owner (D-017). The API answers 404 when SIGNUP_ENABLED is off,
// unless the link carries an invite from the operator (?undangan=, SPEC §19.6).
// A pre-filled invite (§20.7) fills in the shop, the owner and a locked email,
// and offers a 7-day support grant (unticked).
definePageMeta({ layout: 'auth', public: true })
const { t, locale } = useI18n()
const route = useRoute()
const invite = computed(() => {
  const v = route.query.undangan
  return typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v) ? v : undefined
})
const api = useApi()
const { load } = useAuth()
const notify = useNotify()
useHead({ title: () => t('auth.signup_title') })

const form = reactive({ shop_name: '', name: '', email: '', password: '', pin: '' })
const lockedEmail = ref<string | null>(null)
const inviteInvalid = ref(false)
const consent = ref(false)
const showAllowed = ref(false)

onMounted(async () => {
  if (!invite.value) return
  try {
    const prefill = await unwrap(api.POST('/v1/auth/invite', { body: { invite: invite.value } }))
    if (prefill.shop_name) form.shop_name = prefill.shop_name
    if (prefill.owner_name) form.name = prefill.owner_name
    if (prefill.owner_email) {
      form.email = prefill.owner_email
      lockedEmail.value = prefill.owner_email
    }
  } catch (err) {
    if (err instanceof ApiFailure && err.status === 400) inviteInvalid.value = true
    else notify.failed(err)
  }
})

const busy = ref(false)
const closed = ref(false)
const valid = computed(
  () =>
    !inviteInvalid.value &&
    form.shop_name.trim() !== '' &&
    form.name.trim() !== '' &&
    form.email.trim() !== '' &&
    form.password.length >= 8 &&
    /^\d{4,6}$/.test(form.pin),
)
const submit = async () => {
  busy.value = true
  try {
    await unwrap(
      api.POST('/v1/auth/signup', {
        body: {
          shop_name: form.shop_name.trim(),
          name: form.name.trim(),
          email: lockedEmail.value ?? form.email.trim(),
          password: form.password,
          pin: form.pin,
          locale: locale.value === 'en' ? 'en' : 'id',
          ...(invite.value ? { invite: invite.value, support_consent: consent.value } : {}),
        },
      }),
    )
    await load(true)
    await navigateTo('/')
  } catch (err) {
    if (err instanceof ApiFailure && err.status === 404) closed.value = true
    else notify.failed(err)
  } finally {
    busy.value = false
  }
}

const CAN = ['menu', 'modifiers', 'recipes', 'stock', 'online'] as const
const CANNOT = ['orders', 'sales', 'staff', 'settings', 'billing'] as const
</script>

<template>
  <UForm :state="form" class="flex flex-col gap-4" @submit="submit">
    <h1 class="text-lg font-semibold">{{ t('auth.signup_title') }}</h1>
    <UAlert v-if="closed" color="warning" variant="subtle" :description="t('auth.signup_closed')" />
    <UAlert
      v-else-if="inviteInvalid"
      color="error"
      variant="subtle"
      :description="t('auth.invite_invalid')"
      data-testid="invite-invalid"
    />
    <UAlert v-else-if="invite" color="info" variant="subtle" :description="t('auth.signup_invited')" />
    <UFormField :label="t('settings.shop_name')" name="shop_name" required>
      <UInput v-model="form.shop_name" :maxlength="120" class="w-full" />
    </UFormField>
    <UFormField :label="t('auth.your_name')" name="name" required>
      <UInput v-model="form.name" :maxlength="80" autocomplete="name" class="w-full" />
    </UFormField>
    <UFormField
      :label="t('auth.email')"
      :help="lockedEmail ? t('auth.email_locked') : undefined"
      name="email"
      required
    >
      <UInput
        v-model="form.email"
        type="email"
        autocomplete="username"
        :readonly="lockedEmail !== null"
        :trailing-icon="lockedEmail ? 'i-lucide-lock' : undefined"
        class="w-full"
        data-testid="signup-email"
      />
    </UFormField>
    <UFormField :label="t('auth.password')" :help="t('auth.password_rules')" name="password" required>
      <UInput v-model="form.password" type="password" autocomplete="new-password" class="w-full" />
    </UFormField>
    <UFormField :label="t('users.pin')" :help="t('auth.owner_pin_help')" name="pin" required>
      <UInput v-model="form.pin" inputmode="numeric" :maxlength="6" class="w-full" />
    </UFormField>
    <div v-if="invite && !inviteInvalid" class="flex flex-col gap-2">
      <UCheckbox v-model="consent" :label="t('auth.support_consent')" data-testid="support-consent" />
      <UButton
        variant="link"
        color="neutral"
        size="xs"
        class="self-start px-0"
        :icon="showAllowed ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        :label="t('auth.support_consent_what')"
        @click="showAllowed = !showAllowed"
      />
      <div v-if="showAllowed" class="text-sm flex flex-col gap-2 rounded-md border border-default p-3">
        <p class="font-medium">{{ t('support.card.can_title') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="k in CAN" :key="k">{{ t(`support.card.can.${k}`) }}</li>
        </ul>
        <p class="font-medium">{{ t('support.card.cannot_title') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="k in CANNOT" :key="k">{{ t(`support.card.cannot.${k}`) }}</li>
        </ul>
        <p class="text-muted">{{ t('auth.support_consent_note') }}</p>
      </div>
    </div>
    <UButton type="submit" block :loading="busy" :disabled="!valid" :label="t('auth.signup')" />
    <ULink to="/login" class="text-sm text-center">{{ t('auth.have_account') }}</ULink>
  </UForm>
</template>

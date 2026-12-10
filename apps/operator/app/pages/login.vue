<script setup lang="ts">
definePageMeta({ layout: 'auth', public: true })
const { t } = useI18n()
const route = useRoute()
const { load } = useSession()
useHead({ title: () => t('login.title') })

const form = reactive({ email: '', password: '', code: '' })
const busy = ref(false)
const failed = ref(false)
const valid = computed(() => form.email.trim() !== '' && form.password !== '' && /^\d{6}$/.test(form.code))

const submit = async () => {
  busy.value = true
  failed.value = false
  try {
    await ops('/auth/login', {
      method: 'POST',
      body: { email: form.email.trim(), password: form.password, code: form.code },
    })
    await load(true)
    const next =
      typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/'
    await navigateTo(next)
  } catch (err) {
    if (err instanceof OpsFailure && err.status === 401) failed.value = true
    else useNotify().failed(err)
    form.code = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UForm :state="form" class="flex flex-col gap-4" @submit="submit">
    <h1 class="text-lg font-semibold">{{ t('login.title') }}</h1>
    <UAlert v-if="failed" color="error" variant="subtle" :description="t('login.failed')" />
    <UFormField :label="t('login.email')" name="email" required>
      <UInput v-model="form.email" type="email" autocomplete="username" class="w-full" />
    </UFormField>
    <UFormField :label="t('login.password')" name="password" required>
      <UInput v-model="form.password" type="password" autocomplete="current-password" class="w-full" />
    </UFormField>
    <UFormField :label="t('login.code')" name="code" required>
      <UInput
        v-model="form.code"
        inputmode="numeric"
        autocomplete="one-time-code"
        :maxlength="6"
        class="w-full"
      />
    </UFormField>
    <UButton type="submit" block :loading="busy" :disabled="!valid" :label="t('login.submit')" />
  </UForm>
</template>

<script setup lang="ts">
// One colour of the online menu's look (D-096): a colour well, the hex as text,
// and for the optional colours a button back to the template's own. While the
// field is empty the well shows the colour the page actually uses.
const model = defineModel<string>({ required: true })
const props = defineProps<{
  label: string
  help: string
  // The colour the page uses now (the template's, or a readable one).
  effective: string
  optional?: boolean
  testid: string
}>()
const { t } = useI18n()
const value = computed(() => normalizeHex(model.value))
</script>

<template>
  <UFormField
    :label="label"
    :help="help"
    :error="value === 'invalid' ? t('online_menu.color_invalid') : undefined"
  >
    <div class="flex flex-wrap items-center gap-3">
      <input
        type="color"
        :value="typeof value === 'string' && value !== 'invalid' ? value : props.effective"
        class="h-10 w-14 cursor-pointer rounded border border-default bg-transparent"
        :aria-label="label"
        :data-testid="`${testid}-well`"
        @input="(e) => (model = (e.target as HTMLInputElement).value)"
      />
      <UInput
        v-model="model"
        class="w-32"
        maxlength="7"
        :placeholder="optional ? t('online_menu.color_template') : undefined"
        :data-testid="`${testid}-input`"
      />
      <UButton
        v-if="optional && model !== ''"
        variant="ghost"
        color="neutral"
        size="sm"
        :label="t('online_menu.color_use_template')"
        :data-testid="`${testid}-reset`"
        @click="model = ''"
      />
    </div>
  </UFormField>
</template>

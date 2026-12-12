<script setup lang="ts">
// "Bantuan via WhatsApp" (D-108): opens a chat with ZuruPOS support, naming the shop when known.
defineProps<{ collapsed?: boolean }>()

const { t } = useI18n()
const { me } = useAuth()

const href = computed(() => {
  const shop = me.value?.tenant.name
  return whatsappHelpUrl(shop ? t('support_chat.message_shop', { shop }) : t('support_chat.message'))
})
</script>

<template>
  <UButton
    :href="href"
    target="_blank"
    rel="noopener"
    icon="i-lucide-message-circle"
    color="neutral"
    variant="ghost"
    :label="collapsed ? undefined : t('support_chat.label')"
    :aria-label="t('support_chat.label')"
    data-testid="help-whatsapp"
  />
</template>

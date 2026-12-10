<script setup lang="ts">
const props = defineProps<{ status: Status }>()
const { t } = useI18n()
</script>

<template>
  <UBadge :color="STATUS_COLOR[props.status]" variant="subtle" :label="t(`status.${props.status}`)" />
</template>

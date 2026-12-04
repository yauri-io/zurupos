<script setup lang="ts">
// Line icons for the contact links (map, chat, camera). Drawn inline so the
// page needs no icon font or extra request, and coloured by currentColor so
// every template and accent colour applies. Decorative only: the link carries
// the accessible name.
defineProps<{ name: 'map' | 'chat' | 'camera' }>()
</script>

<template>
  <svg
    class="zm-icon"
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="name === 'map'">
      <path d="M12 21.5s-7-6.1-7-11.8a7 7 0 0 1 14 0c0 5.7-7 11.8-7 11.8z" />
      <circle cx="12" cy="9.7" r="2.6" />
    </template>
    <template v-else-if="name === 'chat'">
      <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      <path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" stroke-width="2.6" />
    </template>
    <template v-else>
      <path d="M4 7.5h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13.5" r="3.8" />
    </template>
  </svg>
</template>

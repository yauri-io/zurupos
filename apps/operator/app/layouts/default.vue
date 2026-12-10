<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { me, logout } = useSession()

const items = computed<NavigationMenuItem[]>(() => [
  { label: t('nav.summary'), icon: 'i-lucide-layout-dashboard', to: '/' },
  { label: t('nav.shops'), icon: 'i-lucide-store', to: '/shops' },
  { label: t('nav.claims'), icon: 'i-lucide-banknote', to: '/claims' },
  { label: t('nav.invites'), icon: 'i-lucide-ticket', to: '/invites' },
])
</script>

<template>
  <UDashboardGroup>
    <UDashboardSidebar collapsible :ui="{ footer: 'border-t border-default' }">
      <template #header="{ collapsed }">
        <div class="flex items-center gap-2 min-w-0" :class="{ 'mx-auto': collapsed }">
          <img src="/logo-mark.png" alt="" class="size-6 shrink-0" />
          <span v-if="!collapsed" class="font-semibold truncate">{{ t('app.name') }}</span>
        </div>
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu :collapsed="collapsed" :items="items" orientation="vertical" />
      </template>

      <template #footer="{ collapsed }">
        <div class="flex flex-col gap-2 w-full">
          <p v-if="!collapsed" class="text-sm text-muted truncate">{{ me?.email }}</p>
          <LocaleSwitch v-if="!collapsed" />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-log-out"
            :label="collapsed ? undefined : t('nav.logout')"
            @click="logout"
          />
        </div>
      </template>
    </UDashboardSidebar>
    <div class="flex flex-1 min-w-0 flex-col h-svh [&>*:last-child]:min-h-0 [&>*:last-child]:flex-1">
      <slot />
    </div>
  </UDashboardGroup>
</template>

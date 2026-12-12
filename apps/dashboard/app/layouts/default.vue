<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { me, can, logout } = useAuth()

const items = computed<NavigationMenuItem[]>(() =>
  [
    { label: t('nav.home'), icon: 'i-lucide-house', to: '/', show: can('reports.view') },
    {
      label: t('nav.reports'),
      icon: 'i-lucide-chart-column',
      show: can('reports.view'),
      defaultOpen: true,
      children: [
        { label: t('nav.sales'), to: '/reports/sales' },
        { label: t('nav.payments'), to: '/reports/payments' },
        { label: t('nav.items'), to: '/reports/items' },
        { label: t('nav.heatmap'), to: '/reports/heatmap' },
        ...(can('costs.view')
          ? [
              { label: t('nav.margin'), to: '/reports/margin' },
              { label: t('nav.menu_matrix'), to: '/reports/menu' },
            ]
          : []),
        { label: t('nav.voids'), to: '/reports/voids' },
      ],
    },
    { label: t('nav.orders'), icon: 'i-lucide-receipt', to: '/orders', show: can('orders.view_all') },
    { label: t('nav.inventory'), icon: 'i-lucide-warehouse', to: '/inventory', show: can('stock.adjust') },
    { label: t('nav.menu'), icon: 'i-lucide-coffee', to: '/menu', show: can('menu.manage') },
    {
      label: t('nav.modifiers'),
      icon: 'i-lucide-sliders-horizontal',
      to: '/menu/modifiers',
      show: can('menu.manage'),
    },
    { label: t('nav.ingredients'), icon: 'i-lucide-package', to: '/ingredients', show: can('menu.manage') },
    { label: t('nav.discounts'), icon: 'i-lucide-percent', to: '/discounts', show: can('menu.manage') },
    {
      label: t('nav.menu_import'),
      icon: 'i-lucide-file-spreadsheet',
      to: '/menu/import',
      show: can('menu.manage'),
    },
    {
      label: t('nav.online_menu'),
      icon: 'i-lucide-qr-code',
      to: '/online-menu',
      show: can('online_menu.manage'),
    },
    { label: t('nav.users'), icon: 'i-lucide-users', to: '/users', show: can('users.manage') },
    {
      label: t('nav.devices'),
      icon: 'i-lucide-tablet-smartphone',
      to: '/devices',
      show: can('devices.manage'),
    },
    { label: t('nav.settings'), icon: 'i-lucide-settings', to: '/settings', show: can('settings.manage') },
    { label: t('nav.audit'), icon: 'i-lucide-history', to: '/audit', show: can('audit.view') },
    { label: t('nav.billing'), icon: 'i-lucide-wallet', to: '/billing', show: can('billing.view') },
  ]
    // An ended shop's owner only has Langganan and Menu online (SPEC §19.3, D-103).
    .filter(
      (i) => i.show && (me.value?.subscription.status !== 'ended' || (!!i.to && endedOwnerMayOpen(i.to))),
    )
    .map(({ show: _show, ...item }) => item),
)
</script>

<template>
  <UDashboardGroup>
    <UDashboardSidebar collapsible :ui="{ footer: 'border-t border-default' }">
      <template #header="{ collapsed }">
        <div class="flex items-center gap-2 min-w-0" :class="{ 'mx-auto': collapsed }">
          <img src="/logo-mark.png" alt="" class="size-6 shrink-0" />
          <span v-if="!collapsed" class="font-semibold truncate">{{ me?.tenant.name ?? t('app.name') }}</span>
        </div>
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu :collapsed="collapsed" :items="items" orientation="vertical" />
      </template>

      <template #footer="{ collapsed }">
        <div class="flex flex-col gap-2 w-full">
          <p v-if="!collapsed" class="text-sm text-muted truncate">
            {{ me?.user.name }} · {{ t(`roles.${me?.user.role ?? 'owner'}`) }}
          </p>
          <HelpWhatsApp :collapsed="collapsed" class="justify-start" />
          <div class="flex items-center justify-between gap-2">
            <LocaleSwitch v-if="!collapsed" />
            <UButton
              icon="i-lucide-log-out"
              color="neutral"
              variant="ghost"
              :label="collapsed ? undefined : t('auth.logout')"
              @click="logout"
            />
          </div>
          <AppVersion v-if="!collapsed" />
        </div>
      </template>
    </UDashboardSidebar>

    <!-- The page's panel is at least a screen high (min-h-svh); with the banner
         above it, let it shrink so its own body scrolls instead. -->
    <div class="flex flex-1 min-w-0 flex-col h-svh [&>*:last-child]:min-h-0 [&>*:last-child]:flex-1">
      <SupportBar class="shrink-0" />
      <SupportAccessBanner class="shrink-0" />
      <SubscriptionBanner class="shrink-0" />
      <slot />
    </div>
  </UDashboardGroup>
</template>

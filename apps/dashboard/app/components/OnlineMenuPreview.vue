<script setup lang="ts">
// Live preview of the online menu (SPEC §12.7): the real page from
// @zurupos/menu-ui with this shop's data from /online-menu/preview. The unsaved
// look (template, colours, load animation; D-096) is applied here, so dragging
// a colour doesn't fetch anything. A preview never counts as a view (D-083).
import { MenuPage, type PublicMenu } from '@zurupos/menu-ui'

const props = defineProps<{
  look: MenuLook
  // Changes whenever saved data changes (photos, profile, hours …).
  version: unknown
  // Bumped by "Putar ulang" to play the load animation again.
  replay?: number
}>()
const api = useApi()
const { locale } = useI18n()
const notify = useNotify()

const saved = ref<PublicMenu | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
const load = async () => {
  try {
    saved.value = await unwrap(api.GET('/v1/online-menu/preview'))
  } catch (err) {
    notify.failed(err)
  }
}
watch(
  () => props.version,
  () => {
    clearTimeout(timer)
    timer = setTimeout(load, 250)
  },
  { deep: true },
)
onBeforeUnmount(() => clearTimeout(timer))
await load()

const menu = computed<PublicMenu | null>(() =>
  saved.value ? { ...saved.value, shop: previewShop(saved.value.shop, props.look) } : null,
)
// A new animation choice, or "Putar ulang", mounts the page again so it plays.
const playKey = computed(() => `${props.look.load_animation}:${props.replay ?? 0}`)
</script>

<template>
  <div
    class="mx-auto w-[375px] max-w-full rounded-[2rem] border-8 border-neutral-800 bg-neutral-800 shadow-xl"
  >
    <div
      class="h-[700px] max-h-[calc(100vh-10rem)] overflow-y-auto rounded-[1.5rem] bg-white"
      data-testid="menu-preview"
    >
      <MenuPage
        v-if="menu"
        :key="playKey"
        :menu="menu"
        :locale="locale === 'en' ? 'en' : 'id'"
        landing-url="https://zurupos.com"
        preview
      />
    </div>
  </div>
</template>

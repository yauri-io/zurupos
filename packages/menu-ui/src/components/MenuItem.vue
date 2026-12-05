<script setup lang="ts">
// One item: name, price, Habis, recommended badge, photo when there is one.
// Without a photo the card simply has no photo slot (SPEC §12.7). An item with
// modifiers (D-098) gets a "Lihat pilihan" button over the whole card that
// opens a bottom sheet with its options and extra prices: a native popover, so
// it works before hydration, and the sheet's text is in the page for search
// engines. The popover covers the whole screen: a dimmed close area behind the
// panel catches taps outside it, so such a tap closes the sheet and can never
// reach the card underneath (D-100). MenuPage slides the panel down before it
// hides. The sheet is rendered once per item (`sheet`); the Rekomendasi copy
// of the card opens the same one.
import { computed, onMounted, ref } from 'vue'
import { formatIdr } from '../format'
import { translate, type Locale } from '../i18n'
import { srcset } from '../images'
import type { PublicItem } from '../types'
import RecommendedIcon from './RecommendedIcon.vue'

const props = withDefaults(
  defineProps<{ item: PublicItem; locale: Locale; badge: boolean; sheet?: boolean; eager?: boolean }>(),
  { sheet: false, eager: false },
)
const broken = ref(false)
const img = ref<HTMLImageElement | null>(null)
// A missing object (e.g. after restoring an old dump) counts as no photo. An
// error before hydration is missed by @error, so check once on mount too.
onMounted(() => {
  if (img.value?.complete && img.value.naturalWidth === 0) broken.value = true
})
const t = (key: Parameters<typeof translate>[1]) => translate(props.locale, key)
const hasOptions = computed(() => props.item.modifiers.length > 0)
const sheetId = computed(() => `zm-m-${props.item.id}`)
const groupNames = computed(() => props.item.modifiers.map((g) => g.name).join(' · '))
</script>

<template>
  <article
    class="zm-item"
    :class="{
      'zm-item--out': item.sold_out,
      'zm-item--photo': item.photo && !broken,
      'zm-item--options': hasOptions,
    }"
  >
    <img
      v-if="item.photo && !broken"
      ref="img"
      class="zm-item-photo"
      :src="item.photo.url_small"
      :srcset="srcset(item.photo)"
      sizes="(min-width: 720px) 240px, 50vw"
      :width="item.photo.width"
      :height="item.photo.height"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      alt=""
      @error="broken = true"
    />
    <div class="zm-item-body">
      <div class="zm-item-line">
        <h3 class="zm-item-name">{{ item.name }}</h3>
        <span class="zm-leader" aria-hidden="true" />
        <data class="zm-price" :value="item.price">{{ formatIdr(item.price) }}</data>
      </div>
      <p v-if="item.sold_out || (badge && item.recommended)" class="zm-item-badges">
        <span v-if="item.sold_out" class="zm-badge zm-badge--out">{{ t('sold_out') }}</span>
        <span
          v-if="badge && item.recommended"
          class="zm-badge zm-badge--rec"
          role="img"
          :aria-label="t('recommended')"
          :title="t('recommended')"
          data-testid="menu-item-recommended"
          ><RecommendedIcon
        /></span>
      </p>
      <button
        v-if="hasOptions"
        type="button"
        class="zm-item-more"
        :popovertarget="sheetId"
        data-testid="menu-item-options"
      >
        <span class="zm-more-label">{{ t('see_options') }}</span>
        <span class="zm-more-groups">{{ groupNames }}</span>
        <span class="zm-more-chevron" aria-hidden="true">›</span>
      </button>
    </div>
    <div
      v-if="hasOptions && sheet"
      :id="sheetId"
      popover="auto"
      class="zm-sheet"
      role="dialog"
      :aria-labelledby="`${sheetId}-title`"
      data-testid="menu-item-sheet"
    >
      <button
        type="button"
        class="zm-sheet-scrim"
        :popovertarget="sheetId"
        popovertargetaction="hide"
        tabindex="-1"
        aria-hidden="true"
        data-zm-close
      />
      <div class="zm-sheet-panel">
        <div class="zm-sheet-head">
          <div>
            <h3 :id="`${sheetId}-title`" class="zm-sheet-title">{{ item.name }}</h3>
            <data class="zm-price" :value="item.price">{{ formatIdr(item.price) }}</data>
          </div>
          <button
            type="button"
            class="zm-sheet-close"
            :popovertarget="sheetId"
            popovertargetaction="hide"
            :aria-label="t('close')"
            :title="t('close')"
            data-zm-close
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2.25"
              stroke-linecap="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <section v-for="g in item.modifiers" :key="g.name" class="zm-sheet-group">
          <h4 class="zm-sheet-group-name">{{ g.name }}</h4>
          <ul>
            <li v-for="o in g.options" :key="o.name" class="zm-sheet-option">
              <span>{{ o.name }}</span>
              <data v-if="o.price_delta > 0" class="zm-price" :value="o.price_delta"
                >+{{ formatIdr(o.price_delta) }}</data
              >
            </li>
          </ul>
        </section>
      </div>
    </div>
  </article>
</template>

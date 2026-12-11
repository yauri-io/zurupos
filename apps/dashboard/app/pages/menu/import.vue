<script setup lang="ts">
// Impor menu (SPEC §20.6): download the template or the current menu, upload a
// filled .xlsx, review the preview, then apply it all at once. Nothing is
// written until Terapkan; the server checks the file again then.
import type { ImportApplied, ImportIssue, ImportPreview } from '~/utils/api-types'
import { ApiFailure } from '~/composables/useApi'

definePageMeta({ permission: 'menu.manage' })
const { t, te, locale } = useI18n()
const { me } = useAuth()
const notify = useNotify()
const post = usePostForm()
const download = useDownload()
useHead({ title: () => t('nav.menu_import') })

const file = ref<File | null>(null)
const preview = ref<ImportPreview | null>(null)
const applied = ref<ImportApplied | null>(null)
const busy = ref<'' | 'template' | 'export' | 'preview' | 'apply'>('')
const fileInput = ref<HTMLInputElement | null>(null)

const MAX_BYTES = 2 * 1024 * 1024

const fetchFile = async (kind: 'template' | 'export') => {
  busy.value = kind
  try {
    await download(
      `/v1/menu-import/${kind}`,
      kind === 'template' ? 'template-menu-zuru.xlsx' : 'menu-zuru.xlsx',
    )
  } catch (err) {
    notify.failed(err)
  } finally {
    busy.value = ''
  }
}

const formOf = (f: File) => {
  const body = new FormData()
  body.append('file', f, f.name)
  return body
}

// Upload problems with the file itself (not its rows) come back as API errors.
const fileProblem = (err: unknown) => {
  if (!(err instanceof ApiFailure)) return null
  if (err.code === 'FILE_TOO_LARGE') return t('menu_import.file.too_large')
  const problem = err.details['problem']
  return typeof problem === 'string' && te(`menu_import.file.${problem}`)
    ? t(`menu_import.file.${problem}`)
    : null
}

const choose = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  input.value = ''
  if (!picked) return
  applied.value = null
  preview.value = null
  file.value = picked
  if (picked.size > MAX_BYTES) {
    notify.failed(null, t('menu_import.file.too_large'))
    return
  }
  busy.value = 'preview'
  try {
    preview.value = await post<ImportPreview>('/v1/menu-import/preview', formOf(picked))
  } catch (err) {
    const problem = fileProblem(err)
    if (problem) notify.failed(null, problem)
    else notify.failed(err)
  } finally {
    busy.value = ''
  }
}

const apply = async () => {
  const current = file.value
  if (!current || !preview.value?.ok || busy.value) return
  busy.value = 'apply'
  try {
    applied.value = await post<ImportApplied>('/v1/menu-import/apply', formOf(current))
    preview.value = null
    file.value = null
    notify.saved(t('menu_import.applied_title'))
  } catch (err) {
    // The shop changed since the preview: show the file's problems as they are now.
    if (err instanceof ApiFailure && err.details['problem'] === 'import_has_errors') {
      preview.value = await post<ImportPreview>('/v1/menu-import/preview', formOf(current)).catch(() => null)
    }
    const problem = fileProblem(err)
    if (problem) notify.failed(null, problem)
    else notify.failed(err)
  } finally {
    busy.value = ''
  }
}

const reset = () => {
  file.value = null
  preview.value = null
  applied.value = null
}

const sheetName = (key: string | null) => (key ? t(`menu_import.sheet.${key}`) : '')
const message = (i: ImportIssue) => {
  const key = `menu_import.code.${i.code}`
  return te(key) ? t(key, i.params) : i.code
}
const where = (i: ImportIssue) =>
  [sheetName(i.sheet), i.row !== null ? t('menu_import.row', { n: i.row }) : '', i.column ?? '']
    .filter(Boolean)
    .join(' · ')

type Entity = ImportPreview['sheets'][number]['entities'][number]
const entityLine = (e: Entity) =>
  [
    e.create > 0 ? t('menu_import.count.create', { n: e.create }) : '',
    e.update > 0 ? t('menu_import.count.update', { n: e.update }) : '',
    e.unchanged > 0 ? t('menu_import.count.unchanged', { n: e.unchanged }) : '',
  ]
    .filter(Boolean)
    .join(' · ') || t('menu_import.count.none')

const tz = computed(() => me.value?.tenant.timezone ?? 'Asia/Jakarta')
const lines = (list: { name: string; qty: string }[] | null) =>
  list && list.length > 0
    ? list.map((l) => `${l.name} ${formatQty(l.qty)}`).join(', ')
    : t('menu_import.no_recipe')
const stockTotal = computed(() => (preview.value?.stock_in ?? []).reduce((n, s) => n + s.total_cost, 0))
</script>

<template>
  <PagePanel :title="t('nav.menu_import')">
    <p class="text-sm text-muted mb-4 max-w-2xl">{{ t('menu_import.intro') }}</p>

    <section class="flex flex-col gap-3 max-w-3xl">
      <h2 class="font-medium">{{ t('menu_import.step1') }}</h2>
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-file-down"
          color="neutral"
          variant="outline"
          :loading="busy === 'template'"
          :label="t('menu_import.download_template')"
          data-testid="import-template"
          @click="fetchFile('template')"
        />
        <UButton
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          :loading="busy === 'export'"
          :label="t('menu_import.download_export')"
          data-testid="import-export"
          @click="fetchFile('export')"
        />
      </div>
      <p class="text-xs text-muted">{{ t('menu_import.step1_hint') }}</p>

      <h2 class="font-medium mt-4">{{ t('menu_import.step2') }}</h2>
      <div class="flex flex-wrap items-center gap-3">
        <UButton
          icon="i-lucide-upload"
          :loading="busy === 'preview'"
          :label="file ? t('menu_import.choose_other') : t('menu_import.choose')"
          @click="fileInput?.click()"
        />
        <input
          ref="fileInput"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          class="sr-only"
          data-testid="import-file"
          @change="choose"
        />
        <span v-if="file" class="text-sm text-muted break-all">{{ file.name }}</span>
      </div>
      <p class="text-xs text-muted">{{ t('menu_import.limits') }}</p>
    </section>

    <UAlert
      v-if="applied"
      class="mt-6 max-w-3xl"
      color="success"
      variant="subtle"
      icon="i-lucide-circle-check"
      :title="t('menu_import.applied_title')"
      :description="t('menu_import.applied_text')"
      data-testid="import-applied"
    >
      <template #actions>
        <UButton to="/menu" color="neutral" variant="outline" size="sm" :label="t('nav.menu')" />
        <UButton color="neutral" variant="ghost" size="sm" :label="t('menu_import.another')" @click="reset" />
      </template>
    </UAlert>

    <div v-if="preview" class="mt-6 flex flex-col gap-5 max-w-3xl" data-testid="import-preview">
      <h2 class="font-medium">{{ t('menu_import.step3') }}</h2>

      <UAlert
        v-if="preview.already_applied_at"
        color="warning"
        variant="subtle"
        icon="i-lucide-copy"
        :title="t('menu_import.already_title')"
        :description="
          t('menu_import.already_text', { when: formatDateTime(preview.already_applied_at, tz, locale) })
        "
        data-testid="import-already"
      />

      <UAlert
        v-if="!preview.ok"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-x"
        :title="t('menu_import.has_errors', { n: preview.errors.length })"
        :description="t('menu_import.has_errors_text')"
      />

      <ul class="divide-y divide-default border border-default rounded-md" data-testid="import-sheets">
        <li v-for="s in preview.sheets" :key="s.sheet" class="p-3 flex flex-col gap-1">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3">
            <span class="font-medium">{{ sheetName(s.sheet) }}</span>
            <span class="text-xs tabular-nums" :class="s.errors > 0 ? 'text-error' : 'text-muted'">
              {{ t('menu_import.rows', { n: s.rows }) }}
              <template v-if="s.errors > 0"> · {{ t('menu_import.error_rows', { n: s.errors }) }}</template>
            </span>
          </div>
          <span v-for="e in s.entities" :key="e.entity" class="text-sm text-muted">
            {{ t(`menu_import.entity.${e.entity}`) }}: {{ entityLine(e) }}
          </span>
        </li>
      </ul>

      <section v-if="preview.errors.length > 0" data-testid="import-errors">
        <h3 class="font-medium text-error mb-2">{{ t('menu_import.errors') }}</h3>
        <ul class="flex flex-col gap-2">
          <li v-for="(i, n) in preview.errors" :key="n" class="text-sm">
            <span class="block text-xs text-muted">{{ where(i) }}</span>
            {{ message(i) }}
          </li>
        </ul>
      </section>

      <section v-if="preview.warnings.length > 0" data-testid="import-warnings">
        <h3 class="font-medium text-warning mb-2">{{ t('menu_import.warnings') }}</h3>
        <ul class="flex flex-col gap-2">
          <li v-for="(i, n) in preview.warnings" :key="n" class="text-sm">
            <span class="block text-xs text-muted">{{ where(i) }}</span>
            {{ message(i) }}
          </li>
        </ul>
      </section>

      <section v-if="preview.recipe_changes.length > 0">
        <h3 class="font-medium mb-2">{{ t('menu_import.recipes') }}</h3>
        <ul class="flex flex-col gap-3">
          <li v-for="r in preview.recipe_changes" :key="r.item" class="text-sm">
            <span class="font-medium">{{ r.item }}</span>
            <span class="block text-muted">{{ t('menu_import.before') }}: {{ lines(r.before) }}</span>
            <span class="block">{{ t('menu_import.after') }}: {{ lines(r.after) }}</span>
          </li>
        </ul>
      </section>

      <section v-if="preview.stock_in.length > 0" data-testid="import-stock">
        <h3 class="font-medium mb-1">{{ t('menu_import.stock_title') }}</h3>
        <p class="text-sm text-muted mb-2">{{ t('menu_import.stock_text') }}</p>
        <ul class="flex flex-col gap-1 text-sm">
          <li v-for="s in preview.stock_in" :key="s.ingredient" class="flex justify-between gap-3">
            <span class="break-all">{{ s.ingredient }} · {{ formatQty(s.qty) }}</span>
            <span class="tabular-nums shrink-0">{{ formatIdr(s.total_cost) }}</span>
          </li>
          <li class="flex justify-between gap-3 font-medium border-t border-default pt-1">
            <span>{{ t('menu_import.stock_total') }}</span>
            <span class="tabular-nums">{{ formatIdr(stockTotal) }}</span>
          </li>
        </ul>
      </section>

      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-check"
          :disabled="!preview.ok"
          :loading="busy === 'apply'"
          :label="t('menu_import.apply')"
          data-testid="import-apply"
          @click="apply"
        />
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="reset" />
      </div>
    </div>
  </PagePanel>
</template>

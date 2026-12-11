import { ApiFailure, type ApiErrorBody } from './useApi'

// Downloads a file from the API (the menu template and export, SPEC §20.6)
// with the session cookie and CSRF header, and saves it under its name.
export const useDownload = () => {
  const config = useRuntimeConfig()
  const { locale } = useNuxtApp().$i18n
  return async (path: string, filename: string): Promise<void> => {
    const res = await fetch(`${config.public.apiBase}${path}`, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'zuru', 'Accept-Language': locale.value },
    })
    if (!res.ok) {
      const error = ((await res.json().catch(() => null)) as ApiErrorBody | null)?.error
      throw new ApiFailure(
        res.status,
        error?.code ?? 'INTERNAL',
        error?.message ?? res.statusText,
        error?.details,
      )
    }
    const url = URL.createObjectURL(await res.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

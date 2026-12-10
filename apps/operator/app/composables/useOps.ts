// The console's one way to call the operator API (same origin, under /op/v1).
// The session is an HttpOnly cookie; unsafe requests carry the CSRF header the
// operator API requires.
export class OpsFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

type ErrorBody = { error?: { code?: string; message?: string; details?: Record<string, unknown> } }

export const ops = async <T>(
  path: string,
  opts: { method?: 'GET' | 'POST'; body?: object; query?: Record<string, string | undefined> } = {},
): Promise<T> => {
  const { $i18n } = useNuxtApp()
  try {
    return await $fetch<T>(`/op/v1${path}`, {
      method: opts.method ?? 'GET',
      ...(opts.body ? { body: opts.body } : {}),
      ...(opts.query ? { query: opts.query } : {}),
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'zuru-ops', 'Accept-Language': $i18n.locale.value },
    })
  } catch (err) {
    const res = (err as { response?: { status: number; _data?: ErrorBody } }).response
    if (!res) throw err
    const e = res._data?.error
    throw new OpsFailure(
      res.status,
      e?.code ?? 'INTERNAL',
      e?.message ?? String(res.status),
      e?.details ?? {},
    )
  }
}

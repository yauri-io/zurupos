// Toasts for actions. The operator API's errors carry a localised message; a
// known `problem`/`reason` gets the console's own text.
export const useNotify = () => {
  const toast = useToast()
  const { t, te } = useI18n()
  return {
    done: (title = t('common.done')) => toast.add({ title, color: 'success', icon: 'i-lucide-check' }),
    failed: (err: unknown) => {
      const details = err instanceof OpsFailure ? err.details : {}
      const problem = details['problem'] ?? details['reason']
      const key = typeof problem === 'string' ? `problems.${problem}` : ''
      const description =
        key && te(key) ? t(key) : err instanceof OpsFailure ? err.message : t('common.unexpected_error')
      toast.add({ title: t('common.failed'), description, color: 'error', icon: 'i-lucide-circle-alert' })
    },
  }
}

// Runs an action and toasts the outcome; returns whether it succeeded.
export const useAction = () => {
  const notify = useNotify()
  return async (fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
    try {
      await fn()
      notify.done(success)
      return true
    } catch (err) {
      notify.failed(err)
      return false
    }
  }
}

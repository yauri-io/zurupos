// The signed-in operator, loaded once and cleared at sign-out.
export type Operator = { email: string }

export const useSession = () => {
  const me = useState<Operator | null>('operator', () => null)
  const loaded = useState('operator-loaded', () => false)
  const load = async (force = false) => {
    if (loaded.value && !force) return me.value
    try {
      me.value = await ops<Operator>('/auth/me')
    } catch (err) {
      if (!(err instanceof OpsFailure) || err.status !== 401) throw err
      me.value = null
    }
    loaded.value = true
    return me.value
  }
  const logout = async () => {
    await ops('/auth/logout', { method: 'POST' }).catch(() => undefined)
    me.value = null
    await navigateTo('/login')
  }
  return { me, load, logout }
}

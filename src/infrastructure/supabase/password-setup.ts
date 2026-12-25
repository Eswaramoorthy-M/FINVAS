import { AccessError } from '@/features/auth/domain/access'
import type { PasswordSetup } from '@/features/auth/application/ports'
import { connect } from './connection'

// Supabase's built-in emails return a session fragment, usually at the site root.
// Keep that session isolated from the regular workspace and out of browser storage.
export async function preparePasswordSetup(
  url: string,
  key: string,
): Promise<PasswordSetup | undefined> {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.has('access_token') && !params.has('refresh_token') && !params.has('error')) return
  const purpose = params.get('type')
  const path = purpose === 'invite' ? '/accept-invite' : '/reset-password'
  const allowed = location.pathname === '/' || location.pathname === path
  history.replaceState(null, '', path)
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  if (
    !allowed ||
    (purpose !== 'invite' && purpose !== 'recovery') ||
    params.has('error') ||
    !access_token ||
    !refresh_token
  )
    return
  const { auth } = connect(url, key, true)
  try {
    const { data, error } = await auth.setSession({ access_token, refresh_token })
    const email = data.user?.email
    if (error || !data.session || !email) return
    return {
      purpose,
      email,
      async submit(password) {
        const result = await auth.updateUser({ password })
        if (result.error)
          throw new AccessError(result.error.status === 422 ? 'weakPassword' : 'invalidLink')
        await auth.signOut({ scope: 'local' })
      },
    }
  } catch {
    // Malformed or expired link. The password page displays its invalid-link state.
    return
  }
}

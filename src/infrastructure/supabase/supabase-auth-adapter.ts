import type { AuthPort } from '@/features/auth/application/ports'
import type { Credentials, LinkPurpose } from '@/features/auth/domain/access'
import { AccessError } from '@/features/auth/domain/access'
import { STORAGE_KEY, type Client } from './connection'
import { z } from 'zod'

const profile = z.object({
  id: z.uuid(),
  display_name: z.string(),
  language: z.string().nullable(),
})
export class SupabaseAuthAdapter implements AuthPort {
  constructor(private db: Client) {}
  private async identity(claim = false) {
    if (claim) {
      const { error } = await this.db.rpc('claim_invitations')
      if (error) throw new AccessError('unavailable')
    }
    const { data, error } = await this.db
      .from('profiles')
      .select('id,display_name,language')
      .maybeSingle()
    if (error) throw new AccessError('unavailable')
    if (!data) throw new AccessError('inactive')
    const row = profile.parse(data)
    return { id: row.id, name: row.display_name, language: row.language }
  }
  async signIn(input: Credentials) {
    const { error } = await this.db.auth.signInWithPassword(input)
    if (error)
      throw new AccessError(
        error.status === 429
          ? 'tryLater'
          : error.status === 400
            ? 'invalidCredentials'
            : 'unavailable',
      )
    return this.identity(true)
  }
  async restore() {
    const { data, error } = await this.db.auth.getSession()
    if (error) throw new AccessError('unavailable')
    if (!data.session) return null
    return this.identity()
  }
  async signOut() {
    try {
      const { error } = await this.db.auth.signOut({ scope: 'local' })
      if (error) throw new AccessError('unavailable')
    } finally {
      // A failed revocation must not restore the previous operator on refresh.
      sessionStorage.removeItem(STORAGE_KEY)
      sessionStorage.removeItem(STORAGE_KEY + '-user')
      sessionStorage.removeItem(STORAGE_KEY + '-code-verifier')
    }
  }
  async requestRecovery(email: string) {
    const { error } = await this.db.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/reset-password',
    })
    if (error) throw new AccessError(error.status === 429 ? 'tryLater' : 'unavailable')
  }
  async setPassword(type: LinkPurpose, token: string, password: string) {
    if (!token) throw new AccessError('invalidLink')
    const { data, error } = await this.db.auth.verifyOtp({ token_hash: token, type })
    if (error || !data.session) throw new AccessError('invalidLink')
    try {
      const result = await this.db.auth.updateUser({ password })
      if (result.error)
        throw new AccessError(result.error.status === 422 ? 'weakPassword' : 'unavailable')
    } finally {
      await this.signOut()
    }
  }
  onChange(listener: () => void) {
    const { data } = this.db.auth.onAuthStateChange((event) => {
      if (
        event === 'SIGNED_OUT' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'SIGNED_IN' ||
        event === 'USER_UPDATED'
      )
        listener()
    })
    return () => data.subscription.unsubscribe()
  }
}

import { AccessError, ROLES } from '@/features/auth/domain/access'
import type { Credentials, Identity, Workspace } from '@/features/auth/domain/access'
import type { Ports } from '@/features/auth/application/ports'
const a = { role: ROLES.owner, name: 'Kaveri Finance', tenantId: 'a' }
const b = { role: ROLES.owner, name: 'Nilgiri Finance', tenantId: 'b' }
const available: Record<string, Workspace[]> = {
  owner: [a],
  collector: [{ ...a, role: ROLES.collector }],
  multi: [a, b],
  suspended: [],
  platform: [{ role: ROLES.platform, name: 'FinVas', tenantId: null }],
}
export function memory(): Ports {
  let user: Identity | null = null
  return {
    auth: {
      async signIn({ email, password }: Credentials) {
        const id = email.split('@')[0] ?? ''
        if (password !== 'test-pass' || !Object.hasOwn(available, id))
          throw new AccessError('invalidCredentials')
        user = { id, name: id, language: null }
        return user
      },
      async signOut() {
        user = null
      },
      async restore() {
        return user
      },
      async requestRecovery() {},
      async setPassword(_type, token) {
        if (token !== 'valid') throw new AccessError('invalidLink')
      },
      onChange() {
        return () => {}
      },
    },
    access: {
      async listWorkspaces() {
        return user ? (available[user.id] ?? []) : []
      },
      async listRecords(scope, page, limit, search) {
        if (!user || !available[user.id]?.includes(scope)) throw new AccessError('inactive')
        const names =
          scope.role === ROLES.platform
            ? [a.name, b.name]
            : scope.tenantId === 'b'
              ? ['Chitra S']
              : scope.role === ROLES.collector
                ? ['Anu K']
                : ['Anu K', 'Bala D']
        const items = names
          .map((name, i) => ({
            name,
            id: String(i),
            code: scope.tenantId ? 'C' + i : null,
            active: true,
          }))
          .filter((x) => x.name.includes(search))
        return { items: items.slice(page * limit, (page + 1) * limit), total: items.length }
      },
      async saveLanguage(lng) {
        if (user) user.language = lng
      },
    },
  }
}

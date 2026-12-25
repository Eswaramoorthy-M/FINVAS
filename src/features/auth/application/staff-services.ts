import { AccessError, ROLES, workspaceKey } from '../domain/access'
import type { Credentials, Identity, Workspace } from '../domain/access'
import type { Ports } from './ports'
import { createCompany } from '@/features/tenants/application/create-company'

export type Session = { user: Identity; workspaces: Workspace[] }
export const PAGE_SIZE = 10
export function createStaffServices({ auth, access, companies }: Ports) {
  async function resolve(user: Identity | null): Promise<Session | null> {
    if (!user) return null
    const workspaces = await access.listWorkspaces()
    if (!workspaces.length) throw new AccessError('inactive')
    return { user, workspaces }
  }
  return {
    async signIn(input: Credentials) {
      return resolve(await auth.signIn({ ...input, email: input.email.trim() }))
    },
    async restore() {
      return resolve(await auth.restore())
    },
    signOut: () => auth.signOut(),
    createCompany: companies
      ? (session: Session, name: string) => createCompany(companies, session.workspaces, name)
      : undefined,
    requestRecovery: (email: string) => auth.requestRecovery(email.trim()),
    setPassword: (...args: Parameters<typeof auth.setPassword>) => auth.setPassword(...args),
    onChange: (listener: () => void) => auth.onChange(listener),
    saveLanguage: (language: string, profileId: string) => access.saveLanguage(language, profileId),
    async records(session: Session, key: string, page: number, search: string) {
      const scope = session.workspaces.find((w) => workspaceKey(w) === key)
      if (!scope || (scope.role !== ROLES.platform && !scope.tenantId))
        throw new AccessError('inactive')
      return access.listRecords(scope, page, PAGE_SIZE, search.trim())
    },
  }
}
export type StaffServices = ReturnType<typeof createStaffServices>

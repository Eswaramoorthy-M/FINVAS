import { AccessError, ROLES } from '@/features/auth/domain/access'
import type { Workspace } from '@/features/auth/domain/access'
import type { Ports } from '@/features/auth/application/ports'

export const tenants = ['Kaveri Finance', 'Nilgiri Finance', 'Vaigai Credit']
export const customers = [
  'Ananya Krishnan',
  'Bala Murugan',
  'Chitra Devi',
  'Deepak Raj',
  'Farah Ali',
  'Geetha Raman',
  'Hari Prasad',
  'Indira Kumar',
  'Janani Ravi',
  'Karthik Anand',
  'Lakshmi Nair',
  'Meena Shankar',
]
const staff = [
  { id: 'global', name: 'Arun Kumar', role: ROLES.platform },
  { id: 'tenant', name: 'Priya Nair', role: ROLES.owner },
  { id: 'collector', name: 'Ravi Raj', role: ROLES.collector },
]
export const demoAccounts = staff.map(({ id, role }) => ({
  role,
  email: id + '@example.test',
  password: 'FinVasDemo1!',
}))

const key = 'finvas.demo.staff'
export function localDemo(storage: Storage): Ports {
  const active = () => staff.find((person) => person.id === storage.getItem(key))
  function identity() {
    const current = active()
    if (!current) return null
    return { id: current.id, name: current.name, language: storage.getItem(key + '.' + current.id) }
  }
  function workspace(): Workspace {
    const person = active()
    if (!person) throw new AccessError('inactive')
    return person.role === ROLES.platform
      ? { role: person.role, tenantId: null, name: 'FinVas' }
      : { role: person.role, tenantId: 'kaveri', name: tenants[0]! }
  }
  return {
    auth: {
      async signIn({ email, password }) {
        const account = demoAccounts.find(
          (a) => a.email === email.toLowerCase() && a.password === password,
        )
        const person = staff.find((p) => p.role === account?.role)
        if (!person) throw new AccessError('invalidCredentials')
        storage.setItem(key, person.id)
        return identity()!
      },
      async restore() {
        return identity()
      },
      async signOut() {
        storage.removeItem(key)
      },
      onChange() {
        return () => {}
      },
      async requestRecovery() {
        throw new AccessError('unavailable')
      },
      async setPassword() {
        throw new AccessError('invalidLink')
      },
    },
    access: {
      async listWorkspaces() {
        return active() ? [workspace()] : []
      },
      async listRecords(scope, page, limit, search) {
        const current = workspace()
        if (scope.role !== current.role || scope.tenantId !== current.tenantId)
          throw new AccessError('inactive')
        const isGlobal = current.role === ROLES.platform
        const rows = (isGlobal ? tenants : customers)
          .map((name, i) => ({
            id: String(i + 1),
            name,
            code: isGlobal ? null : 'KV-' + (1001 + i),
            active: !isGlobal || i !== 2,
          }))
          .filter((_, i) => current.role !== ROLES.collector || i % 3 === 0)
          .filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
        return { items: rows.slice(page * limit, (page + 1) * limit), total: rows.length }
      },
      async saveLanguage(language, profileId) {
        if (active()?.id !== profileId) throw new AccessError('inactive')
        storage.setItem(key + '.' + profileId, language)
      },
    },
  }
}

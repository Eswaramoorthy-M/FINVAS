import type { AccessPort } from '@/features/auth/application/ports'
import { AccessError, ROLES } from '@/features/auth/domain/access'
import type { Workspace } from '@/features/auth/domain/access'
import type { Client } from './connection'
import { z } from 'zod'

const company = z.object({ id: z.uuid(), name: z.string(), is_active: z.boolean() })
const membership = z.object({ role: z.enum([ROLES.owner, ROLES.collector]), tenants: company })
const borrower = z.object({ id: z.uuid(), customer_code: z.string(), full_name: z.string() })

export class SupabaseAccessAdapter implements AccessPort {
  constructor(private db: Client) {}
  async listWorkspaces(): Promise<Workspace[]> {
    const [owner, members] = await Promise.all([
      this.db.from('platform_roles').select('role').eq('role', ROLES.platform).maybeSingle(),
      this.db
        .from('tenant_memberships')
        .select('role,tenants!inner(id,name,is_active)')
        .order('tenant_id'),
    ])
    if (owner.error || members.error) throw new AccessError('unavailable')
    if (owner.data) return [{ role: ROLES.platform, tenantId: null, name: 'FinVas' }]
    return z
      .array(membership)
      .parse(members.data)
      .filter((m) => m.tenants.is_active)
      .map((m) => ({ role: m.role, tenantId: m.tenants.id, name: m.tenants.name }))
  }
  async listRecords(scope: Workspace, page: number, limit: number, search: string) {
    const low = page * limit
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%'
    if (scope.role === ROLES.platform) {
      const result = await this.db
        .from('tenants')
        .select('id,name,is_active', { count: 'exact' })
        .ilike('name', pattern)
        .order('name')
        .order('id')
        .range(low, low + limit - 1)
      if (result.error) throw new AccessError('unavailable')
      return {
        items: z
          .array(company)
          .parse(result.data)
          .map((c) => ({ id: c.id, name: c.name, active: c.is_active, code: null })),
        total: result.count ?? 0,
      }
    }
    if (!scope.tenantId) throw new AccessError('inactive')
    const result = await this.db
      .from('customers')
      .select('id,full_name,customer_code', { count: 'exact' })
      .eq('tenant_id', scope.tenantId)
      .ilike('full_name', pattern)
      .order('full_name')
      .order('id')
      .range(low, low + limit - 1)
    if (result.error) throw new AccessError('unavailable')
    return {
      items: z
        .array(borrower)
        .parse(result.data)
        .map((row) => ({ id: row.id, name: row.full_name, code: row.customer_code, active: true })),
      total: result.count ?? 0,
    }
  }
  async saveLanguage(language: string, profileId: string) {
    const { error } = await this.db
      .from('profiles')
      .update({ language })
      .eq('id', profileId)
      .select('id')
      .single()
    if (error) throw new AccessError('unavailable')
  }
}

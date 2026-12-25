import { AccessError, ROLES } from '@/features/auth/domain/access'
import type { Workspace } from '@/features/auth/domain/access'

export interface CompanyPort {
  createCompany(name: string): Promise<void>
}

export async function createCompany(port: CompanyPort, workspaces: Workspace[], input: string) {
  if (!workspaces.some((w) => w.role === ROLES.platform && w.tenantId === null)) {
    throw new AccessError('inactive')
  }
  const name = input.trim()
  if (!name || name.length > 150) throw new AccessError('unavailable')
  await port.createCompany(name)
}

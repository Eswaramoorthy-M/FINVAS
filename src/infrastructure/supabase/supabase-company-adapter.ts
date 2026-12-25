import type { CompanyPort } from '@/features/tenants/application/create-company'
import { AccessError } from '@/features/auth/domain/access'
import type { Client } from './connection'

export class SupabaseCompanyAdapter implements CompanyPort {
  constructor(private db: Client) {}

  async createCompany(name: string) {
    const { error } = await this.db.from('tenants').insert({ name })
    if (error) throw new AccessError('unavailable')
  }
}

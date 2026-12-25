import type { Credentials, Identity, LinkPurpose, RecordItem, Workspace } from '../domain/access'
import type { CompanyPort } from '@/features/tenants/application/create-company'

export interface PasswordSetup {
  purpose: LinkPurpose
  email: string
  submit(password: string): Promise<void>
}
export interface AuthPort {
  signIn(credentials: Credentials): Promise<Identity>
  restore(): Promise<Identity | null>
  signOut(): Promise<void>
  requestRecovery(email: string): Promise<void>
  setPassword(purpose: LinkPurpose, token: string, password: string): Promise<void>
  onChange(listener: () => void): () => void
}
export interface AccessPort {
  listWorkspaces(): Promise<Workspace[]>
  listRecords(
    scope: Workspace,
    page: number,
    limit: number,
    search: string,
  ): Promise<{ items: RecordItem[]; total: number }>
  saveLanguage(language: string, profileId: string): Promise<void>
}
export type Ports = { auth: AuthPort; access: AccessPort; companies?: CompanyPort }

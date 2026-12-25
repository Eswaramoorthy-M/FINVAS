export const ROLES = {
  platform: 'platform_owner',
  owner: 'tenant_owner',
  collector: 'collection_admin',
} as const
export type Role = (typeof ROLES)[keyof typeof ROLES]
export type Identity = { id: string; name: string; language: string | null }
export type Workspace = { role: Role; tenantId: string | null; name: string }
export type RecordItem = { id: string; name: string; code: string | null; active: boolean }
export type Credentials = { email: string; password: string }
export type LinkPurpose = 'invite' | 'recovery'
export type ErrorCode =
  | 'invalidCredentials'
  | 'unavailable'
  | 'inactive'
  | 'invalidLink'
  | 'weakPassword'
  | 'setup'
  | 'tryLater'
export class AccessError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code)
  }
}
export function errorCode(error: unknown): ErrorCode {
  return error instanceof AccessError ? error.code : 'unavailable'
}
export function workspaceKey(w: Workspace) {
  return w.tenantId ?? ROLES.platform
}

import { createContext, useContext } from 'react'
import type { Book, Position, Company } from '../domain/book'
import type { Role } from '@/features/auth/domain/access'
import type { Command, InvitationIssue, WorkspacePort } from '../application/workspace-port'
export type Popup = { kind: string; id?: string; issue?: InvitationIssue }
export type WorkspaceContext = {
  data: Book
  day: string
  role: Role
  platform: boolean
  owner: boolean
  collector: boolean
  actor: string
  agent: string
  company: Company
  positions: Position[]
  path: string
  popup: Popup | null
  open: (kind: string, id?: string) => void
  close: () => void
  go: (path: string) => void
  change: (
    action: string,
    detail: string,
    mutate: (book: Book) => void,
    command: Command,
  ) => boolean
  remote?: WorkspacePort
  saving: boolean
  saveError: string
  saveLanguage: (language: string) => void
  reset: () => void
  notice: (message: string) => void
  person: (id: string) => string
}
export const Workspace = createContext<WorkspaceContext | null>(null)
export function useDesk() {
  const ctx = useContext(Workspace)
  if (!ctx) throw new Error('Missing preview')
  return ctx
}

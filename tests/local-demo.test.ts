// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { demoAccounts, localDemo } from '@/infrastructure/demo/local-demo'
import { createStaffServices } from '@/features/auth/application/staff-services'
import { ROLES, workspaceKey } from '@/features/auth/domain/access'

afterEach(() => sessionStorage.clear())
test.each(demoAccounts)('$role only sees the correct fictional directory', async (account) => {
  const app = createStaffServices(localDemo(sessionStorage))
  const session = await app.signIn(account)
  expect(session?.workspaces).toHaveLength(1)
  const scope = session!.workspaces[0]!
  expect(scope.role).toBe(account.role)
  const { total } = await app.records(session!, workspaceKey(scope), 0, '')
  expect(total).toBe({ [ROLES.platform]: 3, [ROLES.owner]: 12, [ROLES.collector]: 4 }[account.role])
  const restored = createStaffServices(localDemo(sessionStorage))
  expect(await restored.restore()).toEqual(session)
  await restored.signOut()
  expect(await app.restore()).toBeNull()
})
test('rejects unknown accounts, incorrect passwords and mismatched roles', async () => {
  const ports = localDemo(sessionStorage)
  const account = demoAccounts[0]!
  await expect(ports.auth.signIn({ ...account, email: 'other@example.test' })).rejects.toThrow(
    'invalidCredentials',
  )
  await expect(ports.auth.signIn({ ...account, password: 'no' })).rejects.toThrow(
    'invalidCredentials',
  )
  await ports.auth.signIn(account)
  await expect(
    ports.access.listRecords({ role: ROLES.owner, tenantId: 'kaveri', name: 'Kaveri' }, 0, 10, ''),
  ).rejects.toThrow('inactive')
})

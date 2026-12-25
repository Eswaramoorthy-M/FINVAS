// @vitest-environment jsdom
import { describe, test, expect } from 'vitest'
import { sdkFixture } from './sdk-fixture'
import { createStaffServices } from '@/features/auth/application/staff-services'
import { AccessError } from '@/features/auth/domain/access'
import { memory } from './memory'
import type { Ports } from '@/features/auth/application/ports'

function contract(name: string, factory: () => Ports) {
  describe(name, () => {
    const login = (id: string) => ({ email: id + '@example.test', password: 'test-pass' })
    test('rejects invalid credentials', async () => {
      const services = createStaffServices(factory())
      await expect(services.signIn(login('unknown'))).rejects.toThrow(
        new AccessError('invalidCredentials'),
      )
    })
    test('inactive account has no workspace', async () => {
      await expect(createStaffServices(factory()).signIn(login('suspended'))).rejects.toThrow(
        new AccessError('inactive'),
      )
    })
    test('restores and clears the session', async () => {
      const services = createStaffServices(factory())
      const s = await services.signIn(login('owner'))
      expect(await services.restore()).toEqual(s)
      await expect(services.records(s!, 'b', 0, '')).rejects.toThrow(new AccessError('inactive'))
      await services.signOut()
      expect(await services.restore()).toBeNull()
    })
    test.each([
      ['owner', 'a', 2],
      ['collector', 'a', 1],
      ['platform', 'platform_owner', 2],
      ['multi', 'b', 1],
    ] as const)('scopes records for %s', async (id, key, count) => {
      const services = createStaffServices(factory())
      const s = await services.signIn(login(id))
      const workspace = s!.workspaces[key === 'b' ? 1 : 0]!
      expect((await services.records(s!, workspace.tenantId ?? workspace.role, 0, '')).total).toBe(
        count,
      )
    })
  })
}
contract('in-memory staff workflows', memory)
contract('Supabase adapters with a local transport', sdkFixture)

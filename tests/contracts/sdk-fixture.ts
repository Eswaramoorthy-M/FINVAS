import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/infrastructure/supabase/database.types'
import { SupabaseAuthAdapter } from '@/infrastructure/supabase/supabase-auth-adapter'
import { SupabaseAccessAdapter } from '@/infrastructure/supabase/supabase-access-adapter'
import type { Ports } from '@/features/auth/application/ports'

// A local transport for the real SDK. Never dispatch network requests from contract tests.
export function sdkFixture(): Ports {
  let current = ''
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const companies = ['Kaveri Finance', 'Nilgiri Finance'].map((name, i) => ({
    name,
    id: id(i + 1),
    is_active: true,
  }))
  const local: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const endpoint = url.pathname.split('/').pop()
    if (endpoint === 'token') {
      const { email } = await request.json()
      current = email.split('@')[0]
      if (current === 'unknown')
        return Response.json({ message: 'Invalid credentials' }, { status: 400 })
      return Response.json({
        user: { id: id(9), email },
        access_token: 'test',
        refresh_token: 'test',
        expires_in: 3600,
        token_type: 'bearer',
      })
    }
    if (endpoint === 'logout') return Response.json({})
    if (endpoint === 'claim_invitations') return Response.json(0)
    if (endpoint === 'profiles')
      return Response.json([{ id: id(8), display_name: current, language: null }])
    if (endpoint === 'platform_roles')
      return Response.json(current === 'platform' ? [{ role: 'platform_owner' }] : [])
    if (endpoint === 'tenant_memberships')
      return Response.json(
        ['platform', 'suspended'].includes(current)
          ? []
          : companies.slice(0, current === 'multi' ? 2 : 1).map((tenants) => ({
              tenants,
              role: current === 'collector' ? 'collection_admin' : 'tenant_owner',
            })),
      )
    if (endpoint === 'tenants')
      return Response.json(companies, { headers: { 'content-range': '0-1/2' } })
    if (endpoint === 'customers') {
      const names =
        url.searchParams.get('tenant_id') === 'eq.' + id(2)
          ? ['Chitra S']
          : current === 'collector'
            ? ['Anu K']
            : ['Anu K', 'Bala D']
      return Response.json(
        names.map((full_name, n) => ({ id: id(10 + n), customer_code: 'C' + n, full_name })),
        { headers: { 'content-range': '0-' + (names.length - 1) + '/' + names.length } },
      )
    }
    throw new Error('Unexpected SDK endpoint')
  }
  const client = createClient<Database>('https://fixture.invalid', 'sb_publishable_test', {
    global: { fetch: local },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { auth: new SupabaseAuthAdapter(client), access: new SupabaseAccessAdapter(client) }
}

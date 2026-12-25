import { createStaffServices } from '@/features/auth/application/staff-services'
import { AccessError } from '@/features/auth/domain/access'
import { connect } from '@/infrastructure/supabase/connection'
import { preparePasswordSetup } from '@/infrastructure/supabase/password-setup'
import { SupabaseAuthAdapter } from '@/infrastructure/supabase/supabase-auth-adapter'
import { SupabaseAccessAdapter } from '@/infrastructure/supabase/supabase-access-adapter'
import { SupabaseWorkspaceAdapter } from '@/infrastructure/supabase/supabase-workspace-adapter'

export async function createAppServices() {
  if (
    import.meta.env.DEV &&
    import.meta.env.VITE_LOCAL_DEMO === 'true' &&
    !import.meta.env.VITE_SUPABASE_URL &&
    !import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  ) {
    const { localDemo, demoAccounts } = await import('@/infrastructure/demo/local-demo')
    const { previewStore } = await import('@/infrastructure/demo/preview-store')
    return {
      services: createStaffServices(localDemo(window.sessionStorage)),
      demoAccounts,
      preview: previewStore(window.sessionStorage),
    }
  }
  try {
    const db = connect(
      import.meta.env.VITE_SUPABASE_URL,
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    )
    return {
      passwordSetup: await preparePasswordSetup(
        import.meta.env.VITE_SUPABASE_URL,
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      ),
      operations: new SupabaseWorkspaceAdapter(db),
      services: createStaffServices({
        auth: new SupabaseAuthAdapter(db),
        access: new SupabaseAccessAdapter(db),
      }),
    }
  } catch (error) {
    if (error instanceof AccessError && error.code === 'setup') return { services: null }
    throw error
  }
}

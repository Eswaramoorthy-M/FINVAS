import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { AccessError } from '@/features/auth/domain/access'
import type { Database } from './database.types'

export const STORAGE_KEY = 'finvas.session'

const settings = z.object({
  url: z.url().refine((v) => /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(v)),
  key: z.string().regex(/^sb_publishable_[\w-]+$/),
})
export function connect(url: unknown, key: unknown, transient = false) {
  const config = settings.safeParse({ url, key })
  if (!config.success) throw new AccessError('setup')
  return createClient<Database>(config.data.url, config.data.key, {
    auth: {
      persistSession: !transient,
      autoRefreshToken: !transient,
      detectSessionInUrl: false,
      storageKey: transient ? STORAGE_KEY + '.link' : STORAGE_KEY,
      storage: transient ? undefined : window.sessionStorage,
    },
  })
}
export type Client = ReturnType<typeof connect>

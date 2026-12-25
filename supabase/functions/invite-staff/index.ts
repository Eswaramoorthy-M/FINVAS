// This function authenticates with Auth itself, including asymmetric JWTs.
// Only the private invitation record can supply the recipient.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Cache-Control': 'no-store',
}
const reply = (delivery: string, status: number) => Response.json({ delivery }, { status, headers })
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers })
  if (request.method !== 'POST') return reply('invalid', 405)
  const auth = request.headers.get('Authorization')
  if (!auth?.startsWith('Bearer ')) return reply('unauthorized', 401)
  const base = Deno.env.get('SUPABASE_URL')!
  const caller = {
    Authorization: auth,
    apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
    'Content-Type': 'application/json',
  }
  try {
    const identity = await fetch(base + '/auth/v1/user', { headers: caller })
    if (!identity.ok || !(await identity.json()).id) return reply('unauthorized', 401)
    const { ticket } = await request.json()
    if (
      typeof ticket !== 'string' ||
      !/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(ticket)
    )
      return reply('invalid', 400)
    const permission = await fetch(base + '/rest/v1/rpc/invitation_address', {
      method: 'POST',
      headers: caller,
      body: JSON.stringify({ ticket }),
    })
    if (!permission.ok) return reply('denied', 403)
    const email = await permission.json()
    if (typeof email !== 'string' || !email.includes('@')) return reply('denied', 403)
    const serverKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const sent = await fetch(base + '/auth/v1/invite', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + serverKey,
        apikey: serverKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email }),
    })
    if (sent.ok) return reply('sent', 200)
    const failure = await sent.json()
    if (['email_exists', 'user_already_exists'].includes(failure.error_code ?? failure.code))
      return reply('existing', 200)
    return reply('pending', sent.status === 429 ? 429 : 502)
  } catch {
    return reply('pending', 502)
  }
})

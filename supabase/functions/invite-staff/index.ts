// This function authenticates with Auth itself, including asymmetric JWTs.
// Only the private invitation record can supply the recipient.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Cache-Control': 'no-store',
}
const reply = (delivery: string, status: number, reason?: string) =>
  Response.json({ delivery, reason }, { status, headers })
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
    // Only forward known failure categories. Provider messages may contain addresses or secrets.
    if (sent.status === 429) return reply('pending', 429, 'rate_limited')
    const failure = await sent.json().catch(() => null)
    const code = failure?.error_code ?? failure?.code
    if (['email_exists', 'user_already_exists'].includes(code)) return reply('existing', 200)
    if (code === 'over_email_send_rate_limit') return reply('pending', 429, 'rate_limited')
    if (code === 'email_address_not_authorized') return reply('pending', 422, 'restricted')
    if (code === 'email_address_invalid') return reply('pending', 422, 'invalid_email')
    return reply('pending', 502, 'provider')
  } catch {
    return reply('pending', 502)
  }
})

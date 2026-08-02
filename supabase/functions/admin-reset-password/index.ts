import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  try {
    // --- AuthN: require a valid JWT ---
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ error: 'Unauthorized' }, 401)
    }
    const token = authHeader.replace('Bearer ', '')

    const supabaseAuth = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: userData, error: userError } = await supabaseAuth.auth.getUser(token)
    if (userError || !userData?.user) {
      return json({ error: 'Unauthorized' }, 401)
    }

    // --- AuthZ: caller must be an admin ---
    const { data: isAdmin, error: roleError } = await supabaseAuth.rpc('has_role', {
      _user_id: userData.user.id,
      _role: 'admin',
    })
    if (roleError || isAdmin !== true) {
      return json({ error: 'Forbidden' }, 403)
    }

    // --- Input validation ---
    let body: any
    try {
      body = await req.json()
    } catch {
      return json({ error: 'Invalid JSON body' }, 400)
    }

    const user_id = typeof body?.user_id === 'string' ? body.user_id.trim() : ''
    const new_password = typeof body?.new_password === 'string' ? body.new_password : ''

    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRe.test(user_id)) {
      return json({ error: 'user_id must be a valid UUID' }, 400)
    }
    if (new_password.length < 8 || new_password.length > 72) {
      return json({ error: 'Password must be between 8 and 72 characters' }, 400)
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, {
      password: new_password,
    })

    if (error) {
      console.error('admin-reset-password failed:', error.message)
      return json({ error: 'Could not reset password' }, 400)
    }

    return json({ success: true }, 200)
  } catch (error) {
    console.error('admin-reset-password unexpected error:', error)
    return json({ error: 'Internal server error' }, 500)
  }
})

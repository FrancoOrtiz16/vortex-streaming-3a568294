// Envía por Gmail (cuenta personal del admin) avisos de vencimiento:
// 3 días antes, el mismo día y 1 día después. Se ejecuta a diario por cron.
// La tabla expiry_email_log evita enviar el mismo aviso dos veces el mismo día.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

declare const Deno: any;

const GATEWAY_URL = 'https://connector-gateway.lovable.dev/google_mail/gmail/v1';

const b64 = (s: string) =>
  btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''));
const header = (v: string) => (/^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${b64(v)}?=`);

function rawEmail(to: string, subject: string, html: string) {
  const msg = [
    `To: ${to}`,
    `From: ${header('Vortex Streaming')} <me>`,
    `Subject: ${header(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html,
  ].join('\r\n');
  return b64(msg).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// Fecha "hoy" en hora Venezuela (UTC-4)
function vetToday(): string {
  return new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
}
function addDays(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
function vetDate(ts: string) {
  return new Date(new Date(ts).getTime() - 4 * 3600 * 1000).toISOString().slice(0, 10);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  try {
    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    const GMAIL_KEY = Deno.env.get('GOOGLE_MAIL_API_KEY');
    if (!LOVABLE_API_KEY || !GMAIL_KEY) return json({ error: 'Gmail no configurado' }, 500);

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const today = vetToday();
    const targets: Record<string, string> = {
      [addDays(today, 3)]: 'in3',
      [today]: 'today',
      [addDays(today, -1)]: 'expired',
    };

    const from = new Date(addDays(today, -1) + 'T04:00:00Z').toISOString();
    const to = new Date(addDays(today, 4) + 'T04:00:00Z').toISOString();
    const { data: subs, error } = await supabase
      .from('subscriptions')
      .select('id, user_id, service_name, next_renewal, status')
      .in('status', ['active', 'expired'])
      .gte('next_renewal', from)
      .lt('next_renewal', to);
    if (error) return json({ error: error.message }, 500);

    const userIds = [...new Set((subs ?? []).map((s: any) => s.user_id))];
    const { data: profiles } = userIds.length
      ? await supabase.from('profiles').select('user_id, email, display_name').in('user_id', userIds)
      : { data: [] as any[] };
    const pmap = new Map((profiles ?? []).map((p: any) => [p.user_id, p]));

    let sent = 0, skipped = 0;
    const failures: unknown[] = [];
    for (const s of subs ?? []) {
      const kind = targets[vetDate(s.next_renewal)];
      const p: any = pmap.get(s.user_id);
      if (!kind || !p?.email) { skipped++; continue; }

      const { error: logErr } = await supabase
        .from('expiry_email_log')
        .insert({ subscription_id: s.id, kind, sent_on: today });
      if (logErr) { skipped++; continue; } // ya enviado hoy

      const name = esc(p.display_name || 'cliente');
      const svc = esc(s.service_name || 'tu servicio');
      const fecha = new Date(s.next_renewal).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' });
      const subject =
        kind === 'in3' ? `Tu ${s.service_name} vence en 3 días`
        : kind === 'today' ? `Tu ${s.service_name} vence hoy`
        : `Tu ${s.service_name} venció`;
      const line =
        kind === 'in3' ? `Tu suscripción de <b>${svc}</b> vence el <b>${fecha}</b> (en 3 días).`
        : kind === 'today' ? `Tu suscripción de <b>${svc}</b> vence <b>hoy</b>.`
        : `Tu suscripción de <b>${svc}</b> venció el <b>${fecha}</b>.`;
      const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;background:#ffffff;color:#0f172a">
<h2 style="color:#3B82F6;margin:0 0 16px">Vortex Streaming</h2>
<p>Hola ${name},</p><p>${line}</p>
<p>Renuévala para no perder el acceso.</p>
<p><a href="https://vortex-streaming.lovable.app/dashboard" style="display:inline-block;background:#3B82F6;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none">Renovar ahora</a></p>
<p style="font-size:12px;color:#64748b">También puedes escribirnos por WhatsApp al +58 424-1772003.</p></div>`;

      const res = await fetch(`${GATEWAY_URL}/users/me/messages/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          'X-Connection-Api-Key': GMAIL_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: rawEmail(p.email, subject, html) }),
      });
      if (!res.ok) {
        const body = await res.text();
        console.error(`Gmail send failed [${res.status}]: ${body}`);
        failures.push({ id: s.id, status: res.status });
        await supabase.from('expiry_email_log').delete()
          .eq('subscription_id', s.id).eq('kind', kind).eq('sent_on', today);
        continue;
      }
      sent++;
    }
    return json({ today, sent, skipped, failures });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});

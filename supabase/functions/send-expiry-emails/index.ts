// Envía por Gmail (cuenta personal del admin) avisos de vencimiento:
// 3 días antes, el mismo día y 1 día después. Se ejecuta a diario por cron.
// La tabla expiry_email_log evita enviar el mismo aviso dos veces el mismo día.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';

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
  // Solo el cron programado (secreto gestionado) puede disparar los envíos.
  const unauthorized = authenticateCronRequest(req);
  if (unauthorized) return unauthorized;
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
      const badge =
        kind === 'in3' ? { text: 'Vence en 3 días', color: '#3B82F6', bg: 'rgba(59,130,246,0.12)' }
        : kind === 'today' ? { text: 'Vence hoy', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' }
        : { text: 'Venció', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' };
      const line =
        kind === 'in3' ? `Tu suscripción de <b style="color:#e2e8f0">${svc}</b> vence el <b style="color:#e2e8f0">${fecha}</b>.`
        : kind === 'today' ? `Tu suscripción de <b style="color:#e2e8f0">${svc}</b> vence <b style="color:#F59E0B">hoy</b>.`
        : `Tu suscripción de <b style="color:#e2e8f0">${svc}</b> venció el <b style="color:#e2e8f0">${fecha}</b>.`;
      const html = `<div style="margin:0;padding:24px 12px;background:#020617;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#0b1226;border:1px solid #1e293b;border-radius:16px;overflow:hidden">
    <div style="padding:28px 28px 20px;text-align:center;background:linear-gradient(135deg,#0b1226 0%,#101c3f 100%)">
      <img src="https://vortex-streaming.lovable.app/__l5e/assets-v1/911885e4-a581-493a-acc6-36a4928a2524/vortex-logo.png" alt="Vortex Streaming" width="72" height="72" style="display:inline-block;border-radius:18px;border:1px solid #1e293b" />
      <h1 style="margin:14px 0 0;font-size:22px;color:#f8fafc;letter-spacing:0.5px">Vortex <span style="color:#3B82F6">Streaming</span></h1>
    </div>
    <div style="padding:8px 28px 28px">
      <div style="text-align:center;margin-bottom:18px">
        <span style="display:inline-block;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:bold;color:${badge.color};background:${badge.bg};border:1px solid ${badge.color}">${badge.text}</span>
      </div>
      <p style="margin:0 0 12px;font-size:15px;color:#cbd5e1">Hola <b style="color:#f8fafc">${name}</b>,</p>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#cbd5e1">${line}</p>
      <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#cbd5e1">Renuévala ahora para no perder el acceso ni tu configuración.</p>
      <div style="text-align:center;margin-bottom:22px">
        <a href="https://vortexstreaming.online/dashboard" style="display:inline-block;background:#3B82F6;color:#ffffff;font-size:15px;font-weight:bold;padding:13px 32px;border-radius:10px;text-decoration:none;box-shadow:0 0 24px rgba(59,130,246,0.45)">Renovar ahora</a>
      </div>
      <div style="border-top:1px solid #1e293b;padding-top:16px;text-align:center">
        <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b">¿Dudas? Escríbenos por WhatsApp al<br/><a href="https://wa.me/584241772003" style="color:#3B82F6;text-decoration:none;font-weight:bold">+58 424-1772003</a></p>
      </div>
    </div>
  </div>
  <p style="max-width:520px;margin:14px auto 0;text-align:center;font-size:11px;color:#475569">Vortex Streaming · Aviso automático de vencimiento</p>
</div>`;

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

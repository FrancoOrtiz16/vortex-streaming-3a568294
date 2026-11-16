import { useCallback, useEffect, useState } from 'react';
import { setVisibleInterval } from '@/lib/pageVisibility';
import { Bot, Loader2, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';

/**
 * Control del bot de recordatorios por WhatsApp (whatsapp-bot/, migración
 * 20261005000000_whatsapp_bot.sql): encendido, horario, tope diario, estado
 * de la conexión que informa el bot y los últimos envíos.
 */
const SETTING_KEYS = [
  'whatsapp_bot_enabled',
  'whatsapp_bot_daily_cap',
  'whatsapp_bot_hours',
  'whatsapp_bot_connection',
  'whatsapp_bot_last_seen',
  'whatsapp_bot_status',
] as const;

type OutboxRow = {
  id: string;
  phone: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  last_error: string | null;
  scheduled_for: string;
  sent_at: string | null;
  updated_at: string;
};

const STATUS_LABEL: Record<OutboxRow['status'], string> = {
  pending: 'En cola',
  sending: 'Enviando',
  sent: 'Enviado',
  failed: 'Falló',
  skipped: 'Omitido',
};

const STATUS_CLASS: Record<OutboxRow['status'], string> = {
  pending: 'bg-sky-500/15 text-sky-300',
  sending: 'bg-amber-500/15 text-amber-300',
  sent: 'bg-emerald-500/15 text-emerald-300',
  failed: 'bg-red-500/15 text-red-300',
  skipped: 'bg-white/5 text-white/50',
};

const CONNECTION_LABEL: Record<string, string> = {
  open: 'Conectado',
  waiting_qr: 'Esperando que escanees el QR',
  starting: 'Iniciando',
  reconnecting: 'Reconectando',
  disconnected: 'Desconectado',
  logged_out: 'Sesión cerrada',
  stopped: 'Detenido',
};

// El bot manda un latido cada 5 minutos: más de 15 sin noticias = caído.
const STALE_AFTER_MS = 15 * 60_000;

const todayVET = () => new Date(Date.now() - 4 * 60 * 60_000).toISOString().slice(0, 10);

const inputClass =
  'w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors';

export function WhatsAppBotSection() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [dailyCap, setDailyCap] = useState('40');
  const [hourStart, setHourStart] = useState('9');
  const [hourEnd, setHourEnd] = useState('19');
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enqueuing, setEnqueuing] = useState(false);

  const load = useCallback(async () => {
    const [settingsRes, outboxRes] = await Promise.all([
      supabase.from('app_settings').select('key, value').in('key', SETTING_KEYS as unknown as string[]),
      supabase
        .from('whatsapp_outbox' as never)
        .select('id, phone, status, last_error, scheduled_for, sent_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(30),
    ]);

    const map: Record<string, string> = {};
    ((settingsRes.data ?? []) as Array<{ key: string; value: string }>).forEach((row) => {
      map[row.key] = row.value;
    });
    setSettings(map);
    setDailyCap(map.whatsapp_bot_daily_cap ?? '40');
    const [start, end] = (map.whatsapp_bot_hours ?? '9-19').split('-');
    setHourStart(start || '9');
    setHourEnd(end || '19');

    if (outboxRes.error) {
      // Tabla sin crear: la migración del bot todavía no se corrió.
      setRows([]);
    } else {
      setRows((outboxRes.data ?? []) as unknown as OutboxRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    // Se pausa con la pestaña oculta y se refresca al volver.
    return setVisibleInterval(() => void load(), 60_000);
  }, [load]);

  const upsertSetting = async (key: string, value: string) => {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key, value, updated_at: new Date().toISOString() } as never, { onConflict: 'key' });
    return error;
  };

  const handleToggle = async (enabled: boolean) => {
    setSaving(true);
    const errors = await Promise.all([
      upsertSetting('whatsapp_bot_enabled', enabled ? 'true' : 'false'),
      // Al encenderlo a mano se limpia el motivo de la última pausa automática.
      ...(enabled ? [upsertSetting('whatsapp_bot_status', ''), upsertSetting('whatsapp_bot_consecutive_failures', '0')] : []),
    ]);
    setSaving(false);
    if (errors.some(Boolean)) {
      toast.error('No se pudo cambiar el estado del bot');
      return;
    }
    toast.success(enabled ? 'Bot encendido' : 'Bot apagado');
    void load();
  };

  const handleSaveLimits = async () => {
    const cap = Number(dailyCap);
    const start = Number(hourStart);
    const end = Number(hourEnd);
    if (!Number.isInteger(cap) || cap < 1 || cap > 200) {
      toast.error('El tope diario tiene que estar entre 1 y 200');
      return;
    }
    if (!(start >= 0 && end <= 24 && start < end)) {
      toast.error('El horario no es válido');
      return;
    }
    setSaving(true);
    const errors = await Promise.all([
      upsertSetting('whatsapp_bot_daily_cap', String(cap)),
      upsertSetting('whatsapp_bot_hours', `${start}-${end}`),
    ]);
    setSaving(false);
    if (errors.some(Boolean)) {
      toast.error('No se pudieron guardar los límites');
      return;
    }
    toast.success('Límites guardados');
    void load();
  };

  const handleEnqueueNow = async () => {
    setEnqueuing(true);
    const { data, error } = await supabase.rpc('enqueue_whatsapp_renewal_reminders' as never);
    setEnqueuing(false);
    if (error) {
      toast.error(error.message || 'No se pudo armar la cola');
      return;
    }
    toast.success(`Cola armada: ${Number(data) || 0} mensaje(s) nuevo(s) para hoy`);
    void load();
  };

  const enabled = settings.whatsapp_bot_enabled === 'true';
  const lastSeen = settings.whatsapp_bot_last_seen ? new Date(settings.whatsapp_bot_last_seen) : null;
  const isStale = !lastSeen || Number.isNaN(lastSeen.getTime()) || Date.now() - lastSeen.getTime() > STALE_AFTER_MS;
  const connection = settings.whatsapp_bot_connection ?? '';
  const connectionLabel = !lastSeen
    ? 'El servidor del bot nunca se conectó'
    : isStale
      ? 'Sin señal del servidor del bot'
      : CONNECTION_LABEL[connection] ?? connection;
  const connectionOk = !isStale && connection === 'open';

  const today = todayVET();
  const todayRows = rows.filter((row) => row.scheduled_for === today);
  const countToday = (status: OutboxRow['status']) => todayRows.filter((row) => row.status === status).length;

  return (
    <div className={`admin-card rounded-2xl ${enabled ? 'border-emerald-500/40' : ''}`}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/5 text-white/60'}`}>
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display font-semibold text-sm text-white">Bot de WhatsApp (recordatorios)</h3>
            <p className="text-xs text-white/50 leading-relaxed mt-1 max-w-md">
              Avisa automáticamente a los clientes 3 días antes de que venza su servicio. Usa un número aparte, no el
              principal. Guía de instalación en <code className="text-white/70">whatsapp-bot/README.md</code>.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" />}
          <Switch checked={enabled} onCheckedChange={handleToggle} disabled={saving || loading} aria-label="Encender o apagar el bot de WhatsApp" />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${connectionOk ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${connectionOk ? 'bg-emerald-400' : 'bg-red-400'}`} />
              {connectionLabel}
            </span>
            {lastSeen && !Number.isNaN(lastSeen.getTime()) && (
              <span className="text-white/40">Última señal: {lastSeen.toLocaleString('es-VE')}</span>
            )}
          </div>

          {settings.whatsapp_bot_status && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {settings.whatsapp_bot_status}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <label className="text-xs text-white/50">
              Tope por día
              <input type="number" min={1} max={200} value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs text-white/50">
              Desde (hora VE)
              <input type="number" min={0} max={23} value={hourStart} onChange={(e) => setHourStart(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs text-white/50">
              Hasta (hora VE)
              <input type="number" min={1} max={24} value={hourEnd} onChange={(e) => setHourEnd(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <button
              type="button"
              onClick={handleSaveLimits}
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              <Save className="w-4 h-4" /> Guardar
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-white/60">
              Hoy: <strong className="text-emerald-300">{countToday('sent')}</strong> enviados ·{' '}
              <strong className="text-sky-300">{countToday('pending') + countToday('sending')}</strong> en cola ·{' '}
              <strong className="text-red-300">{countToday('failed')}</strong> fallidos
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleEnqueueNow}
                disabled={enqueuing}
                title="Arma ahora la cola de hoy (normalmente se arma sola a las 08:00)"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-50"
              >
                {enqueuing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                Armar cola ahora
              </button>
              <button
                type="button"
                onClick={() => void load()}
                title="Actualizar"
                aria-label="Actualizar estado del bot"
                className="inline-flex items-center rounded-lg bg-white/5 px-2 py-1.5 text-white transition-colors hover:bg-white/10"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {rows.length > 0 && (
            <div className="max-h-72 overflow-y-auto rounded-lg border border-white/10">
              <table className="w-full text-xs">
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-white/5 last:border-b-0">
                      <td className="px-3 py-2 font-mono text-white/70">+{row.phone}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_CLASS[row.status]}`}>{STATUS_LABEL[row.status]}</span>
                      </td>
                      <td className="px-3 py-2 text-white/40">{row.last_error ?? ''}</td>
                      <td className="px-3 py-2 text-right text-white/40 whitespace-nowrap">
                        {new Date(row.sent_at ?? row.updated_at).toLocaleString('es-VE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Clock, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useCurrency } from '@/context/CurrencyContext';

const fieldClass = 'h-10 w-full rounded-lg border border-white/10 bg-[#080810] px-3 text-sm text-white';
const caracasInput = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit',
});

export function VesRatePromotionCard({ regularRate }: { regularRate: number }) {
  const { refreshRate } = useCurrency();
  const [rate, setRate] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [saved, setSaved] = useState<{ rate: number; endsAt: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.from('app_settings').select('value').eq('key', 'usd_ves_rate_promotion').maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) toast.error('No se pudo consultar la promoción de tasa');
        else if (data?.value) {
          try {
            const promotion = JSON.parse(data.value);
            if (promotion && Number(promotion.rate) > 0 && Number.isFinite(Date.parse(promotion.ends_at))) {
              setSaved({ rate: Number(promotion.rate), endsAt: promotion.ends_at });
              setRate(String(promotion.rate));
              setEndsAt(caracasInput.format(new Date(promotion.ends_at)).replace(' ', 'T'));
            }
          } catch {
            toast.error('La promoción registrada tiene un formato inválido');
          }
        }
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function save(disable = false) {
    const amount = Number(rate.trim().replace(',', '.'));
    const end = new Date(`${endsAt}-04:00`);
    if (!disable && (!Number.isFinite(amount) || amount <= 0 || amount >= regularRate
      || !Number.isFinite(end.getTime()) || end.getTime() <= Date.now())) {
      toast.error('Ingresa una tasa inferior a la habitual y una fecha de fin futura');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc('admin_set_ves_rate_promotion', {
        p_rate: disable ? null : amount,
        p_ends_at: disable ? null : end.toISOString(),
      });
      if (error) throw error;
      setSaved(disable ? null : { rate: amount, endsAt: end.toISOString() });
      toast.success(disable ? 'Promoción desactivada' : 'Tasa promocional guardada');
      await refreshRate();
    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudo guardar la promoción');
    } finally {
      setSaving(false);
    }
  }

  const active = saved && Date.parse(saved.endsAt) > Date.now() && saved.rate < regularRate;
  return (
    <div className="admin-card">
      <div className="mb-4 flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/5 text-emerald-400"><Clock className="h-5 w-5" /></div>
        <div>
          <h3 className="font-display text-sm font-semibold text-white">Tasa promocional en bolívares</h3>
          <p className="mt-1 text-xs text-white/60">Para compras nuevas por Pago Móvil o transferencia. Las renovaciones mantienen la tasa habitual.</p>
        </div>
      </div>
      <div className="space-y-3">
        {saved && <p className="text-xs text-white/60">{active ? 'Activa' : 'Inactiva'} · termina el {caracasInput.format(new Date(saved.endsAt))} (Caracas)</p>}
        <label className="block space-y-1 text-xs text-white/60">
          <span>Tasa promocional (Bs por USD)</span>
          <input className={fieldClass} inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
        </label>
        <label className="block space-y-1 text-xs text-white/60">
          <span>Fin de la promoción (hora de Caracas)</span>
          <input className={fieldClass} type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="admin-btn primary" disabled={loading || saving} onClick={() => void save()}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Guardar promoción
          </button>
          {saved && <button type="button" className="admin-btn" disabled={saving} onClick={() => void save(true)}>Desactivar</button>}
        </div>
      </div>
    </div>
  );
}

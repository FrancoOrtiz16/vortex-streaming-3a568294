import { useState, useEffect } from 'react';
import { Settings, Save, Loader2, DollarSign, MessageCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export function SettingsSection() {
  const [rate, setRate] = useState('');
  const [whatsapp, setWhatsApp] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingRate, setSavingRate] = useState(false);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      const { data, error } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .in('key', ['usd_ves_rate', 'admin_whatsapp']);

      if (!error && Array.isArray(data)) {
        const rateRow = data.find((row: any) => row.key === 'usd_ves_rate');
        const whatsappRow = data.find((row: any) => row.key === 'admin_whatsapp');
        setRate(rateRow?.value ?? '0');
        setWhatsApp(whatsappRow?.value ?? '');
      }

      setLoading(false);
    };

    fetchSettings();
  }, []);

  const updateSetting = async (key: string, value: string) => {
    const { error } = await (supabase.from('app_settings' as any) as any).upsert(
      { key, value, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );
    return error;
  };

  const handleSaveRate = async () => {
    setSavingRate(true);
    const error = await updateSetting('usd_ves_rate', rate);
    if (error) {
      toast.error('Error al guardar la tasa');
    } else {
      toast.success('Tasa actualizada');
    }
    setSavingRate(false);
  };

  const handleSaveWhatsapp = async () => {
    setSavingWhatsapp(true);
    const error = await updateSetting('admin_whatsapp', whatsapp);
    if (error) {
      toast.error('Error al guardar WhatsApp');
    } else {
      toast.success('WhatsApp admin guardado');
    }
    setSavingWhatsapp(false);
  };

  if (loading) return <div className="text-muted-foreground text-sm">Cargando ajustes...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-3">
        <Settings className="w-5 h-5 text-primary" />
        <h2 className="font-display font-bold text-xl">Ajustes</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-[10px]">
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-5">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-8 h-8 rounded-[7px] bg-white/5 flex items-center justify-center text-[#1a6fff]">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-medium text-[13px] text-white">Tasa USD → Bolívares</h3>
              <p className="text-[11px] text-white/35 leading-[1.5] mt-2">
                Actualiza la tasa que se muestra a los clientes cuando eligen Pago Móvil o transferencia en checkout.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col md:flex-row md:flex-wrap items-start md:items-center gap-2">
              <span className="text-[12px] text-white/70">1 USD =</span>
              <div className="flex items-center gap-2 w-full md:w-auto">
                <input
                  type="number"
                  step="0.01"
                  value={rate}
                  onChange={e => setRate(e.target.value)}
                  className="flex-1 md:w-[90px] bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-[6px] px-2.5 py-2 text-[12px] text-white outline-none focus:border-[#1a6fff] transition-colors"
                />
                <span className="text-[12px] text-white/70">Bs.</span>
              </div>
              <button
                type="button"
                onClick={handleSaveRate}
                disabled={savingRate}
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {savingRate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Guardar
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-5">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-8 h-8 rounded-[7px] bg-white/5 flex items-center justify-center text-[#22c55e]">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-medium text-[13px] text-white">WhatsApp admin</h3>
              <p className="text-[11px] text-white/35 leading-[1.5] mt-2">
                Número de WhatsApp que usa el equipo para recibir comprobantes y mensajes de soporte administrativo.
              </p>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:flex-wrap items-start md:items-center gap-2">
            <div className="flex items-center gap-2 w-full md:w-auto">
              <span className="text-[12px] text-white/70">+</span>
              <input
                type="tel"
                placeholder="58XXXXXXXXXX"
                value={whatsapp}
                onChange={e => setWhatsApp(e.target.value)}
                className="flex-1 min-w-[160px] bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-[6px] px-2.5 py-2 text-[12px] text-white outline-none focus:border-[#1a6fff] transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={handleSaveWhatsapp}
              disabled={savingWhatsapp}
              className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingWhatsapp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

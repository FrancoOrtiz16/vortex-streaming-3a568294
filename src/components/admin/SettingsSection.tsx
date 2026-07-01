import { useState, useEffect } from 'react';
import { Settings, Save, Loader2, DollarSign, MessageCircle, Tag, Bell, Send, ScrollText } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export function SettingsSection() {
  const [rate, setRate] = useState('');
  const [whatsapp, setWhatsApp] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingRate, setSavingRate] = useState(false);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [discountMinItems, setDiscountMinItems] = useState('2');
  const [discountPercentage, setDiscountPercentage] = useState('10');
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [terms, setTerms] = useState('');
  const [savingTerms, setSavingTerms] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [sendingPush, setSendingPush] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      const { data, error } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .in('key', ['usd_ves_rate', 'admin_whatsapp', 'discount_min_items', 'discount_percentage', 'terms_and_conditions']);

      const rows = (data as any[] | null) || [];
      if (!error && rows.length) {
        const rateRow = rows.find((row: any) => row.key === 'usd_ves_rate');
        const whatsappRow = rows.find((row: any) => row.key === 'admin_whatsapp');
        setRate(rateRow?.value ?? '0');
        setWhatsApp(whatsappRow?.value ?? '');
        const discountMinRow = rows.find((row: any) => row.key === 'discount_min_items');
        const discountPctRow  = rows.find((row: any) => row.key === 'discount_percentage');
        const termsRow = rows.find((row: any) => row.key === 'terms_and_conditions');
        setDiscountMinItems(discountMinRow?.value ?? '2');
        setDiscountPercentage(discountPctRow?.value  ?? '10');
        setTerms(termsRow?.value ?? '');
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

  const handleSaveDiscount = async () => {
    setSavingDiscount(true);
    const e1 = await updateSetting('discount_min_items', discountMinItems);
    const e2 = await updateSetting('discount_percentage', discountPercentage);
    if (e1 || e2) {
      toast.error('Error al guardar configuración de descuento');
    } else {
      toast.success('Descuento actualizado');
    }
    setSavingDiscount(false);
  };

  const handleSaveTerms = async () => {
    setSavingTerms(true);
    const error = await updateSetting('terms_and_conditions', terms);
    if (error) {
      toast.error('Error al guardar los términos y condiciones');
    } else {
      toast.success('Términos y condiciones actualizados');
    }
    setSavingTerms(false);
  };

  const handleSendPush = async () => {
    const trimmed = pushMessage.trim();
    if (!trimmed) {
      toast.error('Escribe un mensaje antes de enviar.');
      return;
    }
    setSendingPush(true);
    const payload = JSON.stringify({
      message: trimmed,
      timestamp: Date.now(),
      read_by: [],
    });
    const { error } = await (supabase.from('app_settings' as any) as any).upsert(
      { key: 'push_notification', value: payload, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );
    if (error) {
      toast.error('Error al enviar la notificación');
    } else {
      toast.success('Notificación enviada a los usuarios');
      setPushMessage('');
    }
    setSendingPush(false);
  };

  if (loading) return <div className="text-muted-foreground text-sm">Cargando ajustes...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-3">
        <Settings className="w-5 h-5 text-primary" />
        <h2 className="font-display font-bold text-xl">Ajustes</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-4">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#1a6fff] shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Tasa USD → Bolívares</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Actualiza la tasa para Pago Móvil y transferencias.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-white/60 mb-2 block">1 USD =</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.01"
                  value={rate}
                  onChange={e => setRate(e.target.value)}
                  placeholder="0.00"
                  className="flex-1 bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
                />
                <span className="text-xs font-medium text-white/60 w-10">Bs.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveRate}
              disabled={savingRate}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingRate ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-4">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#22c55e] shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">WhatsApp Admin</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Para comprobantes y soporte administrativo.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-white/60 mb-2 block">Número</label>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-white/60 w-6">+</span>
                <input
                  type="tel"
                  placeholder="58XXXXXXXXXX"
                  value={whatsapp}
                  onChange={e => setWhatsApp(e.target.value)}
                  className="flex-1 bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveWhatsapp}
              disabled={savingWhatsapp}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingWhatsapp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-4">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#f59e0b] shrink-0">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Descuento por cantidad</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Configura el descuento automático del carrito.
              </p>
            </div>
          </div>
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-white/60 mb-2 block">
                Mínimo de productos para activar descuento
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={discountMinItems}
                onChange={e => setDiscountMinItems(e.target.value)}
                placeholder="2"
                className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-white/60 mb-2 block">
                Porcentaje de descuento (%)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={discountPercentage}
                  onChange={e => setDiscountPercentage(e.target.value)}
                  placeholder="10"
                  className="flex-1 bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
                />
                <span className="text-xs font-medium text-white/60 w-6">%</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveDiscount}
              disabled={savingDiscount}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingDiscount ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-4 lg:col-span-2">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#a78bfa] shrink-0">
              <ScrollText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Términos y Condiciones</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Este texto se mostrará al registrarse y en el catálogo de servicios.
              </p>
            </div>
          </div>
          <div className="space-y-3">
            <textarea
              value={terms}
              onChange={e => setTerms(e.target.value)}
              placeholder="Escribe aquí los términos y condiciones del servicio..."
              rows={10}
              className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors resize-none"
            />
            <button
              type="button"
              onClick={handleSaveTerms}
              disabled={savingTerms}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingTerms ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-4 lg:col-span-2">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#1a6fff] shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Notificación a usuarios</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Envía un aviso global. Los usuarios verán el mensaje y la página se recargará automáticamente.
              </p>
            </div>
          </div>
          <div className="space-y-3">
            <textarea
              value={pushMessage}
              onChange={e => setPushMessage(e.target.value)}
              placeholder="Describe los cambios realizados..."
              rows={4}
              className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors resize-none"
            />
            <button
              type="button"
              onClick={handleSendPush}
              disabled={sendingPush}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {sendingPush ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Enviar notificación
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

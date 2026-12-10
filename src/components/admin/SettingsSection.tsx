import { SupportPermissions } from './SupportManagement';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Settings, Save, Loader2, DollarSign, RefreshCw, MessageCircle, Tag, Bell, Send, ScrollText, Users, User, Wrench, Clock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminMessageTemplates } from '@/components/admin/AdminMessageTemplates';
import { Switch } from '@/components/ui/switch';
import { AdminPushCard } from '@/components/admin/AdminPushCard';
import { TwoFactorSection } from '@/components/admin/TwoFactorSection';
import { VesRatePromotionCard } from '@/components/admin/VesRatePromotionCard';

export function SettingsSection() {
  const [rate, setRate] = useState('');
  // Última tasa guardada en la base, para saber si cambió y avisarle al
  // reseller cuánto era antes.
  const [savedRate, setSavedRate] = useState('');
  const [whatsapp, setWhatsApp] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingRate, setSavingRate] = useState(false);
  // Tasa automática: USDT de Binance P2P + recargo (Edge Function
  // update-usdt-rate, la corre pg_cron cada 15 minutos).
  const [rateAuto, setRateAuto] = useState(true);
  const [savingRateAuto, setSavingRateAuto] = useState(false);
  const [rateOffset, setRateOffset] = useState('10');
  const [savingOffset, setSavingOffset] = useState(false);
  const [rateMarket, setRateMarket] = useState('');
  const [rateSource, setRateSource] = useState('');
  const [rateUpdatedAt, setRateUpdatedAt] = useState('');
  const [rateError, setRateError] = useState('');
  const [refreshingRate, setRefreshingRate] = useState(false);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [discountMinItems, setDiscountMinItems] = useState('2');
  const [discountPercentage, setDiscountPercentage] = useState('10');
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [binanceDiscount, setBinanceDiscount] = useState('0');
  const [savingBinanceDiscount, setSavingBinanceDiscount] = useState(false);
  const [discountActive, setDiscountActive] = useState(true);
  const [savingDiscountActive, setSavingDiscountActive] = useState(false);
  const [discountEnabled, setDiscountEnabled] = useState(true);
  const [savingDiscountToggle, setSavingDiscountToggle] = useState(false);
  const [terms, setTerms] = useState('');
  const [savingTerms, setSavingTerms] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [sendingPush, setSendingPush] = useState(false);
  const [pushTarget, setPushTarget] = useState<'all' | 'specific'>('all');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [usersList, setUsersList] = useState<Array<{ user_id: string; display_name: string; email: string }>>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [savingMaintenance, setSavingMaintenance] = useState(false);
  const [hoursEnabled, setHoursEnabled] = useState(false);
  const [savingHoursToggle, setSavingHoursToggle] = useState(false);
  const [hoursOpen, setHoursOpen] = useState('08:00');
  const [hoursClose, setHoursClose] = useState('20:00');
  const [savingHours, setSavingHours] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      const { data, error } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .in('key', ['usd_ves_rate', 'usd_ves_rate_auto', 'usd_ves_rate_offset', 'usdt_ves_market', 'usd_ves_rate_source', 'usd_ves_rate_updated_at', 'usd_ves_rate_last_error', 'admin_whatsapp', 'discount_active', 'discount_min_items', 'discount_percentage', 'discount_enabled', 'binance_pay_discount_percentage', 'terms_and_conditions', 'maintenance_mode', 'business_hours_enabled', 'business_hours_open', 'business_hours_close']);

      const rows = (data as any[] | null) || [];
      if (!error && rows.length) {
        const rateRow = rows.find((row: any) => row.key === 'usd_ves_rate');
        const whatsappRow = rows.find((row: any) => row.key === 'admin_whatsapp');
        setRate(rateRow?.value ?? '0');
        setSavedRate(rateRow?.value ?? '');
        const valueOf = (key: string) => rows.find((row: any) => row.key === key)?.value ?? '';
        setRateAuto(String(valueOf('usd_ves_rate_auto') || 'true').toLowerCase() !== 'false');
        setRateOffset(valueOf('usd_ves_rate_offset') || '10');
        setRateMarket(valueOf('usdt_ves_market'));
        setRateSource(valueOf('usd_ves_rate_source'));
        setRateUpdatedAt(valueOf('usd_ves_rate_updated_at'));
        setRateError(valueOf('usd_ves_rate_last_error'));
        setWhatsApp(whatsappRow?.value ?? '');
        const discountMinRow = rows.find((row: any) => row.key === 'discount_min_items');
        const discountPctRow  = rows.find((row: any) => row.key === 'discount_percentage');
        const termsRow = rows.find((row: any) => row.key === 'terms_and_conditions');
        setDiscountMinItems(discountMinRow?.value ?? '2');
        setDiscountPercentage(discountPctRow?.value  ?? '10');
        setBinanceDiscount(valueOf('binance_pay_discount_percentage') || '0');
        const discountActiveRow = rows.find((row: any) => row.key === 'discount_active');
        setDiscountActive(String(discountActiveRow?.value ?? 'true').toLowerCase() === 'true');
        const discountEnabledRow = rows.find((row: any) => row.key === 'discount_enabled');
        setDiscountEnabled(String(discountEnabledRow?.value ?? 'true').toLowerCase() === 'true');
        setTerms(termsRow?.value ?? '');
        const maintenanceRow = rows.find((row: any) => row.key === 'maintenance_mode');
        setMaintenanceMode(String(maintenanceRow?.value ?? 'false').toLowerCase() === 'true');
        const hoursEnabledRow = rows.find((row: any) => row.key === 'business_hours_enabled');
        setHoursEnabled(String(hoursEnabledRow?.value ?? 'false').toLowerCase() === 'true');
        setHoursOpen(rows.find((row: any) => row.key === 'business_hours_open')?.value || '08:00');
        setHoursClose(rows.find((row: any) => row.key === 'business_hours_close')?.value || '20:00');
      }

      setLoading(false);
    };

    fetchSettings();
  }, []);

  useEffect(() => {
    if (pushTarget !== 'specific' || usersList.length > 0) return;
    const fetchUsers = async () => {
      setLoadingUsers(true);
      try {
        const { data } = await supabase
          .from('profiles' as any)
          .select('user_id, display_name, email')
          .order('display_name', { ascending: true });
        setUsersList((data as any[]) || []);
      } catch {
        setUsersList([]);
      } finally {
        setLoadingUsers(false);
      }
    };
    fetchUsers();
  }, [pushTarget]);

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
      setSavingRate(false);
      return;
    }
    toast.success('Tasa actualizada');
    setSavingRate(false);

    const previousRate = parseFloat(savedRate);
    const nextRate = parseFloat(rate);
    setSavedRate(rate);
    if (!Number.isFinite(nextRate) || (Number.isFinite(previousRate) && Math.abs(previousRate - nextRate) < 0.005)) return;

    // La Edge Function lee la tasa nueva de la base; solo se le pasa la
    // anterior para que el aviso diga "antes → ahora".
    const { data, error: pushError } = await supabase.functions.invoke('send-reseller-price-push', {
      body: { kind: 'rate', previousRate: Number.isFinite(previousRate) ? previousRate : null },
    });
    if (pushError) {
      console.error('[SettingsSection] Error enviando aviso de tasa a resellers', pushError);
      toast.error('Tasa guardada, pero no se pudo avisar a los resellers');
      return;
    }
    const sent = Number((data as { sent?: number } | null)?.sent ?? 0);
    if (sent > 0) toast.success(`Aviso de tasa enviado a ${sent} dispositivo${sent === 1 ? '' : 's'} de resellers`);
  };

  // Pide a la Edge Function el USDT de ahora y guarda la tasa con el recargo.
  const handleRefreshRate = async () => {
    setRefreshingRate(true);
    const { data, error } = await supabase.functions.invoke('update-usdt-rate', { body: {} });
    setRefreshingRate(false);
    const result = (data ?? {}) as { rate?: number; market?: number; source?: string; error?: string; notified?: { sent?: number } | null };
    if (error || result.error || typeof result.rate !== 'number') {
      toast.error(result.error || 'No se pudo leer la tasa del USDT');
      return;
    }
    const next = result.rate.toFixed(2);
    setRate(next);
    setSavedRate(next);
    setRateMarket(String(result.market ?? ''));
    setRateSource(result.source ?? '');
    setRateUpdatedAt(new Date().toISOString());
    setRateError('');
    toast.success(`Tasa actualizada: ${next} Bs.`);
    const sent = Number(result.notified?.sent ?? 0);
    if (sent > 0) toast.success(`Aviso de tasa enviado a ${sent} dispositivo${sent === 1 ? '' : 's'} de resellers`);
  };

  const handleToggleRateAuto = async (next: boolean) => {
    setSavingRateAuto(true);
    const error = await updateSetting('usd_ves_rate_auto', next ? 'true' : 'false');
    setSavingRateAuto(false);
    if (error) {
      toast.error('No se pudo cambiar el modo de la tasa');
      return;
    }
    setRateAuto(next);
    toast.success(next ? 'Tasa automática encendida' : 'Tasa automática apagada: ahora la escribes tú');
    if (next) void handleRefreshRate();
  };

  const handleSaveOffset = async () => {
    const value = parseFloat(rateOffset);
    if (!Number.isFinite(value) || value < 0) {
      toast.error('Escribe un recargo válido en Bs.');
      return;
    }
    setSavingOffset(true);
    const error = await updateSetting('usd_ves_rate_offset', String(value));
    setSavingOffset(false);
    if (error) {
      toast.error('No se pudo guardar el recargo');
      return;
    }
    toast.success(`Recargo guardado: +${value} Bs.`);
    if (rateAuto) void handleRefreshRate();
  };

  const handleSaveWhatsapp = async () => {
    // Se guarda solo con dígitos: es el número al que apuntan todos los
    // enlaces de WhatsApp del negocio (soporte, comprobantes, reseller...,
    // ver adminWhatsAppStore.ts), y un "+" o espacios de más no deben romperlos.
    const digits = whatsapp.replace(/[^0-9]/g, '');
    if (digits.length < 10 || digits.length > 15) {
      toast.error('Ingresa el número completo con código de país, ej. 584241234567');
      return;
    }
    setSavingWhatsapp(true);
    const error = await updateSetting('admin_whatsapp', digits);
    if (error) {
      toast.error('Error al guardar WhatsApp');
    } else {
      setWhatsApp(digits);
      toast.success('WhatsApp admin guardado. Ya se usa en todos los enlaces de soporte y comprobantes.');
    }
    setSavingWhatsapp(false);
  };

  const handleSaveDiscount = async () => {
    const minimum = Number(discountMinItems);
    const input = discountPercentage.trim().replace(',', '.');
    const percentage = Number(input);
    if (!Number.isSafeInteger(minimum) || minimum < 1 || !/^\d{1,3}(?:\.\d{1,2})?$/.test(input)
      || percentage > 100) {
      toast.error('Indica un mínimo válido y un porcentaje entre 0 y 100, con hasta dos decimales.');
      return;
    }
    setSavingDiscount(true);
    const { error } = await supabase.from('app_settings').upsert([
      { key: 'discount_min_items', value: String(minimum), updated_at: new Date().toISOString() },
      { key: 'discount_percentage', value: String(percentage), updated_at: new Date().toISOString() },
    ], { onConflict: 'key' });
    if (error) toast.error('Error al guardar la configuración de descuento');
    else {
      setDiscountPercentage(String(percentage));
      toast.success('Descuento actualizado');
    }
    setSavingDiscount(false);
  };

  const handleSaveBinanceDiscount = async () => {
    const input = binanceDiscount.trim().replace(',', '.');
    const percentage = Number(input);
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(input) || percentage > 100) {
      toast.error('Indica un porcentaje entre 0 y 100, con hasta dos decimales.');
      return;
    }
    setSavingBinanceDiscount(true);
    const error = await updateSetting('binance_pay_discount_percentage', String(percentage));
    if (error) toast.error('No se pudo guardar el descuento de Binance Pay');
    else {
      setBinanceDiscount(String(percentage));
      toast.success('Descuento de Binance Pay actualizado');
    }
    setSavingBinanceDiscount(false);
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
    return handleSendPushInternal();
  };

  const handleToggleDiscountActive = async () => {
    const next = !discountActive;
    setSavingDiscountActive(true);
    const error = await updateSetting('discount_active', next ? 'true' : 'false');
    if (error) {
      toast.error('Error al cambiar el descuento del carrito');
    } else {
      setDiscountActive(next);
      toast.success(next ? 'Descuento por cantidad activado' : 'Descuento por cantidad desactivado para todos');
    }
    setSavingDiscountActive(false);
  };

  const handleToggleDiscount = async () => {
    const next = !discountEnabled;
    setSavingDiscountToggle(true);
    const error = await updateSetting('discount_enabled', next ? 'true' : 'false');
    if (error) {
      toast.error('Error al cambiar el descuento del carrito');
    } else {
      setDiscountEnabled(next);
      toast.success(next ? 'Los resellers ahora reciben el descuento' : 'Los resellers ya no reciben el descuento');
    }
    setSavingDiscountToggle(false);
  };

  const handleToggleHours = async () => {
    const next = !hoursEnabled;
    setSavingHoursToggle(true);
    const error = await updateSetting('business_hours_enabled', next ? 'true' : 'false');
    if (error) {
      toast.error('Error al cambiar el horario de atención');
    } else {
      setHoursEnabled(next);
      toast.success(next ? 'Aviso de horario activado' : 'Aviso de horario desactivado');
    }
    setSavingHoursToggle(false);
  };

  const handleSaveHours = async () => {
    setSavingHours(true);
    const e1 = await updateSetting('business_hours_open', hoursOpen);
    const e2 = await updateSetting('business_hours_close', hoursClose);
    if (e1 || e2) {
      toast.error('Error al guardar el horario');
    } else {
      toast.success('Horario de atención actualizado');
    }
    setSavingHours(false);
  };

  const handleToggleMaintenance = async () => {
    const next = !maintenanceMode;
    setSavingMaintenance(true);
    const error = await updateSetting('maintenance_mode', next ? 'true' : 'false');
    if (error) {
      toast.error('Error al cambiar el modo mantenimiento');
    } else {
      setMaintenanceMode(next);
      toast.success(next ? 'Modo mantenimiento ACTIVADO' : 'Modo mantenimiento desactivado');
    }
    setSavingMaintenance(false);
  };

  const handleSendPushInternal = async () => {
    const trimmed = pushMessage.trim();
    if (!trimmed) {
      toast.error('Escribe un mensaje antes de enviar.');
      return;
    }
    if (pushTarget === 'specific' && !selectedUserId) {
      toast.error('Selecciona un usuario específico.');
      return;
    }
    setSendingPush(true);
    const payload = JSON.stringify({
      message: trimmed,
      timestamp: Date.now(),
      target_user_id: pushTarget === 'specific' ? selectedUserId : null,
      read_by: [],
    });
    const { error } = await (supabase.from('app_settings' as any) as any).upsert(
      { key: 'push_notification', value: payload, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );
    if (error) {
      toast.error('Error al enviar la notificación');
    } else {
      toast.success(
        pushTarget === 'specific'
          ? 'Notificación enviada al usuario seleccionado'
          : 'Notificación enviada a todos los usuarios'
      );
      setPushMessage('');
      setSelectedUserId('');
      setPushTarget('all');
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

      <Tabs defaultValue="general">
        <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="payments">Pagos y descuentos</TabsTrigger>
          <TabsTrigger value="messages">Mensajes</TabsTrigger>
          <TabsTrigger value="security">Seguridad</TabsTrigger>
          <TabsTrigger value="support">Soporte</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-4">
      <div
        className={`admin-card rounded-2xl transition-colors ${
          maintenanceMode ? 'border-amber-500/60 bg-amber-500/10' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${maintenanceMode ? 'bg-amber-500/20 text-amber-400' : 'bg-white/5 text-white/60'}`}>
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white flex items-center gap-2">
                Modo mantenimiento
                {maintenanceMode && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-black">ACTIVO</span>
                )}
              </h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1 max-w-md">
                Los clientes solo pueden renovar sus servicios: no se aceptan compras nuevas ni recargas. La web muestra un aviso arriba.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {savingMaintenance && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" />}
            <Switch
              checked={maintenanceMode}
              onCheckedChange={handleToggleMaintenance}
              disabled={savingMaintenance}
              aria-label="Activar o desactivar modo mantenimiento"
            />
          </div>
        </div>
      </div>

      <div className="admin-card rounded-2xl">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-amber-400 shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Horario de atención</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1 max-w-md">
                Fuera de este horario (hora de Venezuela) el cliente ve un aviso en el carrito y en el pago:
                puede comprar igual, pero le avisamos que lo más probable es que se procese al día siguiente.
                No bloquea las compras.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {savingHoursToggle && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" />}
            <Switch
              checked={hoursEnabled}
              onCheckedChange={handleToggleHours}
              disabled={savingHoursToggle}
              aria-label="Activar o desactivar el aviso de horario"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          <div>
            <label htmlFor="business-hours-open" className="text-xs font-medium text-white/60 mb-2 block">Abre a las</label>
            <input
              id="business-hours-open"
              type="time"
              value={hoursOpen}
              onChange={e => setHoursOpen(e.target.value)}
              className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
            />
          </div>
          <div>
            <label htmlFor="business-hours-close" className="text-xs font-medium text-white/60 mb-2 block">Cierra a las</label>
            <input
              id="business-hours-close"
              type="time"
              value={hoursClose}
              onChange={e => setHoursClose(e.target.value)}
              className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleSaveHours}
              disabled={savingHours}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {savingHours ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar horario
            </button>
          </div>
        </div>
      </div>

        <div className="admin-card lg:col-span-2">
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
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-full bg-gradient-to-r from-[#1a6fff] to-[#6d8bff] text-white text-sm font-semibold shadow-lg shadow-[#1a6fff]/20 hover:from-[#1e76ff] hover:to-[#8ba6ff] transition-colors disabled:opacity-50"
            >
              {savingTerms ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar
            </button>
          </div>
        </div>

        </TabsContent>

        <TabsContent value="payments" className="grid gap-4 lg:grid-cols-2">
        <div className="admin-card">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#1a6fff] shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-display font-semibold text-sm text-white">Tasa USD → Bolívares</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                {rateAuto
                  ? 'Automática: USDT de Binance más tu recargo, cada 15 minutos. Avisa a los resellers cuando sube o baja 1 Bs o más.'
                  : 'Manual: la tasa que escribas para Pago Móvil y transferencias.'}
              </p>
            </div>
            <Switch
              checked={rateAuto}
              disabled={savingRateAuto}
              onCheckedChange={(next) => void handleToggleRateAuto(next)}
              aria-label="Tasa automática"
            />
          </div>

          {rateAuto ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-[rgba(255,255,255,0.1)] bg-[#080810] px-3 py-2.5">
                <p className="text-[11px] text-white/50">1 USD =</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums">
                  {(parseFloat(rate) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.
                </p>
                <p className="mt-0.5 text-[11px] text-white/50">
                  {rateMarket
                    ? `USDT ${rateSource === 'dolarapi' ? '(paralelo)' : 'Binance'} ${(parseFloat(rateMarket) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + ${rateOffset} Bs`
                    : 'Todavía no se ha leído el USDT'}
                  {rateUpdatedAt ? ` · ${new Date(rateUpdatedAt).toLocaleString('es-VE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                </p>
              </div>
              {rateError && (
                <p className="rounded-lg border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-300">
                  {rateError}
                </p>
              )}
              <div>
                <label className="text-xs font-medium text-white/60 mb-2 block">Recargo sobre el USDT</label>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-white/60">+</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={rateOffset}
                    onChange={(e) => setRateOffset(e.target.value)}
                    className="min-w-0 flex-1 bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
                  />
                  <span className="text-xs font-medium text-white/60">Bs.</span>
                  <button
                    type="button"
                    onClick={handleSaveOffset}
                    disabled={savingOffset}
                    aria-label="Guardar recargo"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgba(255,255,255,0.1)] text-white hover:bg-white/5 disabled:opacity-50"
                  >
                    {savingOffset ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRefreshRate}
                disabled={refreshingRate}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {refreshingRate ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Actualizar ahora
              </button>
            </div>
          ) : (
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
          )}
        </div>

        <VesRatePromotionCard regularRate={Number(savedRate || rate)} />

        <div className="admin-card">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#f59e0b] shrink-0">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Descuento por cantidad</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Configura el descuento automático del carrito para tus clientes.
              </p>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-white flex items-center gap-2">
                  Descuento activo
                  {!discountActive && (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-white/20 text-white">APAGADO</span>
                  )}
                </p>
                <p className="text-[11px] text-white/50 mt-0.5">
                  Si lo apagas, nadie recibe el descuento por cantidad (ni clientes normales ni resellers). No afecta a los códigos promocionales.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {savingDiscountActive && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" />}
                <Switch
                  checked={discountActive}
                  onCheckedChange={handleToggleDiscountActive}
                  disabled={savingDiscountActive}
                  aria-label="Activar o desactivar el descuento por cantidad para todos"
                />
              </div>
            </div>

            <div>
              <label htmlFor="discount-min-items" className="text-xs font-medium text-white/60 mb-2 block">
                Mínimo de productos para activar descuento
              </label>
              <input
                id="discount-min-items"
                type="number"
                min="1"
                step="1"
                value={discountMinItems}
                onChange={e => setDiscountMinItems(e.target.value)}
                placeholder="2"
                disabled={!discountActive}
                className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors disabled:opacity-40"
              />
            </div>
            <div>
              <label htmlFor="discount-percentage" className="text-xs font-medium text-white/60 mb-2 block">
                Porcentaje de descuento (%)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="discount-percentage"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={discountPercentage}
                  onChange={e => setDiscountPercentage(e.target.value)}
                  placeholder="10"
                  disabled={!discountActive}
                  className="flex-1 bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors disabled:opacity-40"
                />
                <span className="text-xs font-medium text-white/60 w-6">%</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-white flex items-center gap-2">
                  Incluir a resellers
                  {discountEnabled && (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#22c55e] text-black">INCLUIDOS</span>
                  )}
                </p>
                <p className="text-[11px] text-white/50 mt-0.5">
                  Si lo apagas, los resellers no reciben este descuento. Tus clientes normales siguen recibiéndolo mientras "Descuento activo" esté prendido arriba.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {savingDiscountToggle && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" />}
                <Switch
                  checked={discountEnabled}
                  disabled={savingDiscountToggle || !discountActive}
                  onCheckedChange={handleToggleDiscount}
                  aria-label="Incluir o excluir a los resellers del descuento por cantidad"
                />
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

          <section className="admin-card space-y-3">
            <h3 className="flex items-center gap-2 font-semibold text-sm text-white">
              <Tag className="h-4 w-4 text-amber-400" aria-hidden="true" /> Descuento por pagar con Binance Pay
            </h3>
            <p className="text-xs text-muted-foreground">
              Se aplica a compras y renovaciones elegibles. Si coincide con el descuento por cantidad, se aplica el mayor. Introduce 0 para desactivar el descuento de este método.
            </p>
            <label className="block space-y-1 text-sm">
              <span>Descuento Binance Pay (%)</span>
              <input className="inl" inputMode="decimal" value={binanceDiscount}
                onChange={(event) => setBinanceDiscount(event.target.value)} />
            </label>
            <button type="button" className="admin-btn" disabled={savingBinanceDiscount} onClick={() => void handleSaveBinanceDiscount()}>
              {savingBinanceDiscount ? 'Guardando…' : 'Guardar descuento de Binance Pay'}
            </button>
          </section>
          <div className="admin-card">
            <Link to="/admin-access/promo-codes" className="text-sm font-semibold text-primary hover:underline">
              Administrar códigos promocionales y crédito acumulado
            </Link>
          </div>
        </TabsContent>

        <TabsContent value="messages" className="grid gap-4 lg:grid-cols-2">
          <AdminMessageTemplates />
        <div className="admin-card">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#22c55e] shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">WhatsApp Admin</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Se usa en todos los botones de WhatsApp: soporte, comprobantes y activación de reseller.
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

        <AdminPushCard />

        <div className="admin-card lg:col-span-1">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#1a6fff] shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-white">Notificación a usuarios</h3>
              <p className="text-xs text-white/50 leading-relaxed mt-1">
                Envía un aviso. La página se recargará automáticamente.
              </p>
            </div>
          </div>
          <div className="space-y-3">

            {/* Emoji presets */}
            <div>
              <p className="text-xs font-medium text-white/60 mb-2">Tipo de mensaje</p>
              <div className="flex flex-wrap gap-2">
                {[
                  { emoji: '🔔', label: 'General',    text: '🔔 Aviso general: ' },
                  { emoji: '🎉', label: 'Novedad',    text: '🎉 ¡Novedad! ' },
                  { emoji: '⚠️', label: 'Importante', text: '⚠️ Aviso importante: ' },
                  { emoji: '🛠️', label: 'Manten.',    text: '🛠️ Mantenimiento programado: ' },
                  { emoji: '💰', label: 'Precios',    text: '💰 Actualización de precios: ' },
                ].map(preset => (
                  <button
                    key={preset.emoji}
                    type="button"
                    onClick={() => setPushMessage(preset.text)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white/80 transition-colors"
                  >
                    <span>{preset.emoji}</span>
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Message textarea */}
            <textarea
              value={pushMessage}
              onChange={e => setPushMessage(e.target.value)}
              placeholder="Escribe el mensaje para los usuarios..."
              rows={3}
              className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors resize-none"
            />

            {/* Target selector */}
            <div>
              <p className="text-xs font-medium text-white/60 mb-2">Destinatario</p>
              <div className="flex gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => { setPushTarget('all'); setSelectedUserId(''); }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium transition-colors ${
                    pushTarget === 'all'
                      ? 'bg-primary/20 border-primary text-primary'
                      : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Todos los usuarios
                </button>
                <button
                  type="button"
                  onClick={() => setPushTarget('specific')}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium transition-colors ${
                    pushTarget === 'specific'
                      ? 'bg-primary/20 border-primary text-primary'
                      : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  Usuario específico
                </button>
              </div>

              {pushTarget === 'specific' && (
                <div>
                  {loadingUsers ? (
                    <div className="flex items-center gap-2 text-xs text-white/40 py-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Cargando usuarios...
                    </div>
                  ) : (
                    <select
                      value={selectedUserId}
                      onChange={e => setSelectedUserId(e.target.value)}
                      className="w-full bg-[#080810] border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#1a6fff] transition-colors"
                    >
                      <option value="">Selecciona un usuario...</option>
                      {usersList.map(u => (
                        <option key={u.user_id} value={u.user_id}>
                          {u.display_name || u.email}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSendPush}
              disabled={sendingPush}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {sendingPush ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {pushTarget === 'specific' ? 'Enviar al usuario' : 'Enviar a todos'}
            </button>
          </div>
        </div>

        </TabsContent>

        <TabsContent value="security"><TwoFactorSection /></TabsContent>
        <TabsContent value="support"><SupportPermissions /></TabsContent>
      </Tabs>
    </div>
  );
}

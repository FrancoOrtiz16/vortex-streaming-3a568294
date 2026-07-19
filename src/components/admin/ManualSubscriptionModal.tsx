import { useEffect, useRef, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { getVETDateInputISO, getVETDateString, addVETDays } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';

interface ManualSubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  services: Array<{ id: string; name: string; price: number; plan_type: string | null }>;
}

interface LinkedProfile {
  user_id: string;
  display_name: string | null;
  email: string | null;
}

interface ResellerPriceEntry {
  custom_price: number | null;
  discount_percent: number | null;
}

export function ManualSubscriptionModal({
  isOpen,
  onClose,
  onSuccess,
  services,
}: ManualSubscriptionModalProps) {
  const FORM_STORE_KEY = 'admin_manual_subscription_form_v1';
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(() => {
    if (typeof window === 'undefined') {
      return {
        clientName: '',
        clientEmail: '',
        serviceId: '',
        serviceName: '',
        servicePrice: 0,
        durationLabel: '1 Mes',
        durationDays: 30,
        credentialEmail: '',
        credentialPassword: '',
        profileName: '',
        profilePin: '',
        externalId: '',
        startDate: getVETDateString(),
        expiryDate: getVETDateString(addVETDays(new Date(), 30)),
      };
    }

    try {
      const raw = window.sessionStorage.getItem(FORM_STORE_KEY);
      if (!raw) throw new Error('No stored form');
      return JSON.parse(raw);
    } catch {
      return {
        clientName: '',
        clientEmail: '',
        serviceId: '',
        serviceName: '',
        servicePrice: 0,
        durationLabel: '1 Mes',
        durationDays: 30,
        credentialEmail: '',
        credentialPassword: '',
        profileName: '',
        profilePin: '',
        externalId: '',
        startDate: getVETDateString(),
        expiryDate: getVETDateString(addVETDays(new Date(), 30)),
      };
    }
  });
  const [linkedProfile, setLinkedProfile] = useState<LinkedProfile | null>(null);
  const [isReseller, setIsReseller] = useState(false);
  const [resellerPrices, setResellerPrices] = useState<Record<string, ResellerPriceEntry>>({});
  const [emailStatus, setEmailStatus] = useState<'idle' | 'searching' | 'found' | 'not_found' | 'invalid'>('idle');
  const [emailMessage, setEmailMessage] = useState('');
  const searchTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const email = form.clientEmail.trim().toLowerCase();
    let active = true;

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }

    setLinkedProfile(null);
    setIsReseller(false);
    setResellerPrices({});

    if (!email) {
      setEmailStatus('idle');
      setEmailMessage('');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailStatus('invalid');
      setEmailMessage('Formato de correo no válido');
      return;
    }

    setEmailStatus('searching');
    setEmailMessage('Buscando usuario...');

    searchTimeoutRef.current = window.setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('user_id, display_name, email')
          .eq('email', email)
          .maybeSingle();

        if (!active) return;

        if (error) {
          console.error('[ManualSubscriptionModal] Profile lookup error:', error);
          setEmailStatus('not_found');
          setEmailMessage('Error verificando el correo del cliente');
          return;
        }

        if (!data || !data.user_id) {
          setLinkedProfile(null);
          setIsReseller(false);
          setResellerPrices({});
          setEmailStatus('not_found');
          setEmailMessage('Usuario no encontrado. El cliente debe registrarse en la página primero');
          return;
        }

        setLinkedProfile(data);
        setEmailStatus('found');
        setEmailMessage(`Usuario encontrado: ${data.display_name || data.email}`);
        setForm((prev) => ({
          ...prev,
          clientName: prev.clientName.trim() || data.display_name || data.email || prev.clientName,
        }));

        const supabaseAny = supabase as any;
        const { data: rolesData, error: rolesError } = await supabaseAny
          .from('user_roles')
          .select('role')
          .eq('user_id', data.user_id)
          .eq('role', 'reseller');

        if (!active) return;

        if (rolesError) {
          console.error('[ManualSubscriptionModal] Reseller role lookup error:', rolesError);
          setIsReseller(false);
          setResellerPrices({});
          return;
        }

        const isUserReseller = Array.isArray(rolesData) && rolesData.length > 0;
        setIsReseller(isUserReseller);

        if (!isUserReseller) {
          setResellerPrices({});
          return;
        }

        const { data: pricesData, error: pricesError } = await supabaseAny
          .from('reseller_prices')
          .select('service_id, custom_price, discount_percent')
          .eq('reseller_id', data.user_id);

        if (!active) return;

        if (pricesError) {
          console.error('[ManualSubscriptionModal] Reseller prices lookup error:', pricesError);
          setResellerPrices({});
          return;
        }

        const prices = (pricesData || []) as Array<ResellerPriceEntry & { service_id: string }>;
        const priceMap: Record<string, ResellerPriceEntry> = {};
        prices.forEach((priceRow) => {
          if (priceRow?.service_id) {
            priceMap[priceRow.service_id] = {
              custom_price: priceRow.custom_price,
              discount_percent: priceRow.discount_percent,
            };
          }
        });
        setResellerPrices(priceMap);
      } catch (err) {
        if (!active) return;
        console.error('[ManualSubscriptionModal] Profile lookup catch:', err);
        setEmailStatus('not_found');
        setEmailMessage('Error buscando usuario. Intenta de nuevo');
      }
    }, 300);

    return () => {
      active = false;
      if (searchTimeoutRef.current) {
        window.clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
    };
  }, [form.clientEmail]);

  const getResellerPrice = (serviceId: string, regularPrice: number) => {
    const priceEntry = resellerPrices[serviceId];
    if (!priceEntry) return regularPrice;

    if (priceEntry.custom_price !== null && !Number.isNaN(priceEntry.custom_price)) {
      return priceEntry.custom_price;
    }

    if (priceEntry.discount_percent !== null && !Number.isNaN(priceEntry.discount_percent)) {
      return regularPrice * (1 - priceEntry.discount_percent / 100);
    }

    return regularPrice;
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;

    if (name === 'serviceName') {
      const selectedService = services.find((svc) => svc.id === value) ?? null;
      const planType = selectedService?.plan_type ? String(selectedService.plan_type).trim() : '';
      const durationDays = planType && Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
        ? PLAN_TYPE_TO_DAYS[planType]
        : 0;
      if (selectedService && !durationDays) {
        toast.error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
      }
      const startDate = getVETDateString();
      const expiryDate = durationDays
        ? getVETDateString(addVETDays(new Date(`${startDate}T00:00:00-04:00`), durationDays))
        : '';
      const servicePrice = selectedService
        ? getResellerPrice(selectedService.id, selectedService.price)
        : 0;

      setForm((prev) => ({
        ...prev,
        serviceId: selectedService?.id || '',
        serviceName: selectedService?.name || '',
        servicePrice,
        durationLabel: selectedService?.plan_type || '1 Mes',
        durationDays,
        startDate,
        expiryDate,
      }));
      return;
    }

    setForm((prev) => {
      const next = { ...prev, [name]: value } as typeof prev;

      if (name === 'startDate' && prev.durationDays > 0) {
        const baseDate = new Date(`${value}T00:00:00-04:00`);
        next.expiryDate = getVETDateString(addVETDays(baseDate, prev.durationDays));
      }

      return next;
    });
  };

  useEffect(() => {
    if (!form.serviceId) return;

    const selectedService = services.find((svc) => svc.id === form.serviceId);
    if (!selectedService) return;

    const nextPrice = getResellerPrice(selectedService.id, selectedService.price);
    if (nextPrice !== form.servicePrice) {
      setForm((prev) => ({
        ...prev,
        servicePrice: nextPrice,
      }));
    }
  }, [form.serviceId, form.servicePrice, resellerPrices, services]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(FORM_STORE_KEY, JSON.stringify(form));
  }, [form]);

  const clearPersistedForm = () => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.removeItem(FORM_STORE_KEY);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (!form.clientEmail.trim()) {
        toast.error('El correo del cliente es requerido. Debe ser un usuario registrado.');
        setLoading(false);
        return;
      }

      if (!linkedProfile?.user_id) {
        toast.error('El cliente debe estar vinculado a un usuario registrado antes de crear la suscripción.');
        setLoading(false);
        return;
      }

      if (!form.serviceName.trim()) {
        toast.error('Debes seleccionar un servicio');
        setLoading(false);
        return;
      }

      const selectedService = services.find((svc) => svc.id === form.serviceId) ||
        (form.serviceName ? services.find((svc) => svc.name === form.serviceName) : null);

      const planType = selectedService?.plan_type ? String(selectedService.plan_type).trim() : '';
      if (!planType) {
        toast.error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
        setLoading(false);
        return;
      }

      const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
        ? PLAN_TYPE_TO_DAYS[planType]
        : null;
      if (!durationDays || durationDays <= 0) {
        toast.error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.');
        setLoading(false);
        return;
      }
      const startDate = form.startDate || getVETDateString();
      const approvalDate = new Date(startDate);
      const autoCalculatedExpiryDate = calculateNextRenewal({
        isFirstApproval: true,
        currentExpiry: null,
        durationDays,
        approvalDate,
      });
      const expiryDate = form.expiryDate || getVETDateString(autoCalculatedExpiryDate);

      const payload = {
        user_id: linkedProfile.user_id,
        service_id: form.serviceId || null,
        service_name: form.serviceName,
        status: 'active',
        subscription_code: form.externalId || null,
        profile_name: form.profileName || null,
        profile_pin: form.profilePin || null,
        duration_days: durationDays,
        last_renewal: getVETDateInputISO(startDate),
        next_renewal: getVETDateInputISO(expiryDate),
      };

      const { data: newSub, error } = await supabase
        .from('subscriptions')
        .insert([payload])
        .select('id')
        .single();

      if (error) throw error;

      const { error: paymentHistoryError } = await supabase
        .from('payment_history')
        .insert({
          user_id: linkedProfile.user_id,
          subscription_id: newSub.id,
          amount: form.servicePrice || 0,
          status: 'approved',
          is_renewal: false,
          notes: JSON.stringify({
            approved_at: new Date().toISOString(),
            source: 'ManualSubscriptionModal',
          }),
        });

      if (paymentHistoryError) {
        console.error('[ManualSubscriptionModal] Error registrando en payment_history:', paymentHistoryError);
        toast.error('Suscripción creada, pero no se pudo registrar el pago inicial. Contacta soporte técnico.');
      }

      if (form.credentialEmail || form.credentialPassword) {
        const { error: credError } = await supabase.rpc('set_subscription_credentials', {
          _subscription_id: newSub.id,
          _credential_email: form.credentialEmail || null,
          _credential_password: form.credentialPassword || null,
        });
        if (credError) {
          console.error('[ManualSubscriptionModal] Error guardando credenciales cifradas:', credError);
          toast.error('Suscripción creada, pero no se pudieron guardar las credenciales cifradas. Edítalas desde el panel de suscripciones.');
        }
      }

      toast.success(`✅ Suscripción manual creada para ${form.clientName}`);
      onSuccess();
      onClose();
      clearPersistedForm();
      setForm({
        clientName: '',
        clientEmail: '',
        serviceId: '',
        serviceName: '',
        servicePrice: 0,
        durationLabel: '1 Mes',
        durationDays: 30,
        credentialEmail: '',
        credentialPassword: '',
        profileName: '',
        profilePin: '',
        externalId: '',
        startDate: getVETDateString(),
        expiryDate: getVETDateString(addVETDays(new Date(), 30)),
      });
      setLinkedProfile(null);
      setEmailStatus('idle');
      setEmailMessage('');
    } catch (err: any) {
      console.error('[ManualSubscriptionModal] Error:', err);
      toast.error(err?.message || 'Error al crear la suscripción manual');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4 sm:px-6">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-slate-950 border border-white/10 rounded-xl shadow-2xl p-6 sm:p-8 mx-auto flex flex-col items-center">
        <div className="w-full flex items-center justify-between mb-6 gap-4">
          <h2 className="w-full text-xl font-bold text-white text-center">Nueva Suscripción Manual</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-white/10 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="w-full space-y-4 flex flex-col items-center">
          {/* Información del Cliente */}
          <div
            className="w-full rounded-xl p-4 space-y-3 text-center"
            style={{ background: 'linear-gradient(135deg, #0f1f3a, #14284a)', border: '1px solid #3B82F6' }}
          >
            <h3 className="text-sm font-semibold text-center" style={{ color: '#7cb3ff' }}>👤 Información del Cliente</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 justify-center">
              <input
                type="text"
                name="clientName"
                placeholder="Nombre del cliente"
                value={form.clientName}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                required
              />
              <div className="space-y-2">
                <input
                  type="email"
                  name="clientEmail"
                  placeholder="Correo del Cliente"
                  value={form.clientEmail}
                  onChange={handleChange}
                  className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  required
                />
                {emailMessage && (
                  <p
                    className={`text-sm ${
                      emailStatus === 'found'
                        ? 'text-emerald-400'
                        : emailStatus === 'searching'
                        ? 'text-slate-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {emailMessage}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Servicio y Fechas */}
          <div
            className="w-full rounded-xl p-4 space-y-3 text-center"
            style={{ background: 'linear-gradient(135deg, #241536, #2c1a42)', border: '1px solid #8B5CF6' }}
          >
            <h3 className="text-sm font-semibold text-center" style={{ color: '#c4a8f0' }}>📦 Servicio y Vigencia</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-end justify-center">
              <select
                name="serviceName"
                value={form.serviceId || ''}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500"
                required
              >
                <option value="">Seleccionar servicio</option>
                {services.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name} {svc.plan_type ? `· ${svc.plan_type}` : ''}
                  </option>
                ))}
              </select>
              <div className="relative w-full">
                <input
                  type="text"
                  name="servicePrice"
                  value={form.servicePrice ? `$${form.servicePrice.toFixed(2)}` : ''}
                  readOnly
                  placeholder="Precio auto"
                  className="w-full px-3 py-2 bg-slate-800/70 border border-white/10 rounded-lg text-emerald-300 focus:outline-none"
                />
                {isReseller && form.serviceId && (
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-white">
                    PRECIO RESELLER
                  </span>
                )}
              </div>
              <input
                type="text"
                name="durationLabel"
                value={form.durationLabel || '1 Mes'}
                readOnly
                placeholder="Duración auto"
                className="w-full px-3 py-2 bg-slate-800/70 border border-white/10 rounded-lg text-sky-300 focus:outline-none"
              />
              <input
                type="date"
                name="startDate"
                value={form.startDate}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500"
              />
              <input
                type="date"
                name="expiryDate"
                value={form.expiryDate}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Credenciales del Servicio */}
          <div
            className="w-full rounded-xl p-4 space-y-3 text-center"
            style={{ background: 'linear-gradient(135deg, #332411, #3d2b12)', border: '1px solid #F59E0B' }}
          >
            <h3 className="text-sm font-semibold text-center" style={{ color: '#f0c37a' }}>🔒 Credenciales del Servicio</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 justify-center">
              <input
                type="email"
                name="credentialEmail"
                placeholder="Email/Usuario de la cuenta"
                value={form.credentialEmail}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                name="credentialPassword"
                placeholder="Contraseña"
                value={form.credentialPassword}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                name="externalId"
                placeholder="ID-Externo (solo admin)"
                value={form.externalId}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                name="profileName"
                placeholder="Nombre de perfil (opcional)"
                value={form.profileName}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                name="profilePin"
                placeholder="PIN/Código (opcional)"
                value={form.profilePin}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Botones */}
          <div className="w-full flex flex-col sm:flex-row gap-3 pt-4 justify-center items-center">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition"
              disabled={loading}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 text-white rounded-lg transition flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #3B82F6, #1a5fd6)' }}
              disabled={loading || emailStatus !== 'found'}
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? 'Creando...' : 'Crear Suscripción'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

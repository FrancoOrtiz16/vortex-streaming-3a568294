import { useEffect, useRef, useState } from 'react';
import { Loader2, User, Package, Lock, Copy, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { getVETDateInputISO, getVETDateString, addVETDays } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface ManualSubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  services: Array<{ id: string; name: string; price: number; plan_type: string | null; category: string | null }>;
}

interface ComboIncludedService {
  id: string;
  name: string;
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
        isTrial: false,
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
      const parsed = JSON.parse(raw);
      return { isTrial: false, ...parsed };
    } catch {
      return {
        clientName: '',
        clientEmail: '',
        serviceId: '',
        serviceName: '',
        servicePrice: 0,
        isTrial: false,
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
  const [comboIncludedServices, setComboIncludedServices] = useState<ComboIncludedService[]>([]);
  const [loadingComboItems, setLoadingComboItems] = useState(false);
  const searchTimeoutRef = useRef<number | null>(null);
  // Solo visual: mostrar/ocultar contraseña y opciones poco usadas.
  const [showPassword, setShowPassword] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const isCombo = comboIncludedServices.length > 0;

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

  const selectService = (serviceId: string) => {
    const selectedService = services.find((svc) => svc.id === serviceId) ?? null;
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

    setComboIncludedServices([]);

    if (selectedService?.category === 'Combos') {
      setLoadingComboItems(true);
      Promise.resolve(
        supabase
          .from('combo_items')
          .select('included_service_id, sort_order, services:included_service_id(id, name)')
          .eq('combo_service_id', selectedService.id)
          .order('sort_order', { ascending: true }),
      )
        .then(({ data, error }) => {
          if (error) {
            console.error('[ManualSubscriptionModal] Error fetching combo_items:', error);
            toast.error('No se pudieron cargar los servicios incluidos en el combo.');
            return;
          }
          const included = (data || [])
            .map((item: any) => item.services ? { id: item.services.id, name: item.services.name } : null)
            .filter(Boolean) as ComboIncludedService[];
          if (included.length === 0) {
            toast.error('Este combo no tiene servicios configurados en el catálogo (combo_items). Configúralo antes de continuar.');
          }
          setComboIncludedServices(included);
        })
        .finally(() => setLoadingComboItems(false));
    }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;

    setForm((prev) => {
      const next = { ...prev, [name]: value } as typeof prev;

      if (name === 'startDate' && prev.durationDays > 0) {
        const baseDate = new Date(`${value}T00:00:00-04:00`);
        next.expiryDate = getVETDateString(addVETDays(baseDate, prev.durationDays));
      }

      return next;
    });
  };

  const handleTrialToggle = (checked: boolean) => {
    setForm((prev) => ({ ...prev, isTrial: checked }));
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

  const handleSubmit = async () => {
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

      if (selectedService?.category === 'Combos' && comboIncludedServices.length === 0) {
        toast.error('Este combo no tiene servicios configurados en el catálogo. Configúralo antes de continuar.');
        setLoading(false);
        return;
      }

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
        toast.error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año, 18 Meses.');
        setLoading(false);
        return;
      }
      const startDate = form.startDate || getVETDateString();
      const approvalDate = new Date(`${startDate}T00:00:00-04:00`);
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
        profile_name: isCombo ? null : (form.profileName || null),
        profile_pin: isCombo ? null : (form.profilePin || null),
        duration_days: durationDays,
        last_renewal: getVETDateInputISO(startDate),
        next_renewal: getVETDateInputISO(expiryDate),
        // Sin esto, la suscripción quedaba con custom_price NULL y el
        // panel (AdminSubscriptionsNew, SalesSection) mostraba "Ganancia"
        // calculada contra el precio de catálogo/reseller vigente en vez
        // del precio real que se tipeó acá — el trigger de precio no lo
        // pisa porque quien inserta es un admin (auth.uid() con rol admin).
        // `?? null` en vez de `|| null`: un precio de $0 (prueba gratuita,
        // o un servicio con precio de catálogo en 0) es un valor válido,
        // no "sin precio" — con `||` quedaba NULL y el panel recalculaba
        // la ganancia contra el precio de catálogo vigente en vez de $0.
        custom_price: form.isTrial ? 0 : (form.servicePrice ?? null),
        is_trial: form.isTrial,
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
          amount: form.isTrial ? 0 : (form.servicePrice ?? 0),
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

      if (isCombo) {
        const itemsToInsert = comboIncludedServices.map((includedService, index) => ({
          subscription_id: newSub.id,
          service_id: includedService.id,
          service_name: includedService.name,
          sort_order: index,
        }));

        const { error: comboItemsError } = await supabase
          .from('combo_subscription_items')
          .insert(itemsToInsert);

        if (comboItemsError) {
          console.error('[ManualSubscriptionModal] Error creando combo_subscription_items:', comboItemsError);
          toast.error('Suscripción creada, pero no se pudieron registrar los servicios del combo. Contacta soporte técnico.');
        }
      } else if (form.credentialEmail || form.credentialPassword) {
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
        isTrial: false,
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
      setComboIncludedServices([]);
    } catch (err: any) {
      console.error('[ManualSubscriptionModal] Error:', err);
      toast.error(err?.message || 'Error al crear la suscripción manual');
    } finally {
      setLoading(false);
    }
  };

  const inputClass = "w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary transition";

  const copyValue = (value: string, label: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copiado`),
      () => toast.error('No se pudo copiar'),
    );
  };

  const iconBtnClass = 'grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white';
  const showExtra = showMore || Boolean(form.externalId);

  return (
    <AdminDrawer
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Nueva suscripción manual"
      context="Para un cliente ya registrado en la tienda."
      footer={
        <>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={loading || emailStatus !== 'found'}
            className="admin-btn primary flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {loading ? 'Creando...' : 'Crear suscripción'}
          </button>
          <button type="button" onClick={onClose} className="admin-btn" disabled={loading}>Cancelar</button>
        </>
      }
    >
      <DrawerSection icon={User} title="Cliente">
        <DrawerField label="Correo del cliente" full>
          <input
            type="email"
            name="clientEmail"
            placeholder="correo@cliente.com"
            value={form.clientEmail}
            onChange={handleChange}
            className={inputClass}
            required
          />
          {emailMessage && (
            <p
              className={`mt-1 flex min-w-0 items-center gap-1 text-xs ${
                emailStatus === 'found'
                  ? 'text-emerald-400'
                  : emailStatus === 'searching'
                  ? 'text-[#647086]'
                  : 'text-amber-300'
              }`}
            >
              {emailStatus === 'found' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
              {emailStatus === 'searching' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />}
              <span className="min-w-0">{emailMessage}</span>
            </p>
          )}
        </DrawerField>
        <DrawerField label="Nombre del cliente" full>
          <input
            type="text"
            name="clientName"
            placeholder="Nombre del cliente"
            value={form.clientName}
            onChange={handleChange}
            className={inputClass}
            required
          />
        </DrawerField>
      </DrawerSection>

      <DrawerSection
        icon={Package}
        title="Servicio y vigencia"
        aside={form.serviceId ? (form.isTrial ? 'Gratis' : `$${Number(form.servicePrice || 0).toFixed(2)}`) : undefined}
      >
        <DrawerField label="Servicio" full>
          <Select value={form.serviceId || ''} onValueChange={selectService}>
            <SelectTrigger className={inputClass}>
              <SelectValue placeholder="Seleccionar servicio" />
            </SelectTrigger>
            <SelectContent className="z-[60]">
              {services.map((svc) => (
                <SelectItem key={svc.id} value={svc.id}>
                  {svc.name} {svc.plan_type ? `· ${svc.plan_type}` : ''} · ${svc.price.toFixed(2)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {loadingComboItems && (
            <p className="mt-1 flex items-center gap-1 text-xs text-[#647086]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando servicios del combo...
            </p>
          )}
          {isCombo && (
            <p className="mt-1 text-xs text-emerald-400">
              Combo con {comboIncludedServices.length} servicio(s): {comboIncludedServices.map((s) => s.name).join(', ')}
            </p>
          )}
        </DrawerField>
        <div className="full">
          <label>Tipo</label>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
            {[
              { value: false, label: 'Pagada', on: 'border-emerald-400/45 bg-emerald-400/[0.1] text-emerald-400' },
              { value: true, label: 'Prueba gratis', on: 'border-cyan-400/45 bg-cyan-400/[0.1] text-cyan-300' },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => handleTrialToggle(opt.value)}
                aria-pressed={form.isTrial === opt.value}
                className={`h-9 rounded-[10px] border px-1 text-[12.5px] font-semibold transition ${
                  form.isTrial === opt.value ? opt.on : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {form.isTrial && (
            <p className="mt-1 text-xs text-[#647086]">Precio $0 · no cuenta como venta hasta que se renueve pagada.</p>
          )}
        </div>
        <DrawerField label="Precio">
          <div className="relative">
            <input
              type="text"
              value={form.isTrial ? 'Gratis (prueba)' : (form.servicePrice ? `$${form.servicePrice.toFixed(2)}` : '')}
              readOnly
              placeholder="Automático"
              className={`${inputClass} ${form.isTrial ? 'text-cyan-300' : 'text-emerald-300'} ${isReseller && form.serviceId && !form.isTrial ? '!pr-[76px]' : ''}`}
            />
            {isReseller && form.serviceId && !form.isTrial && (
              <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-violet-400/40 bg-violet-500/[0.15] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-violet-300">
                Reseller
              </span>
            )}
          </div>
        </DrawerField>
        <DrawerField label="Duración">
          <input
            type="text"
            value={form.durationLabel || '1 Mes'}
            readOnly
            placeholder="Automática"
            className={`${inputClass} text-sky-300`}
          />
        </DrawerField>
        <DrawerField label="Inicio">
          <input
            type="date"
            name="startDate"
            value={form.startDate}
            onChange={handleChange}
            className={inputClass}
          />
        </DrawerField>
        <DrawerField label="Vencimiento">
          <input
            type="date"
            name="expiryDate"
            value={form.expiryDate}
            onChange={handleChange}
            className={inputClass}
          />
        </DrawerField>
      </DrawerSection>

      <DrawerSection icon={Lock} title="Acceso">
        {isCombo ? (
          <div className="full">
            <p className="text-xs text-[#647086]">
              Las credenciales, perfil y PIN de cada servicio del combo ({comboIncludedServices.map((s) => s.name).join(', ')}) se asignan después, desde "Editar suscripción".
            </p>
          </div>
        ) : (
          <>
            <DrawerField label="Email de acceso" full>
              <div className="relative">
                <input
                  type="email"
                  name="credentialEmail"
                  placeholder="email@servicio.com"
                  value={form.credentialEmail}
                  onChange={handleChange}
                  className={`${inputClass} !pr-10`}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => copyValue(form.credentialEmail, 'Correo')}
                  aria-label="Copiar correo"
                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 ${iconBtnClass}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </DrawerField>
            <DrawerField label="Contraseña" full>
              <div className="relative">
                <input
                  type="text"
                  name="credentialPassword"
                  placeholder="Contraseña"
                  value={form.credentialPassword}
                  onChange={handleChange}
                  className={`${inputClass} !pr-[68px] ${showPassword ? '' : '[-webkit-text-security:disc]'}`}
                  autoComplete="off"
                  spellCheck={false}
                />
                <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className={iconBtnClass}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyValue(form.credentialPassword, 'Contraseña')}
                    aria-label="Copiar contraseña"
                    className={iconBtnClass}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </DrawerField>
            <DrawerField label="Nombre del perfil">
              <input
                type="text"
                name="profileName"
                placeholder="Perfil 1"
                value={form.profileName}
                onChange={handleChange}
                className={inputClass}
              />
            </DrawerField>
            <DrawerField label="PIN">
              <input
                type="text"
                name="profilePin"
                placeholder="1234"
                value={form.profilePin}
                onChange={handleChange}
                className={inputClass}
              />
            </DrawerField>
          </>
        )}
        {showExtra ? (
          <DrawerField label="ID externo (solo admin)" full>
            <input
              type="text"
              name="externalId"
              placeholder="ID externo"
              value={form.externalId}
              onChange={handleChange}
              className={inputClass}
            />
          </DrawerField>
        ) : (
          <div className="full">
            <button type="button" onClick={() => setShowMore(true)} className="text-xs font-semibold text-[#5aaeff] hover:underline">
              Más opciones <span className="font-medium text-[#647086]">(ID externo)</span>
            </button>
          </div>
        )}
      </DrawerSection>
    </AdminDrawer>
  );
}

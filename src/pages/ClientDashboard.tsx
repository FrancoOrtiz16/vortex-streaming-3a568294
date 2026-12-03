import React, { useState, useEffect, useRef, useCallback, ElementType } from 'react';
import { useSEO } from '@/hooks/useSEO';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Clock, CheckCircle, RefreshCw, Eye, EyeOff, Loader2, AlertCircle, ChevronDown, Gift, Check, LogOut, ShoppingBag, Tv, Copy, Key } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CredentialService from '@/components/services/CredentialService';
import { ProfileNameEditor } from '@/components/services/ProfileNameEditor';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { getUserSubscriptions } from '@/integrations/supabase/subscriptions-helpers';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { useCart } from '@/hooks/useCart';
import { CartProduct } from '@/store/cartStore';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { useProducts } from '@/hooks/useProducts';
import { getServiceStyles } from '@/lib/serviceStyles';
import ServiceLogo from '@/components/shop/ServiceLogo';

interface Subscription {
  id: string;
  service_id?: string | null;
  service_name: string;
  status: string;
  next_renewal?: string;
  credential_email?: string | null;
  credential_password?: string | null;
  profile_name?: string | null;
  profile_pin?: string | null;
  created_at: string;
}

interface ComboItem {
  id: string;
  service_name: string;
  credential_email: string | null;
  credential_password: string | null;
  profile_name: string | null;
  profile_pin: string | null;
}

interface Order {
  id: string;
  product_name: string;
  status: string;
  total: number;
  created_at: string;
  isRenewal?: boolean;
  subscriptionId?: string | null;
}

interface Service {
  id: string;
  name: string;
  price: number;
  image_url: string;
  plan_type: string;
  duration_days: number;
  is_available: boolean;
}

const statusConfig: Record<string, { label: string; icon: ElementType; className: string }> = {
  pending: { label: 'Pendiente', icon: Clock, className: 'text-amber-400' },
  completed: { label: 'Completado', icon: CheckCircle, className: 'text-emerald-400' },
  paid: { label: 'Pagado', icon: CheckCircle, className: 'text-primary' },
  procesando_credenciales: { label: 'Pendiente de Credenciales', icon: Clock, className: 'text-blue-400' },
  confirmed: { label: 'Confirmado', icon: CheckCircle, className: 'text-emerald-400' },
  approved: { label: 'Aprobado', icon: CheckCircle, className: 'text-emerald-400' },
  'Aprobado/Confirmado': { label: 'Aprobado', icon: CheckCircle, className: 'text-emerald-400' },
};

interface ComboItemCredential {
  id: string;
  service_name: string;
  credential_email: string | null;
  credential_password: string | null;
  profile_name: string | null;
  profile_pin: string | null;
}

const ComboCredentialButton: React.FC<{
  item: ComboItemCredential;
  subscriptionId: string;
  allowProfileEdit: boolean;
  onProfileSaved: (name: string) => void;
}> = ({ item, subscriptionId, allowProfileEdit, onProfileSaved }) => {
  const [open, setOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const hasCredentials = !!item.credential_email;

  if (!hasCredentials) {
    return (
      <span className="text-xs text-amber-400 font-medium">⏳ Pendiente</span>
    );
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold
            bg-cyan-500/20 text-cyan-300 border border-cyan-500/50
            hover:bg-cyan-500/30 transition-all duration-200"
      >
        🔑 Ver
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="flex-row items-center gap-3 space-y-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
              <Key className="h-5 w-5" aria-hidden="true" />
            </span>
            <DialogTitle className="min-w-0 break-words">
              {item.service_name}
            </DialogTitle>
          </DialogHeader>
          <div className="min-w-0 overflow-hidden rounded-[14px] border border-[#283042] bg-[#0f131b]">
            {[
              { label: 'Usuario/Correo', value: item.credential_email, isPass: false },
              { label: 'Contraseña', value: item.credential_password, isPass: true, show: showPassword, toggle: () => setShowPassword(v => !v) },
              { label: 'Perfil', value: item.profile_name, isPass: false },
              { label: 'PIN', value: item.profile_pin, isPass: true, show: showPin, toggle: () => setShowPin(v => !v) },
            ].map(({ label, value, isPass, show, toggle }) => (
              value ? (
                <div key={label} className="border-b border-[#1c2230] px-3.5 py-3 last:border-b-0">
                  <p className="text-[12px] font-medium text-[#98a1b3]">{label}</p>
                  <div className="mt-1 flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => { if (value) { navigator.clipboard.writeText(value); toast.success('¡Copiado!'); } }}
                      title="Toca para copiar"
                      className="group flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-[#283042] bg-white/[0.03] px-3 text-left font-mono text-[14px] text-white transition-colors hover:bg-white/[0.07]"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {isPass && !show ? '•'.repeat(Math.min(value.length, 16)) : value}
                      </span>
                      <Copy className="h-4 w-4 shrink-0 text-[#647086] transition-colors group-hover:text-white" aria-hidden="true" />
                    </button>
                    {isPass && (
                      <button
                        type="button"
                        onClick={toggle}
                        aria-label={show ? 'Ocultar' : 'Mostrar'}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-[#283042] bg-white/[0.03] text-[#98a1b3] transition-colors hover:bg-white/[0.08] hover:text-white"
                      >
                        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                </div>
              ) : null
            ))}
          </div>
          {allowProfileEdit && (
            <ProfileNameEditor subscriptionId={subscriptionId} comboItemId={item.id}
              name={item.profile_name} onSaved={onProfileSaved} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

const parseOrderDisplay = (order: Order): {
  serviceName: string;
  planType: string;
  isRenewal: boolean;
  date: string;
} => {
  const name = order.product_name || '';
  const isRenewal = order.isRenewal ?? name.toLowerCase().includes('renovaci');

  const cleanName = name
    .replace(/\s*\(Renovaci[oó]n:[^)]*\)/gi, '')
    .replace(/\s*x\d+$/i, '')
    .trim();

  const planMatch = cleanName.match(/\(([^)]+)\)\s*$/);
  const planType = planMatch ? planMatch[1] : '';
  const serviceName = cleanName.replace(/\s*\([^)]+\)\s*$/, '').trim();

  return {
    serviceName: serviceName || cleanName,
    planType,
    isRenewal,
    date: new Date(order.created_at).toLocaleDateString('es-VE', {
      timeZone: 'America/Caracas',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }),
  };
};

const ClientDashboard = () => {
  useSEO({
    title: 'Mi panel | Vortex',
    description: 'Tu panel de cliente en Vortex.',
    path: '/dashboard',
    noindex: true,
  });
  const { user, loading: authLoading, signOut } = useAuth();
  // Catálogo (logos, colores y duración de cada servicio para las tarjetas).
  const { products } = useProducts();
  const navigate = useNavigate();
  const location = useLocation();
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const isMountedRef = useRef(true);
  // Mismo dato que ve el carrito (cartStore.ts vía useCart) — antes esta
  // pantalla hacía su propio fetch de getOwnerPendingDiscount() y quedó
  // desincronizada del carrito cuando se centralizó ahí (ver
  // ownerCreditDecision/OwnerCreditOfferModal en CartPage.tsx).
  const { addItem, ownerCreditPercentage } = useCart();

  const [renewing, setRenewing] = useState<string | null>(null);
  const [comboItemsMap, setComboItemsMap] = useState<Record<string, ComboItem[]>>({});
  const [comboGroups, setComboGroups] = useState<Map<string, string[]>>(new Map());
  const [expandedCombos, setExpandedCombos] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<'services' | 'history'>('services');
  // anchorId → [subscriptionId1, subscriptionId2, ...]

  const [subsInCombos, setSubsInCombos] = useState<Set<string>>(new Set());
  // IDs de suscripciones que son miembros (no anchor) de un combo

  const loadDashboardData = useCallback(async () => {
    if (!user?.id || !isMountedRef.current) return;

    setLoading(true);
    // CORRECCIÓN 1: Timeout AGRESIVO de 2 segundos en lugar de 8 para NO bloquear la UI
    const timeoutId = setTimeout(() => {
      if (isMountedRef.current) {
        console.warn('[ClientDashboard] ⚠️ TIMEOUT DE SEGURIDAD: Forzando renderizado después de 2s');
        setLoading(false);
      }
    }, 2000);
    console.debug('[ClientDashboard] Loading data for user:', user.id);

    try {
      // CORRECCIÓN 2: LIMPIEZA QUIRÚRGICA - Eliminar lectura de tabla 'services'
      const [{ data: subsData, error: subsError }, ordersRes, binanceHistory] = await Promise.all([
        getUserSubscriptions(user.id),
        supabase.from('orders').select('id, product_name, status, total, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('payment_history').select('id, amount, created_at, is_renewal, subscription_id')
          .eq('user_id', user.id).eq('status', 'approved').not('merchant_payment_id', 'is', null)
          .order('created_at', { ascending: false }),
      ]);

      if (!isMountedRef.current) return;

      if (subsError) {
        console.error('[ClientDashboard] Subscriptions query error:', subsError);
        if (!(subsError?.status === 400 || subsError?.code === 400 || subsError?.code === 'PGRST204')) {
          toast.error('Error cargando suscripciones');
        }
        setSubs([]);
      } else {
        setSubs((subsData as Subscription[]) || []);

        const loadedSubs = (subsData as Subscription[]) || [];
        if (loadedSubs.length > 0) {
          // Un solo RPC batch en vez de uno por suscripción (antes: N
          // llamadas para N suscripciones, aunque la mayoría no sean
          // combos) — la RPC filtra sola a las propias de este usuario.
          const subIds = loadedSubs.map(s => s.id);
          const { data: comboCredsData, error: comboCredsError } = await supabase.rpc(
            'get_combo_items_credentials_batch',
            { _subscription_ids: subIds },
          );

          if (comboCredsError) {
            console.error('[ClientDashboard] Error cargando credenciales de combo:', comboCredsError);
          } else {
            const grouped: Record<string, ComboItem[]> = {};
            (comboCredsData as Array<{
              subscription_id: string | null;
              id: string;
              service_name: string;
              credential_email: string | null;
              credential_password: string | null;
              profile_name: string | null;
              profile_pin: string | null;
            }> || []).forEach((row) => {
              if (!row.subscription_id) return;
              (grouped[row.subscription_id] ??= []).push({
                id: row.id,
                service_name: row.service_name,
                credential_email: row.credential_email,
                credential_password: row.credential_password,
                profile_name: row.profile_name,
                profile_pin: row.profile_pin,
              });
            });
            setComboItemsMap(grouped);
          }
        }

        // Detectar y agrupar suscripciones de combos
        if (loadedSubs.length > 0) {
          const subIds = loadedSubs.map((s) => s.id);

          const { data: comboItems } = await supabase
            .from('combo_subscription_items')
            .select('combo_subscription_id, subscription_id, service_name')
            .in('subscription_id', subIds);

          const anchorToSubs = new Map<string, string[]>();
          const inCombos = new Set<string>();

          for (const item of comboItems || []) {
            if (!anchorToSubs.has(item.combo_subscription_id)) {
              anchorToSubs.set(item.combo_subscription_id, []);
            }
            anchorToSubs.get(item.combo_subscription_id)!.push(item.subscription_id);
            inCombos.add(item.subscription_id);
          }

          setComboGroups(anchorToSubs);
          setSubsInCombos(inCombos);
        }
      }

      if (binanceHistory.error) console.warn('[ClientDashboard] Binance order history:', binanceHistory.error.code);
      const names = new Map(((subsData as Subscription[] | null) ?? []).map((sub) => [sub.id, sub.service_name]));
      const binanceOrders: Order[] = (binanceHistory.data ?? []).map((payment) => ({
        id: `binance-${payment.id}`,
        product_name: (payment.subscription_id && names.get(payment.subscription_id)) || 'Servicio pagado con Binance Pay',
        status: 'paid',
        total: payment.amount,
        created_at: payment.created_at,
        isRenewal: payment.is_renewal === true,
        subscriptionId: payment.subscription_id,
      }));
      setOrders([...(ordersRes.data ?? []), ...binanceOrders].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));

      if (isMountedRef.current) clearTimeout(timeoutId);
      
      // Las credenciales se cargan bajo demanda desde CredentialService para no bloquear el dashboard.
    } catch (err) {
      if (!isMountedRef.current) return;
      console.error('[ClientDashboard] Data loading error:', err);
      toast.error('Error cargando datos');
    } finally {
      if (isMountedRef.current) {
        clearTimeout(timeoutId);
        setLoading(false);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    isMountedRef.current = true;

    if (!authLoading && !user) {
      navigate('/auth', {
        replace: true,
        state: { from: location.pathname + location.search },
      });
      return;
    }

    if (user && user.id) {
      loadDashboardData();
      return () => {
        isMountedRef.current = false;
      };
    }

    return () => {
      isMountedRef.current = false;
    };
  }, [user?.id, authLoading, navigate, loadDashboardData]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`orders-user-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'orders', filter: `user_id=eq.${user.id}` },
        (payload) => {
          console.debug('[ClientDashboard] Realtime order insert:', payload);
          loadDashboardData();
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `user_id=eq.${user.id}` },
        (payload) => {
          console.debug('[ClientDashboard] Realtime order update:', payload);
          loadDashboardData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${user.id}` },
        (payload) => {
          console.debug('[ClientDashboard] Realtime subscription change:', payload);
          loadDashboardData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, loadDashboardData]);

  useEffect(() => {
    const loadPhone = async () => {
      if (!user?.id) return;
      try {
        const phone = await fetchProfileWhatsAppPhone(user.id);
        setProfilePhone(phone);
      } catch (err) {
        console.warn('[ClientDashboard] Error fetching profile phone', err);
        setProfilePhone(null);
      }
    };
    loadPhone();
  }, [user?.id]);

  const normalizeServicePrefix = (name: string) => {
    const cleaned = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return cleaned.length >= 4 ? cleaned.slice(0, 4) : cleaned.padEnd(4, 'X');
  };

  const statusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
      case 'expired':
        return 'bg-destructive/20 text-destructive border-destructive/30';
      case 'pending_approval':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
      case 'pending':
        return 'bg-slate-700/40 text-slate-200 border-slate-700/30';
      case 'procesando_credenciales':
      case 'confirmed':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      default:
        return 'bg-muted/20 text-muted-foreground border-muted/30';
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'active':
        return 'Activo';
      case 'expired':
        return 'Vencido';
      case 'pending_approval':
        return 'Pendiente';
      case 'pending':
        return 'En espera';
      case 'procesando_credenciales':
        return 'Pendiente de Credenciales';
      case 'confirmed':
        return 'Confirmado';
      default:
        return status;
    }
  };


  interface SupabaseServiceRow {
    id: string;
    name: string;
    price: number | string | null;
    image_url?: string | null;
    plan_type?: string | null;
    duration_days?: number | string | null;
    is_available: boolean;
  }

  const fetchServiceByName = async (serviceName: string): Promise<Service | null> => {
    if (!serviceName) return null;

    const normalizedName = serviceName.trim();
    const { data, error } = await supabase
      .from('services')
      .select('id, name, price, image_url, plan_type, duration_days, is_available')
      .ilike('name', `%${normalizedName}%`)
      .limit(1);

    if (error) {
      console.error('[ClientDashboard] fetchServiceByName error:', error);
      return null;
    }

    const serviceRow = (data as SupabaseServiceRow[] | null)?.[0];
    if (!serviceRow) return null;

    return {
      id: serviceRow.id,
      name: serviceRow.name,
      price: Number(serviceRow.price ?? 0),
      image_url: serviceRow.image_url ?? '/logo192.png',
      plan_type: serviceRow.plan_type ?? null,
      duration_days: Number((serviceRow as any).duration_days ?? 30),
      is_available: serviceRow.is_available,
    };
  };

  const handleRenew = async (sub: Subscription) => {
    if (!user) return;
    const uniqueServiceId = `VORTEX-${sub.id.slice(0, 8).toUpperCase()}`;
    setRenewing(sub.id);

    try {
      let service: Service | null = null;

      // Prioridad: buscar por service_id para obtener el plan exacto
      // (precio y plan_type correctos, sin ambigüedad por nombre)
      if (sub.service_id) {
        const { data: svcData, error: svcError } = await supabase
          .from('services')
          .select('id, name, price, image_url, plan_type, duration_days, is_available')
          .eq('id', sub.service_id)
          .maybeSingle();

        if (!svcError && svcData) {
          service = {
            id: svcData.id,
            name: svcData.name,
            price: Number(svcData.price ?? 0),
            image_url: svcData.image_url ?? '/logo192.png',
            plan_type: svcData.plan_type ?? '',
            duration_days: Number((svcData as any).duration_days ?? 30),
            is_available: svcData.is_available,
          };
        }
      }

      // Fallback: buscar por nombre si no hay service_id
      if (!service) {
        service = await fetchServiceByName(sub.service_name);
      }

      if (!service) {
        toast.error(`No se encontró el servicio '${sub.service_name}' en el catálogo.`);
        return;
      }

      if (!service.price || service.price <= 0) {
        toast.error(`El servicio '${service.name}' no tiene un precio definido.`);
        return;
      }

      const renewalProduct: CartProduct = {
        id: service.id,
        name: service.name,
        description: `Renovación de servicio ${service.name} (${uniqueServiceId})`,
        price: service.price,
        category: 'renewal',
        image: service.image_url || '/logo192.png',
        badge: 'Renovación',
        renewal: true,
        subscription_id: sub.id,
        unique_service_id: uniqueServiceId,
        renewal_note: `Renovando servicio: ${uniqueServiceId}`,
        expires_at: sub.next_renewal,
        duration_days: service.duration_days,
      };

      addItem(renewalProduct);
      toast.success('Servicio añadido al carrito para renovación.');
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error('[ClientDashboard] Renew to cart error:', err);
      toast.error(errorMessage || 'Error agregando renovación al carrito');
    } finally {
      setRenewing(null);
    }
  };



  const isExpiredOrSoon = (nextRenewal: string) => {
    const daysLeft = getDaysUntilExpiry(nextRenewal);
    return daysLeft <= 3;
  };

  // Display each subscription individually
  const subscriptions = subs;


  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[#030303]">
        <Header />
        <main className="flex-1 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </main>
        <Footer />
      </div>
    );
  }

  // ── Datos para la vista ─────────────────────────────────────────────
  const firstName = (
    (user?.user_metadata?.display_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    ''
  ).trim().split(/\s+/)[0];

  // Logo, color y duración de cada servicio: los mismos del catálogo
  // (por service_id y, si no hay, por nombre).
  const visualFor = (name: string, serviceId?: string | null) => {
    const lower = (name || '').toLowerCase();
    const product =
      (serviceId ? products.find((p) => p.id === serviceId) : undefined) ||
      products.find((p) => p.name.toLowerCase() === lower) ||
      products.find((p) => p.group_name && lower.includes(p.group_name.toLowerCase())) ||
      products.find((p) => lower.includes(p.name.toLowerCase()));
    const styles = getServiceStyles(product?.group_name || name, product?.color, product?.secondary_color);
    const image = product?.image && product.image !== '/placeholder.svg' ? product.image : null;
    return { styles, image, durationDays: product?.duration_days || 30 };
  };

  const isLive = (s: Subscription) => s.status === 'active' || s.status === 'confirmed';
  const allSubs = (subscriptions || []).filter((s) => s?.id);
  const daysOf = (s: Subscription) => (isLive(s) && s.next_renewal ? getDaysUntilExpiry(s.next_renewal) : null);
  // Primero lo que vence antes; sin fecha (pendientes, vencidos) al final.
  const sortedSubs = [...allSubs].sort((a, b) => (daysOf(a) ?? 1e9) - (daysOf(b) ?? 1e9));
  const liveSubs = allSubs.filter((s) => isLive(s));
  const comboCount = liveSubs.filter((s) => (comboItemsMap[s.id] ?? []).length > 0).length;
  const withDays = sortedSubs.filter((s) => daysOf(s) !== null);
  const nextExpiring = withDays[0];
  // Aviso con una semana de margen (antes solo a partir de 3 días).
  const soonList = withDays.filter((s) => (daysOf(s) as number) <= 7);

  const daysText = (days: number) => (days <= 0 ? 'Vencido' : days === 1 ? '1 día' : `${days} días`);

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const logoTile = (name: string, serviceId?: string | null, size = 56) => {
    const { styles, image } = visualFor(name, serviceId);
    return (
      <span
        className="grid shrink-0 place-items-center rounded-[14px] border"
        style={{
          width: size,
          height: size,
          borderColor: styles.border,
          background: `radial-gradient(circle at 50% 35%, ${styles.accent}73, #0b0f17 75%)`,
        }}
      >
        {image ? (
          <ServiceLogo src={image} alt="" accent={styles.accent} className="max-h-[70%] max-w-[78%] object-contain" />
        ) : (
          <span className="font-display text-lg font-bold" style={{ color: styles.accent }}>
            {name?.charAt(0).toUpperCase()}
          </span>
        )}
      </span>
    );
  };

  const statusChip = (status: string) => (
    <span className={`shrink-0 self-start rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(status)}`}>
      {statusLabel(status)}
    </span>
  );

  const timeLeft = (sub: Subscription) => {
    const days = daysOf(sub);
    if (days === null) {
      return <p className="text-xs text-[#647086]">Sin fecha de vencimiento todavía.</p>;
    }
    const total = sub.service_id ? visualFor(sub.service_name, sub.service_id).durationDays : 30;
    const soon = days <= 7;
    const pct = Math.max(4, Math.min(100, (days / Math.max(total, days, 1)) * 100));
    return (
      <div>
        <div className="flex items-baseline justify-between text-xs text-[#98a1b3]">
          <span>{soon ? 'Vence pronto' : 'Tiempo restante'}</span>
          <b className={`font-display text-[15px] font-bold ${soon ? 'text-amber-400' : 'text-white'}`}>{daysText(days)}</b>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <i
            className={`block h-full rounded-full ${soon ? 'bg-gradient-to-r from-amber-500 to-amber-300' : 'bg-gradient-to-r from-[#1a8cff] to-[#5aaeff]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  const renewButton = (sub: Subscription, small = false) => (
    <button
      type="button"
      onClick={() => handleRenew(sub)}
      disabled={renewing === sub.id}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[11px] bg-[#1a8cff] font-semibold text-white transition-colors hover:bg-[#3a9cff] disabled:opacity-60 ${
        small ? 'h-8 px-3 text-xs' : 'h-10 w-full text-[13px]'
      }`}
    >
      {renewing === sub.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
      Renovar
    </button>
  );

  return (
    <div className="relative flex min-h-screen flex-col">
      <Header />
      <main className="relative z-10 flex-1 pb-12">
        <div className="mx-auto w-full max-w-[1180px] px-4">
          {/* Saludo */}
          <section className="flex flex-wrap items-end justify-between gap-4 pb-5 pt-7 sm:pb-6 sm:pt-9" id="tutorial-dashboard-menu">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Mi panel</p>
              <h1 className="mt-2 font-display text-[28px] font-bold leading-tight tracking-[-0.02em] text-white sm:text-[34px]">
                {firstName ? `Hola, ${firstName}` : 'Hola'}
              </h1>
              <p className="mt-1 text-sm text-[#98a1b3]">Tus servicios, credenciales y renovaciones en un solo lugar.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {profilePhone ? (
                <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/[0.06] px-3 text-[13px] text-emerald-400">
                  <Check className="h-3.5 w-3.5" /> WhatsApp verificado
                </span>
              ) : (
                <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/[0.06] px-3 text-[13px] text-amber-400">
                  <AlertCircle className="h-3.5 w-3.5" /> Falta tu WhatsApp
                </span>
              )}
              <button
                type="button"
                onClick={() => navigate('/profile')}
                id="tutorial-dashboard-profile"
                className="inline-flex h-[34px] items-center rounded-full border border-[#283042] bg-white/[0.03] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/[0.07]"
              >
                {profilePhone ? 'Editar WhatsApp' : 'Añadir WhatsApp'}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/[0.06] px-3.5 text-[13px] font-semibold text-red-300 transition-colors hover:bg-red-500/[0.12]"
              >
                <LogOut className="h-3.5 w-3.5" /> Cerrar sesión
              </button>
            </div>
          </section>

          {/* Resumen */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
            <div className="col-span-2 flex items-center gap-3 rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-3.5 sm:col-span-1 sm:gap-3.5 sm:p-4">
              <span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-xl bg-[#1a8cff]/[0.12] text-[#5aaeff]"><Tv className="h-5 w-5" /></span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Servicios activos</p>
                <p className="font-display text-[22px] font-bold leading-tight text-white">{liveSubs.length}</p>
                <p className="text-xs text-[#98a1b3]">{comboCount > 0 ? `${comboCount} combo${comboCount !== 1 ? 's' : ''} incluido${comboCount !== 1 ? 's' : ''}` : 'Perfiles y cuentas'}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2 rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-3.5 sm:flex-row sm:items-center sm:gap-3.5 sm:p-4">
              <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-amber-400/[0.12] text-amber-400 sm:h-[42px] sm:w-[42px] sm:rounded-xl"><Clock className="h-5 w-5" /></span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Vence más pronto</p>
                <p className="font-display text-lg font-bold leading-tight text-white sm:text-[22px]">
                  {nextExpiring ? daysText(daysOf(nextExpiring) as number) : '—'}
                </p>
                <p className="truncate text-xs text-[#98a1b3]">{nextExpiring ? nextExpiring.service_name : 'Sin servicios activos'}</p>
              </div>
            </div>
            <div className={`flex flex-col gap-2 rounded-[18px] border bg-gradient-to-b from-[#0f131b] to-[#080b12] p-3.5 sm:flex-row sm:items-center sm:gap-3.5 sm:p-4 ${ownerCreditPercentage > 0 ? 'border-emerald-400/30' : 'border-[#283042]'}`}>
              <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-emerald-400/[0.12] text-emerald-400 sm:h-[42px] sm:w-[42px] sm:rounded-xl"><Gift className="h-5 w-5" /></span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Descuento acumulado</p>
                <p className="font-display text-lg font-bold leading-tight text-white sm:text-[22px]">{ownerCreditPercentage > 0 ? `${Math.round(ownerCreditPercentage)}%` : '0%'}</p>
                <p className="text-xs text-[#98a1b3]">{ownerCreditPercentage > 0 ? 'Se aplica en tu carrito' : 'Por referidos con tu código'}</p>
              </div>
            </div>
          </section>

          {/* Por vencer esta semana */}
          {soonList.length > 0 && (
            <section className="mt-5 rounded-[18px] border border-amber-400/30 bg-amber-400/[0.05] px-4 py-3.5" aria-label="Por vencer esta semana">
              <h2 className="mb-1.5 flex items-center gap-2 font-display text-sm font-semibold text-amber-400">
                <AlertCircle className="h-4 w-4" /> Por vencer esta semana
              </h2>
              {soonList.map((sub) => {
                const days = daysOf(sub) as number;
                return (
                  <div key={sub.id} className="flex items-center gap-3 border-t border-amber-400/[0.14] py-2 first-of-type:border-t-0">
                    {logoTile(sub.service_name, sub.service_id, 36)}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{sub.service_name}</p>
                      <p className="text-xs text-amber-400">{days <= 0 ? 'Vencido' : `Vence en ${daysText(days)}`}</p>
                    </div>
                    <div className="ml-auto">{renewButton(sub, true)}</div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Pestañas */}
          <div className="mb-4 mt-7 flex flex-wrap items-center justify-between gap-3 border-b border-[#1c2230] pb-3">
            <div className="flex w-full gap-2 sm:w-auto" role="tablist">
              {([
                { id: 'services', label: 'Mis servicios', count: allSubs.length },
                { id: 'history', label: 'Pedidos', count: orders.length },
              ] as const).map((t) => {
                const on = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex h-[38px] flex-1 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors sm:flex-none ${
                      on
                        ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-[0_0_20px_rgba(59,130,246,0.22)]'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {t.label}
                    <span className={`text-[11px] ${on ? 'text-white/80' : 'text-[#647086]'}`}>{t.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeTab === 'services' && (
            <section id="tutorial-dashboard-subs">
              {sortedSubs.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#283042] px-5 py-10 text-center text-[#98a1b3]">
                  <ShoppingBag className="mx-auto h-8 w-8 text-[#647086]" />
                  <p className="mt-2.5 font-display text-[17px] font-semibold text-white">Aún no tienes servicios</p>
                  <p className="mt-1 text-sm">Cuando compres un perfil o una cuenta, aparecerá aquí con sus credenciales.</p>
                  <Link to="/" state={{ scrollTo: 'catalogo' }} className="mt-4 inline-flex h-10 items-center rounded-[11px] bg-[#1a8cff] px-5 text-sm font-semibold text-white">
                    Ver catálogo
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3.5 lg:grid-cols-3">
                  {sortedSubs.map((sub) => {
                    const subComboItems = comboItemsMap[sub.id] ?? [];
                    const isCombo = subComboItems.length > 0;
                    const isExpanded = expandedCombos.has(sub.id);
                    const { styles } = visualFor(isCombo ? subComboItems[0]?.service_name ?? sub.service_name : sub.service_name, isCombo ? null : sub.service_id);
                    const cardStyle = {
                      borderColor: styles.border,
                      background: `radial-gradient(120% 70% at 0% 0%, ${styles.accent}29, transparent 60%), linear-gradient(180deg, #0f131b, #080b12)`,
                    };

                    return (
                      <motion.article
                        key={sub.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-col gap-3.5 rounded-[18px] border p-4"
                        style={cardStyle}
                      >
                        <div className="flex items-center gap-3">
                          {isCombo ? (
                            <div className="flex shrink-0">
                              {subComboItems.slice(0, 3).map((item, i) => (
                                <span key={item.id} className={i > 0 ? '-ml-3' : ''}>
                                  {logoTile(item.service_name, null, 44)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            logoTile(sub.service_name, sub.service_id)
                          )}
                          <div className="min-w-0">
                            {isCombo && (
                              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#5aaeff]">
                                Paquete · {subComboItems.length} servicios
                              </p>
                            )}
                            <h3 className="font-display text-base font-semibold leading-tight text-white">{sub.service_name || (isCombo ? 'Combo' : 'Servicio')}</h3>
                            <p className="mt-0.5 text-[11px] tracking-[0.04em] text-[#647086]">VORTEX-{sub.id.slice(0, 8).toUpperCase()}</p>
                          </div>
                          <div className="ml-auto self-start">{statusChip(sub.status)}</div>
                        </div>

                        {timeLeft(sub)}

                        {isCombo && isExpanded && (
                          <div className="flex flex-col gap-1.5">
                            {subComboItems.map((item) => (
                              <div key={item.id} className="flex items-center justify-between rounded-[10px] border border-[#1c2230] bg-black/30 px-2.5 py-1.5 text-xs text-[#98a1b3]">
                                {item.service_name}
                                <ComboCredentialButton item={item} subscriptionId={sub.id}
                                  allowProfileEdit={(isLive(sub) || sub.status === 'renewal_requested') && Boolean(sub.next_renewal && Date.parse(sub.next_renewal) > Date.now())}
                                  onProfileSaved={(name) => setComboItemsMap((current) => ({
                                    ...current,
                                    [sub.id]: (current[sub.id] ?? []).map((row) =>
                                      row.id === item.id ? { ...row, profile_name: name } : row),
                                  }))} />
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="mt-auto grid grid-cols-2 gap-2">
                          {isCombo ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCombos((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(sub.id)) next.delete(sub.id);
                                  else next.add(sub.id);
                                  return next;
                                })
                              }
                              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[11px] border border-[#283042] bg-white/[0.03] text-[13px] font-semibold text-white transition-colors hover:bg-white/[0.07]"
                            >
                              {isExpanded ? 'Ocultar' : 'Ver servicios'}
                              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                            </button>
                          ) : (
                            <CredentialService subscriptionId={sub.id} serviceName={sub.service_name} variant="card" allowProfileEdit />
                          )}
                          {renewButton(sub)}
                        </div>
                      </motion.article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === 'history' && (
            <section id="tutorial-dashboard-orders">
              {orders.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#283042] px-5 py-10 text-center text-[#98a1b3]">
                  <ShoppingBag className="mx-auto h-8 w-8 text-[#647086]" />
                  <p className="mt-2.5 font-display text-[17px] font-semibold text-white">Aún no hay pedidos en la tienda</p>
                  <p className="mx-auto mt-1 max-w-md text-sm">
                    Tus servicios activos se ven en "Mis servicios". Aquí aparecerán las compras y renovaciones que hagas desde la web.
                  </p>
                  <Link to="/" state={{ scrollTo: 'catalogo' }} className="mt-4 inline-flex h-10 items-center rounded-[11px] bg-[#1a8cff] px-5 text-sm font-semibold text-white">
                    Ver catálogo
                  </Link>
                </div>
              ) : (
                <div className="overflow-hidden rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]">
                  <div className="divide-y divide-[#1c2230]">
                    {(() => {
                      const orderGroup = (order: Order) => order.subscriptionId ?? parseOrderDisplay(order).serviceName;
                      const purchases = new Set(orders.filter((order) => !parseOrderDisplay(order).isRenewal).map(orderGroup));
                      const renewals = new Map<string, Order[]>();
                      const mainOrders = orders.filter((order) => {
                        const group = orderGroup(order);
                        if (!parseOrderDisplay(order).isRenewal || !purchases.has(group)) return true;
                        renewals.set(group, [...(renewals.get(group) ?? []), order]);
                        return false;
                      });

                      return mainOrders.map((order) => {
                        const { serviceName, planType, date, isRenewal } = parseOrderDisplay(order);
                        const serviceRenewals = renewals.get(orderGroup(order)) ?? [];

                        return (
                          <div key={order.id}>
                            <div className="flex items-center gap-3 px-4 py-3.5">
                              {logoTile(serviceName, null, 40)}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-white">
                                  {serviceName}
                                  {planType && <span className="ml-1 text-xs font-normal text-[#98a1b3]">({planType})</span>}
                                </p>
                                <p className="mt-0.5 text-xs text-[#647086]">{isRenewal ? 'Renovación' : 'Compra inicial'} · {date}</p>
                              </div>
                              <div className="text-right">
                                <p className="font-display text-sm font-bold gold-text">${Number(order.total).toFixed(2)}</p>
                                <p className={`text-[11px] font-semibold ${statusConfig[order.status]?.className || 'text-muted-foreground'}`}>
                                  {statusConfig[order.status]?.label || order.status}
                                </p>
                              </div>
                            </div>

                            {serviceRenewals.length > 0 && (
                              <div className="border-t border-white/5 bg-white/[0.02] px-4 pb-3.5">
                                <p className="mb-2 mt-3 flex items-center gap-1 text-xs text-[#98a1b3]">
                                  <RefreshCw className="h-3 w-3" />
                                  {serviceRenewals.length} {serviceRenewals.length === 1 ? 'renovación' : 'renovaciones'}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  {serviceRenewals.map((r) => {
                                    const { date: rDate } = parseOrderDisplay(r);
                                    return (
                                      <span
                                        key={r.id}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-[#98a1b3]"
                                      >
                                        <RefreshCw className="h-2.5 w-2.5" />
                                        {rDate} · ${Number(r.total).toFixed(2)}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default ClientDashboard;

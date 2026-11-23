import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSEO } from '@/hooks/useSEO';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, LogOut, MessageSquareText, PlayCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import useResellerMessageTemplates from '@/hooks/useResellerMessageTemplates';
import Header from '@/components/Header';
import { NavLink } from '@/components/NavLink';
import { addToCart } from '@/store/cartStore';
import { ResellerKpiCards, RESELLER_CARD } from '@/components/reseller/ResellerKpiCards';
import { ResellerAttentionPanel } from '@/components/reseller/ResellerAttentionPanel';
import { ResellerFiltersBar, type ResellerSort } from '@/components/reseller/ResellerFiltersBar';
import {
  ResellerClientGroup,
  ROW_COLS,
  type ResellerGroup,
  type RowDraft,
} from '@/components/reseller/ResellerClientGroup';
import { ResellerMessageTemplatesDialog } from '@/components/reseller/ResellerMessageTemplatesDialog';
import { ResellerGamingOrders } from '@/components/reseller/ResellerGamingOrders';
import { launchResellerTour } from '@/components/onboarding/resellerTour';
import { ResellerPushButton } from '@/components/reseller/ResellerPushButton';
import { mergeResellerPriceRows, resolveResellerUnitPrice, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';
import { fetchPromoRegularPrices } from '@/lib/servicePricePromotions';
import {
  buildTemplateContext,
  CLIENT_MESSAGE_TEMPLATE_TYPES,
  renderMessageTemplate,
  type ResellerMessageTemplateType,
} from '@/components/reseller/resellerMessageTemplates';
import {
  daysLeftFor,
  getResellerCost,
  getResellerProfit,
  isActiveStatus,
  isDueSoon,
  isPendingStatus,
  isValidWhatsAppFormat,
  normalizeWhatsAppPhone,
  parsePriceInput,
  type ComboCredentialItem,
  type ResellerFilter,
  type ResellerSubscription,
} from '@/components/reseller/resellerUtils';
import { openWhatsApp } from '@/lib/whatsappChooser';
import { fetchServiceTermsMap } from '@/lib/serviceTerms';

export const resellerDashboardRoute = '/reseller';

export function ResellerDashboardSidebarLink() {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadRole = async () => {
      if (!user?.id) {
        setIsReseller(false);
        return;
      }

      const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', user.id);

      if (!isMounted) return;
      if (error) {
        setIsReseller(false);
        return;
      }

      const roles = (data ?? []) as Array<{ role: string }>;
      setIsReseller(roles.some((row) => row.role === 'reseller'));
    };

    void loadRole();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  if (!isReseller) {
    return null;
  }

  return (
    <NavLink
      to={resellerDashboardRoute}
      className="block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-primary"
      activeClassName="bg-secondary text-primary"
    >
      Mi Panel
    </NavLink>
  );
}

type PendingCredentialChange = {
  id: string;
  subscription_id: string;
  old_email?: string | null;
  credential_email?: string | null;
  credential_password?: string | null;
  profile_name?: string | null;
  profile_pin?: string | null;
  next_renewal?: string | null;
} & Record<string, unknown>;

const SUBSCRIPTION_COLUMNS =
  'id, service_id, service_name, status, next_renewal, last_renewal, created_at, duration_days, profile_name, profile_pin, client_phone, custom_price, reseller_sale_price, is_trial';

const HERO_BUTTON =
  'inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] border border-[#283042] bg-white/[0.03] px-2.5 text-[13px] font-semibold text-white transition hover:bg-white/[0.07] sm:flex-none sm:px-3';

const emptyDraft: RowDraft = { salePrice: '', name: '', phone: '', pin: '' };

const ResellerDashboard = () => {
  useSEO({
    title: 'Panel de reseller | Vortex',
    description: 'Tu panel de reseller en Vortex.',
    path: '/reseller',
    noindex: true,
  });
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const { templates, saveTemplate, resetTemplate } = useResellerMessageTemplates(user?.id);
  const [messagesDialogOpen, setMessagesDialogOpen] = useState(false);

  const [subscriptions, setSubscriptions] = useState<ResellerSubscription[]>([]);
  const [resellerPriceByService, setResellerPriceByService] = useState<Record<string, number>>({});
  const [catalogSalePriceByService, setCatalogSalePriceByService] = useState<Record<string, number>>({});
  const [pendingChanges, setPendingChanges] = useState<Record<string, PendingCredentialChange>>({});
  const [comboItemsBySubId, setComboItemsBySubId] = useState<Record<string, ComboCredentialItem[]>>({});
  // Términos propios de cada servicio (Admin → Inventario) para {{terminos}}.
  const [serviceTermsById, setServiceTermsById] = useState<Record<string, string | null>>({});
  const [displayName, setDisplayName] = useState<string>('');
  const [isReseller, setIsReseller] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [filter, setFilter] = useState<ResellerFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ResellerSort>('expiry');
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const [openRowIds, setOpenRowIds] = useState<string[]>([]);

  const [draftOverrides, setDraftOverrides] = useState<Record<string, RowDraft>>({});
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [renewingId, setRenewingId] = useState<string | null>(null);

  // ---------------------------------------------------------------- carga

  const loadDashboardData = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    setLoadError(null);

    const [rolesRes, profileRes, subsRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', user.id),
      supabase.from('profiles').select('display_name').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('subscriptions')
        .select(SUBSCRIPTION_COLUMNS)
        .eq('user_id', user.id)
        .order('next_renewal', { ascending: true }),
    ]);

    if (rolesRes.error || subsRes.error) {
      setLoadError('No se pudo cargar el panel. Intenta de nuevo más tarde.');
      setIsReseller(false);
      setSubscriptions([]);
      setPendingChanges({});
      setComboItemsBySubId({});
      setLoading(false);
      return;
    }

    const roles = (rolesRes.data ?? []) as Array<{ role: string }>;
    const resellerRole = roles.some((row) => row.role === 'reseller');
    setIsReseller(resellerRole);
    setDisplayName(profileRes.data?.display_name?.trim() || '');

    if (!resellerRole) {
      setSubscriptions([]);
      setPendingChanges({});
      setComboItemsBySubId({});
      setLoading(false);
      return;
    }

    // Las credenciales no viajan en el select plano: se rellenan más abajo por RPC.
    let subscriptionsData = (((subsRes.data as unknown) as ResellerSubscription[]) || []).map((sub) => ({
      ...sub,
      credential_email: null,
      credential_password: null,
      reseller_sale_price: sub.reseller_sale_price !== null && sub.reseller_sale_price !== undefined
        ? Number(sub.reseller_sale_price)
        : null,
      custom_price: sub.custom_price !== null && sub.custom_price !== undefined ? Number(sub.custom_price) : null,
    }));
    const subscriptionIds = subscriptionsData.map((subscription) => subscription.id).filter(Boolean);

    // Credenciales descifradas por RPC (no viajan en el select plano).
    if (subscriptionIds.length > 0) {
      const { data: credsData, error: credsError } = await supabase.rpc('get_subscriptions_credentials_batch', {
        _subscription_ids: subscriptionIds,
      });

      if (!credsError && credsData) {
        const credsMap = (credsData as Array<{ id: string; credential_email: string | null; credential_password: string | null }>).reduce(
          (acc, row) => {
            acc[row.id] = row;
            return acc;
          },
          {} as Record<string, { credential_email: string | null; credential_password: string | null }>,
        );

        subscriptionsData = subscriptionsData.map((sub) => ({
          ...sub,
          credential_email: credsMap[sub.id]?.credential_email ?? sub.credential_email ?? null,
          credential_password: credsMap[sub.id]?.credential_password ?? sub.credential_password ?? null,
        }));
      }
    }

    setSubscriptions(subscriptionsData);

    // Credenciales de combo: un combo no guarda su credencial en
    // subscriptions.credential_email (queda null) — cada servicio incluido
    // tiene la suya propia en combo_subscription_items. Mismo patrón que
    // ClientDashboard.tsx para el cliente final. Un solo RPC batch en vez
    // de uno por suscripción (antes: N llamadas para N suscripciones,
    // aunque la mayoría no sean combos) — la RPC ya filtra sola a las
    // propias de este usuario, sin necesitar rol admin.
    if (subscriptionIds.length > 0) {
      const { data: comboCredsData, error: comboCredsError } = await supabase.rpc(
        'get_combo_items_credentials_batch',
        { _subscription_ids: subscriptionIds },
      );

      if (!comboCredsError && comboCredsData) {
        const comboMap: Record<string, ComboCredentialItem[]> = {};
        (comboCredsData as Array<{
          subscription_id: string | null;
          id: string;
          service_name: string;
          credential_email: string | null;
          credential_password: string | null;
          profile_name: string | null;
          profile_pin: string | null;
        }>).forEach((row) => {
          if (!row.subscription_id) return;
          (comboMap[row.subscription_id] ??= []).push({
            id: row.id,
            service_name: row.service_name,
            credential_email: row.credential_email,
            credential_password: row.credential_password,
            profile_name: row.profile_name,
            profile_pin: row.profile_pin,
          });
        });
        setComboItemsBySubId(comboMap);
      } else {
        if (comboCredsError) console.error('[ResellerDashboard] Error cargando credenciales de combo:', comboCredsError);
        setComboItemsBySubId({});
      }
    } else {
      setComboItemsBySubId({});
    }

    // Cambios de credenciales aún no notificados al cliente.
    if (subscriptionIds.length > 0) {
      const { data: changesData, error: changesError } = await supabase.rpc('get_pending_credential_changes', {
        _subscription_ids: subscriptionIds,
      });

      if (!changesError && changesData) {
        const pendingMap = (changesData as PendingCredentialChange[]).reduce(
          (acc, change) => {
            if (!acc[change.subscription_id]) acc[change.subscription_id] = change;
            return acc;
          },
          {} as Record<string, PendingCredentialChange>,
        );
        setPendingChanges(pendingMap);
      } else {
        setPendingChanges({});
      }
    } else {
      setPendingChanges({});
    }

    setLoading(false);
  }, [user?.id]);

  /**
   * Precio de reseller vigente por servicio: se usa como costo cuando la
   * suscripción no tiene custom_price congelado.
   */
  const loadResellerPrices = useCallback(async () => {
    if (!user?.id) return;

    const [servicesRes, myPricesRes, defaultsRes, promoRegularById] = await Promise.all([
      supabase.from('services').select('id, price'),
      supabase.from('reseller_prices').select('service_id, custom_price, discount_percent').eq('reseller_id', user.id),
      supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent'),
      fetchPromoRegularPrices(),
    ]);

    // Los defaults globales se aplican primero; el precio propio del reseller
    // manda; y durante una promoción de precio rige resolveResellerUnitPrice.
    const merged = mergeResellerPriceRows(
      (defaultsRes.data ?? []) as ResellerPriceOverrideRow[],
      (myPricesRes.data ?? []) as ResellerPriceOverrideRow[],
    );
    const byService: Record<string, number> = {};
    ((servicesRes.data ?? []) as Array<{ id: string; price: number | null }>).forEach((service) => {
      if (!merged[service.id] && promoRegularById[service.id] === undefined) return;
      byService[service.id] = resolveResellerUnitPrice(
        merged[service.id],
        Number(service.price ?? 0),
        promoRegularById[service.id] ?? null,
      );
    });

    setResellerPriceByService(byService);
  }, [user?.id]);

  /**
   * Precio de venta por defecto que el reseller configuró en "Comparativa de
   * precios" (reseller_catalog_prices), por servicio. Se usa como precio de
   * venta automático de cada suscripción cuando esta aún no tiene un
   * reseller_sale_price propio guardado, para no obligar al reseller a
   * escribirlo a mano en cada una.
   */
  const loadCatalogSalePrices = useCallback(async () => {
    if (!user?.id) return;

    const { data, error } = await supabase
      .from('reseller_catalog_prices')
      .select('service_id, sale_price')
      .eq('reseller_id', user.id);

    if (error || !data) {
      setCatalogSalePriceByService({});
      return;
    }

    const byService: Record<string, number> = {};
    (data as Array<{ service_id: string; sale_price: number }>).forEach((row) => {
      byService[row.service_id] = Number(row.sale_price);
    });
    setCatalogSalePriceByService(byService);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || authLoading) return;
    void loadDashboardData();
    void loadResellerPrices();
    void loadCatalogSalePrices();
  }, [user?.id, authLoading, loadDashboardData, loadResellerPrices, loadCatalogSalePrices]);

  // Realtime: reflejar cambios hechos por el admin.
  useEffect(() => {
    if (!user?.id) return undefined;

    const channel = supabase.channel('reseller-subscriptions-realtime');

    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${user.id}` },
        () => {
          void loadDashboardData();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, loadDashboardData]);

  useEffect(() => {
    const subscriptionIds = subscriptions.map((subscription) => subscription.id).filter(Boolean);
    if (subscriptionIds.length === 0) return undefined;

    const channel = supabase.channel('reseller-credential-changes-realtime');
    const quotedIds = subscriptionIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(',');
    const filter = `subscription_id=in.(${quotedIds})`;

    const handleCredentialChangeInsert = (payload: { new: PendingCredentialChange }) => {
      const change = payload.new;
      if (!change?.subscription_id) return;

      setPendingChanges((prev) => ({ ...prev, [change.subscription_id]: change }));

      const subscription = subscriptions.find((sub) => sub.id === change.subscription_id);
      toast.success(`🔐 Se actualizaron las credenciales de ${subscription?.service_name || 'tu servicio'}`);
    };

    channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'credential_changes', filter },
        handleCredentialChangeInsert,
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [subscriptions]);

  // ------------------------------------------------------------- cálculos

  const costOf = useCallback(
    (sub: ResellerSubscription) => getResellerCost(sub, resellerPriceByService),
    [resellerPriceByService],
  );

  /**
   * Precio de venta a usar: el que el reseller guardó manualmente en esta
   * suscripción si existe, o si no el default que configuró en "Comparativa
   * de precios" para ese servicio.
   */
  const effectiveSalePriceOf = useCallback(
    (sub: ResellerSubscription): number | null => {
      if (sub.reseller_sale_price !== null && sub.reseller_sale_price !== undefined) {
        return sub.reseller_sale_price;
      }
      if (sub.service_id && catalogSalePriceByService[sub.service_id] !== undefined) {
        return catalogSalePriceByService[sub.service_id];
      }
      return null;
    },
    [catalogSalePriceByService],
  );

  const profitOf = useCallback(
    (sub: ResellerSubscription) => getResellerProfit(effectiveSalePriceOf(sub), costOf(sub)),
    [effectiveSalePriceOf, costOf],
  );

  const counts = useMemo(() => {
    let dueSoon = 0;
    let pending = 0;
    let expired = 0;
    let cancelled = 0;

    subscriptions.forEach((sub) => {
      if (isDueSoon(sub)) dueSoon += 1;
      if (isPendingStatus(sub.status)) pending += 1;
      if (sub.status === 'expired') expired += 1;
      if (sub.status === 'cancelled') cancelled += 1;
    });

    return { dueSoon, pending, expired, cancelled, total: subscriptions.length };
  }, [subscriptions]);

  // Venta sin precio: activa o pendiente, sin precio de venta, que no es
  // prueba gratuita. Lo usan la cifra "Tu ganancia" y el filtro "Sin precio".
  const isUnpriced = useCallback(
    (sub: ResellerSubscription) =>
      sub.status !== 'cancelled' &&
      !sub.is_trial &&
      effectiveSalePriceOf(sub) === null &&
      (isActiveStatus(sub.status) || isPendingStatus(sub.status)),
    [effectiveSalePriceOf],
  );

  const kpis = useMemo(() => {
    let totalSold = 0;
    let totalProfit = 0;
    let pricedCount = 0;
    let unpricedCount = 0;

    subscriptions.forEach((sub) => {
      if (sub.status === 'cancelled') return;
      // Prueba gratuita: no es una venta real todavía, no debe sumar a
      // "Total vendido" / "Tu ganancia" (ver is_trial en subscriptions).
      if (sub.is_trial) return;

      const salePrice = effectiveSalePriceOf(sub);
      if (salePrice !== null) {
        totalSold += salePrice;
        pricedCount += 1;
        const profit = profitOf(sub);
        if (profit !== null) totalProfit += profit;
      } else if (isUnpriced(sub)) {
        unpricedCount += 1;
      }
    });

    return { totalSold, totalProfit, pricedCount, unpricedCount };
  }, [subscriptions, profitOf, effectiveSalePriceOf, isUnpriced]);

  const activeClientCount = useMemo(
    () =>
      new Set(
        subscriptions
          .filter((sub) => isActiveStatus(sub.status))
          .map((sub) => (sub.profile_name || 'Sin nombre').trim().toLowerCase()),
      ).size,
    [subscriptions],
  );

  const attentionItems = useMemo(() => {
    return subscriptions
      .filter((sub) => isDueSoon(sub) || isPendingStatus(sub.status))
      .sort((a, b) => {
        const daysA = daysLeftFor(a) ?? Number.MAX_SAFE_INTEGER;
        const daysB = daysLeftFor(b) ?? Number.MAX_SAFE_INTEGER;
        return daysA - daysB;
      })
      .slice(0, 6);
  }, [subscriptions]);

  const filteredSubscriptions = useMemo(() => {
    const query = search.trim().toLowerCase();

    return subscriptions.filter((sub) => {
      switch (filter) {
        case 'dueSoon':
          if (!isDueSoon(sub)) return false;
          break;
        case 'unpriced':
          if (!isUnpriced(sub)) return false;
          break;
        case 'pending':
          if (!isPendingStatus(sub.status)) return false;
          break;
        case 'expired':
          if (sub.status !== 'expired') return false;
          break;
        case 'cancelled':
          if (sub.status !== 'cancelled') return false;
          break;
        default:
          break;
      }

      if (!query) return true;
      return (
        (sub.profile_name || '').toLowerCase().includes(query) ||
        (sub.service_name || '').toLowerCase().includes(query) ||
        (sub.credential_email || '').toLowerCase().includes(query) ||
        (sub.client_phone || '').toLowerCase().includes(query)
      );
    });
  }, [subscriptions, filter, search, isUnpriced]);

  const groups = useMemo<ResellerGroup[]>(() => {
    const map = new Map<string, ResellerSubscription[]>();

    filteredSubscriptions.forEach((sub) => {
      const key = (sub.profile_name || 'Sin nombre').trim() || 'Sin nombre';
      const bucket = map.get(key);
      if (bucket) bucket.push(sub);
      else map.set(key, [sub]);
    });

    const built = Array.from(map.entries()).map(([key, subs]) => {
      const sorted = [...subs].sort((a, b) => {
        const daysA = daysLeftFor(a) ?? Number.MAX_SAFE_INTEGER;
        const daysB = daysLeftFor(b) ?? Number.MAX_SAFE_INTEGER;
        if (daysA !== daysB) return daysA - daysB;
        return (a.service_name || '').localeCompare(b.service_name || '');
      });

      return {
        key,
        clientName: key,
        clientPhone: sorted.find((sub) => sub.client_phone)?.client_phone ?? null,
        subscriptions: sorted,
        activeCount: sorted.filter((sub) => isActiveStatus(sub.status)).length,
        anyDueSoon: sorted.some(isDueSoon),
        // Prueba gratuita: no cuenta como ganancia real todavía (ver kpis más arriba).
        totalProfit: sorted.reduce((sum, sub) => sum + (sub.is_trial ? 0 : (profitOf(sub) ?? 0)), 0),
      };
    });

    const soonestOf = (group: ResellerGroup) =>
      group.subscriptions.reduce((min, sub) => {
        const days = daysLeftFor(sub);
        return days !== null && days < min ? days : min;
      }, Number.MAX_SAFE_INTEGER);

    const newestOf = (group: ResellerGroup) =>
      group.subscriptions.reduce((max, sub) => {
        const created = sub.created_at ? new Date(sub.created_at).getTime() : 0;
        return created > max ? created : max;
      }, 0);

    switch (sort) {
      case 'recent':
        return built.sort((a, b) => newestOf(b) - newestOf(a));
      case 'client':
        return built.sort((a, b) => a.clientName.localeCompare(b.clientName));
      case 'profit':
        return built.sort((a, b) => b.totalProfit - a.totalProfit);
      default:
        return built.sort((a, b) => soonestOf(a) - soonestOf(b));
    }
  }, [filteredSubscriptions, sort, profitOf]);

  // --------------------------------------------------------------- drafts

  const baseDrafts = useMemo(() => {
    const map: Record<string, RowDraft> = {};
    subscriptions.forEach((sub) => {
      const effectivePrice = effectiveSalePriceOf(sub);
      map[sub.id] = {
        salePrice: effectivePrice !== null ? String(effectivePrice) : '',
        name: sub.profile_name ?? '',
        phone: sub.client_phone ?? '',
        pin: sub.profile_pin ?? '',
      };
    });
    return map;
  }, [subscriptions, effectiveSalePriceOf]);

  const baseDraftsRef = useRef(baseDrafts);
  baseDraftsRef.current = baseDrafts;

  const drafts = useMemo(() => {
    const map: Record<string, RowDraft> = {};
    Object.entries(baseDrafts).forEach(([id, draft]) => {
      map[id] = draftOverrides[id] ?? draft;
    });
    return map;
  }, [baseDrafts, draftOverrides]);

  const handleDraftChange = useCallback((id: string, field: keyof RowDraft, value: string) => {
    setDraftOverrides((prev) => {
      const base = prev[id] ?? baseDraftsRef.current[id] ?? emptyDraft;
      return { ...prev, [id]: { ...base, [field]: value } };
    });
  }, []);

  /** Ganancia con el valor que el reseller está escribiendo, sin guardar aún. */
  const draftProfitOf = useCallback(
    (sub: ResellerSubscription) => {
      const draft = drafts[sub.id];
      const salePrice = draft ? parsePriceInput(draft.salePrice) : effectiveSalePriceOf(sub);
      return getResellerProfit(salePrice, costOf(sub));
    },
    [drafts, costOf, effectiveSalePriceOf],
  );

  // -------------------------------------------------------------- acciones

  const toggleGroup = useCallback((key: string) => {
    setOpenGroups((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  }, []);

  const toggleRow = useCallback((id: string) => {
    setOpenRowIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const handleCopy = useCallback(async (value: string, label: string) => {
    if (!value) {
      toast.error(`No hay ${label.toLowerCase()} para copiar.`);
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiada`);
    } catch (error) {
      console.error('[ResellerDashboard] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    }
  }, []);

  const handleSave = useCallback(
    async (sub: ResellerSubscription) => {
      const draft = drafts[sub.id];
      if (!draft) return;

      const trimmedPhone = draft.phone.trim();
      if (trimmedPhone && !isValidWhatsAppFormat(trimmedPhone)) {
        toast.error(
          'El número de WhatsApp debe incluir el símbolo + y el código de país, sin espacios ni guiones. Ejemplo: +584241234567',
        );
        return;
      }

      const rawSalePrice = draft.salePrice.trim();
      const salePrice = parsePriceInput(rawSalePrice);
      if (rawSalePrice !== '' && salePrice === null) {
        toast.error('El precio de venta debe ser un número mayor o igual a 0.');
        return;
      }

      setSavingIds((prev) => [...prev, sub.id]);

      const { data, error } = await supabase
        .from('subscriptions')
        .update({
          profile_name: draft.name.trim() || null,
          profile_pin: draft.pin.trim() || null,
          client_phone: trimmedPhone || null,
          reseller_sale_price: salePrice,
        })
        .eq('id', sub.id)
        .select('reseller_sale_price, profile_name, profile_pin')
        .maybeSingle();

      setSavingIds((prev) => prev.filter((id) => id !== sub.id));

      if (error) {
        console.error('[ResellerDashboard] Inline update error:', error);
        toast.error('No se pudo guardar los cambios.');
        return;
      }

      // Un trigger de la base puede aceptar el UPDATE pero revertir estos
      // campos en el mismo commit (prevent_subscription_sensitive_self_update
      // lo hizo con reseller_sale_price antes de 20260819130000, y de nuevo
      // con profile_name/profile_pin/reseller_sale_price después de
      // 20260901013616). Si no vuelve ninguna fila, RLS descartó el UPDATE.
      // Comparar contra lo devuelto evita mostrar "guardado" cuando en
      // realidad no se persistió.
      const expectedName = draft.name.trim() || null;
      const expectedPin = draft.pin.trim() || null;
      if (
        !data ||
        data.reseller_sale_price !== salePrice ||
        (data.profile_name ?? null) !== expectedName ||
        (data.profile_pin ?? null) !== expectedPin
      ) {
        toast.error('Los cambios no se guardaron correctamente. Intenta de nuevo o contacta soporte.');
        await loadDashboardData();
        return;
      }

      // El "cliente" que se ve agrupado en la lista no es una entidad propia:
      // es puramente el resultado de agrupar suscripciones que comparten el
      // mismo profile_name (ver el useMemo de `groups`). Si el cliente tiene
      // más de una suscripción y acá solo se actualiza esta fila, el grupo
      // queda partido en dos — una tarjeta vieja con el resto de las
      // suscripciones y el nombre anterior, y una nueva con esta sola
      // suscripción y el nombre nuevo (el reseller ve esto como "no se
      // guardó el cambio"). El nombre y el teléfono son conceptualmente del
      // cliente, no de la suscripción puntual, así que se propagan al resto
      // de las suscripciones que hoy comparten el mismo grupo. El PIN y el
      // precio de venta sí son por suscripción (cada servicio puede tener su
      // propio PIN de perfil y su propio precio) y no se tocan.
      // Las suscripciones sin nombre caen todas en el mismo grupo "Sin
      // nombre", pero no son del mismo cliente: propagar ahí le pondría el
      // nombre nuevo a todas las suscripciones sin nombre del reseller.
      const previousName = (sub.profile_name ?? '').trim();
      const previousGroupKey = previousName || 'Sin nombre';
      const nameChanged = (draft.name.trim() || '') !== previousName;
      const phoneChanged = trimmedPhone !== (sub.client_phone ?? '').trim();
      if (previousName && (nameChanged || phoneChanged)) {
        const siblingIds = subscriptions
          .filter((s) => s.id !== sub.id && ((s.profile_name || 'Sin nombre').trim() || 'Sin nombre') === previousGroupKey)
          .map((s) => s.id);

        if (siblingIds.length > 0) {
          const siblingPatch: { profile_name?: string | null; client_phone?: string | null } = {};
          if (nameChanged) siblingPatch.profile_name = draft.name.trim() || null;
          if (phoneChanged) siblingPatch.client_phone = trimmedPhone || null;

          const { data: siblingRows, error: siblingError } = await supabase
            .from('subscriptions')
            .update(siblingPatch)
            .in('id', siblingIds)
            .select('id, profile_name');

          const siblingReverted =
            nameChanged &&
            (siblingRows ?? []).some((row) => (row.profile_name ?? null) !== (siblingPatch.profile_name ?? null));

          if (siblingError || (siblingRows ?? []).length !== siblingIds.length || siblingReverted) {
            console.error('[ResellerDashboard] Error propagando nombre/teléfono al resto de las suscripciones del cliente:', siblingError);
            toast.error('Se guardó esta suscripción, pero no se pudo actualizar el nombre/teléfono en el resto de las suscripciones de este cliente.');
          }
        }
      }

      setDraftOverrides((prev) => {
        const next = { ...prev };
        delete next[sub.id];
        return next;
      });

      toast.success('Cambios guardados');
      await loadDashboardData();
    },
    [drafts, subscriptions, loadDashboardData],
  );

  const handleRenew = useCallback(
    async (sub: ResellerSubscription) => {
      if (!sub.service_name) return;
      setRenewingId(sub.id);

      try {
        let found: {
          id: string;
          name: string;
          price: number | null;
          image_url: string | null;
          description: string | null;
          category: string | null;
          badge: string | null;
        } | null = null;

        if (sub.service_id) {
          const { data } = await supabase
            .from('services')
            .select('id, name, price, image_url, description, category, badge')
            .eq('id', sub.service_id)
            .maybeSingle();
          found = data ?? null;
        }

        if (!found) {
          const { data } = await supabase
            .from('services')
            .select('id, name, price, image_url, description, category, badge')
            .ilike('name', `%${sub.service_name.trim()}%`)
            .limit(1);
          found = data?.[0] ?? null;
        }

        if (!found) {
          toast.error(`No se encontró "${sub.service_name}" en el catálogo.`);
          return;
        }

        addToCart({
          id: found.id,
          name: found.name,
          description: found.description || `Renovación de servicio ${found.name}`,
          // Precio de reseller ya resuelto (defaults + fila propia), no el
          // de catálogo crudo — sin esto el carrito mostraba el precio de
          // cliente normal hasta que el checkout lo revalidaba.
          price: resellerPriceByService[found.id] ?? Number(found.price || 0),
          category: found.category || 'streaming',
          image: found.image_url || '/logo192.png',
          badge: found.badge || undefined,
          renewal: true,
          subscription_id: sub.id,
          renewal_note: `Renovación de servicio: ${sub.service_name}`,
          expires_at: sub.next_renewal ?? undefined,
          cart_key: `renewal-${sub.id}`,
        } as Parameters<typeof addToCart>[0]);

        toast.success('Renovación añadida al carrito.');
      } catch (error) {
        console.error('[ResellerDashboard] Renew to cart error:', error);
        toast.error('No se pudo agregar la renovación al carrito.');
      } finally {
        setRenewingId(null);
      }
    },
    [navigate, resellerPriceByService],
  );

  const handleSendMessage = useCallback(
    async (sub: ResellerSubscription, type: ResellerMessageTemplateType) => {
      const phone = sub.client_phone?.trim();
      if (!phone) {
        toast.error('Añade el número del cliente primero');
        return;
      }

      const pendingChange = pendingChanges[sub.id];
      const daysRemaining = daysLeftFor(sub);
      const context = buildTemplateContext(
        sub,
        daysRemaining,
        {
          email: pendingChange?.credential_email ?? sub.credential_email,
          password: pendingChange?.credential_password ?? sub.credential_password,
          nextRenewal: pendingChange?.next_renewal ?? sub.next_renewal,
          terms: sub.service_id ? serviceTermsById[sub.service_id] : null,
        },
        comboItemsBySubId[sub.id],
      );

      const message = renderMessageTemplate(templates[type], context);
      const encodedMessage = encodeURIComponent(message);
      openWhatsApp(`whatsapp://send?phone=${normalizeWhatsAppPhone(phone)}&text=${encodedMessage}`);

      if (type === 'send_credentials' && pendingChange?.id) {
        const { error } = await supabase
          .from('credential_changes')
          .update({ notified_at: new Date().toISOString() })
          .eq('id', pendingChange.id);

        if (!error) {
          setPendingChanges((prev) => {
            const next = { ...prev };
            delete next[sub.id];
            return next;
          });
        }
      }
    },
    [pendingChanges, templates, comboItemsBySubId, serviceTermsById],
  );

  const handleQuickContact = useCallback((sub: ResellerSubscription) => {
    const phone = sub.client_phone?.trim();
    if (!phone) {
      toast.error('Añade el número del cliente primero');
      return;
    }

    const encodedMessage = encodeURIComponent('Hola, te escribimos de Vortex Streaming.');
    openWhatsApp(`whatsapp://send?phone=${normalizeWhatsAppPhone(phone)}&text=${encodedMessage}`);
  }, []);

  const termsServiceIdsKey = useMemo(
    () => Array.from(new Set(subscriptions.map((sub) => sub.service_id).filter(Boolean) as string[])).sort().join(','),
    [subscriptions],
  );
  useEffect(() => {
    if (!termsServiceIdsKey) return;
    let cancelled = false;
    void fetchServiceTermsMap(termsServiceIdsKey.split(',')).then(({ map }) => {
      if (!cancelled) setServiceTermsById(map);
    });
    return () => {
      cancelled = true;
    };
  }, [termsServiceIdsKey]);

  const credentialUpdatedIds = useMemo(() => Object.keys(pendingChanges), [pendingChanges]);

  // ---------------------------------------------------------------- vistas

  const shell = (children: React.ReactNode) => (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex flex-1 items-center justify-center px-4 py-20 text-white">{children}</main>
    </div>
  );

  if (authLoading || loading) {
    return shell(
      <div className="flex items-center gap-3 rounded-3xl border border-white/[0.07] bg-[#0b0d14] px-8 py-10 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-[#3B82F6]" aria-hidden="true" />
        <p className="text-sm font-semibold">Cargando tu panel...</p>
      </div>,
    );
  }

  if (!user) {
    return shell(
      <div className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] px-8 py-10 text-center">
        <p className="text-lg font-semibold">Debes iniciar sesión para acceder a este panel.</p>
        <Link
          to="/auth"
          className="mt-4 inline-flex rounded-2xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
        >
          Iniciar sesión
        </Link>
      </div>,
    );
  }

  if (!isReseller) {
    return shell(
      <div className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] px-8 py-10 text-center">
        <p className="text-lg font-semibold">No tienes permiso para acceder a este panel.</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Este espacio está reservado para usuarios con rol de reseller.
        </p>
      </div>,
    );
  }

  const greetingName = displayName || user.email?.split('@')[0] || 'reseller';

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex-1 px-4 py-6 text-white sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1180px] space-y-3.5">
          {/* Encabezado */}
          <section id="tour-reseller-hero" className="flex flex-wrap items-end justify-between gap-3.5 pt-1 sm:pt-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Panel de reseller</p>
              <h1 className="mt-1.5 font-display text-[25px] font-bold leading-tight tracking-tight text-white sm:text-[30px]">
                Hola, {greetingName}
              </h1>
              <p className="mt-1 text-[13px] text-[#98a1b3]">
                {counts.total} {counts.total === 1 ? 'suscripción' : 'suscripciones'} · {activeClientCount}{' '}
                {activeClientCount === 1 ? 'cliente activo' : 'clientes activos'}
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <ResellerPushButton />
              <button
                id="tour-reseller-messages"
                type="button"
                onClick={() => setMessagesDialogOpen(true)}
                className={HERO_BUTTON}
              >
                <MessageSquareText className="h-4 w-4 text-[#5aaeff]" aria-hidden="true" />
                Mensajes
              </button>
              <button
                type="button"
                onClick={() => launchResellerTour(navigate, user?.id ?? null, 'dashboard')}
                className={HERO_BUTTON}
              >
                <PlayCircle className="h-4 w-4 text-[#5aaeff]" aria-hidden="true" />
                Tutorial
              </button>
            </div>
          </section>

          {loadError && (
            <div className="rounded-[18px] border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              {loadError}
            </div>
          )}

          <div id="tour-reseller-kpis">
            <ResellerKpiCards
              totalSold={kpis.totalSold}
              totalProfit={kpis.totalProfit}
              pricedCount={kpis.pricedCount}
              unpricedCount={kpis.unpricedCount}
              dueSoonCount={counts.dueSoon}
              pendingCount={counts.pending}
              onShowUnpriced={() => {
                setFilter('unpriced');
                document.getElementById('tour-reseller-filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
          </div>

          <div id="tour-reseller-attention">
            <ResellerAttentionPanel
              items={attentionItems}
              renewingId={renewingId}
              onRenew={handleRenew}
              onContact={handleQuickContact}
              costOf={costOf}
            />
          </div>

          <div id="tour-reseller-filters" className="scroll-mt-24 pt-2">
            <ResellerFiltersBar
              filter={filter}
              onFilterChange={setFilter}
              search={search}
              onSearchChange={setSearch}
              sort={sort}
              onSortChange={setSort}
              totalCount={counts.total}
              dueSoonCount={counts.dueSoon}
              pendingCount={counts.pending}
              expiredCount={counts.expired}
              cancelledCount={counts.cancelled}
              unpricedCount={kpis.unpricedCount}
            />
          </div>

          <div id="tour-reseller-clients" className={`${RESELLER_CARD} overflow-hidden`}>
            {groups.length > 0 && (
              <div className={`hidden h-[38px] items-center border-b border-[#1c2230] px-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#647086] lg:grid lg:py-0 ${ROW_COLS}`}>
                <span>Cliente</span>
                <span>Servicios</span>
                <span>Próximo vence</span>
                <span className="text-right">Tu precio</span>
                <span aria-hidden="true" />
              </div>
            )}
            {groups.map((group) => (
              <ResellerClientGroup
                key={group.key}
                group={group}
                isOpen={openGroups.includes(group.key)}
                onToggleGroup={toggleGroup}
                openRowIds={openRowIds}
                onToggleRow={toggleRow}
                drafts={drafts}
                savingIds={savingIds}
                renewingId={renewingId}
                credentialUpdatedIds={credentialUpdatedIds}
                comboItemsBySubId={comboItemsBySubId}
                costOf={costOf}
                profitOf={profitOf}
                draftProfitOf={draftProfitOf}
                onDraftChange={handleDraftChange}
                onSave={handleSave}
                onRenew={handleRenew}
                onSendMessage={handleSendMessage}
                onCopy={handleCopy}
              />
            ))}

            {groups.length === 0 && (
              <div className="px-4 py-10 text-center text-sm text-[#98a1b3]">
                No hay suscripciones que coincidan con el filtro seleccionado.
              </div>
            )}
          </div>

          <div id="tour-reseller-gaming">
            <ResellerGamingOrders userId={user.id} />
          </div>

          {/* En celular "Cuenta" de la barra inferior trae aquí: el cierre de
              sesión tiene que estar a mano (en computadora también está en
              el menú de la cabecera). */}
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={async () => { await signOut(); navigate('/'); }}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-red-400/25 px-4 text-[13px] font-semibold text-[#f87171] transition hover:bg-red-500/[0.08]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </div>
      </main>

      <ResellerMessageTemplatesDialog
        open={messagesDialogOpen}
        onOpenChange={setMessagesDialogOpen}
        templates={templates}
        saveTemplate={saveTemplate}
        resetTemplate={resetTemplate}
        types={CLIENT_MESSAGE_TEMPLATE_TYPES}
      />
    </div>
  );
};

export default ResellerDashboard;

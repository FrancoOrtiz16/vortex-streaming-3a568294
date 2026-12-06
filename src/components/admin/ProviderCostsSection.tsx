import { Link } from 'react-router-dom';
import { StockCostReconciliation } from './StockCostReconciliation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  ToggleLeft,
  CheckCircle2,
  Search,
  Info,
  MoreHorizontal,
  BarChart2,
  Layers,
  DollarSign,
  FileText,
  Mail,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { MetricTile } from './MetricTile';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { FilterChip } from './FilterChip';
import { mergeResellerPriceRows, resolveResellerUnitPrice, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';
import { fetchPromoRegularPrices } from '@/lib/servicePricePromotions';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

interface ProviderCost {
  id: string;
  service_name: string;
  cost_per_account: number;
  profiles_per_account: number;
  cost_per_profile: number;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  tipo: string;
  purchase_amount?: number | null;
  purchase_usd_rate?: number | null;
  inventory_profile_id?: string | null;
  account_email?: string | null;
  service_id?: string | null;
  sale_price_per_profile?: number | null;
  linked_subscription_id?: string | null;
  provider_id?: string | null;
  provider_account_id?: string | null;
}

interface ProviderCostForm {
  id?: string;
  service_name: string;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string;
  is_active: boolean;
  tipo: string;
  account_email?: string | null;
  service_id?: string | null;
  sale_price_per_profile?: number;
  linked_subscription_id?: string | null;
  provider_id?: string | null;
  provider_account_id?: string | null;
}

interface ProviderAccountOption {
  id: string;
  service_name: string;
  credential_email: string;
}

interface Provider {
  id: string;
  name: string;
  product_name: string;
  service_id: string | null;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string | null;
  is_active: boolean;
}

interface ProfileEconomics {
  active: number;
  free: number;
  realCostPerProfile: number | null;
  /** null cuando no hay perfiles activos: no hay costo real por perfil
   *  conocido, así que no se puede afirmar una ganancia/pérdida. */
  profit: number | null;
  pricedCount: number;
  estimatedCount: number;
  /** Solo para tipo "profile": de dónde salió el precio usado para la ganancia. */
  priceSource?: 'payment' | 'subscription' | 'manual';
}

interface AccountRevenue {
  pricedCount: number;
  totalRevenue: number;
}

interface BuyerBreakdown {
  resellerActive: number;
  clientActive: number;
  resellerPriced: number;
  clientPriced: number;
}

/** Precio real resuelto para una suscripción vinculada a un costo tipo
 * "profile": el pago aprobado más reciente manda porque es lo que
 * realmente se cobró; si todavía no hay pago aprobado, se usa el precio
 * configurado en la suscripción (reseller_sale_price o custom_price). */
interface LinkedSubscriptionPrice {
  price: number;
  source: 'payment' | 'subscription';
}

const emptyCost: ProviderCostForm = {
  service_name: '',
  cost_per_account: 0,
  profiles_per_account: 1,
  notes: '',
  is_active: true,
  tipo: 'account',
  account_email: '',
  service_id: null,
  sale_price_per_profile: 0,
  linked_subscription_id: null,
  provider_id: null,
  provider_account_id: null,
};

const moneyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const formatMoney = (value: number) => moneyFormatter.format(value);
const formatGain = (value: number | null) => value === null ? '—' : `${value > 0 ? '+' : ''}${formatMoney(value)}`;

// Nombre del cliente dueño de una suscripción (no el correo de la cuenta del
// servicio, que es de la credencial compartida, no del comprador).
async function resolveClientDisplayName(userId: string): Promise<string | null> {
  const { data } = await supabase
    .from('profiles')
    .select('display_name, email')
    .eq('user_id', userId)
    .maybeSingle();
  return data?.display_name || data?.email || null;
}

const gainPillStyle = (profit: number | null): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  padding: '4px 10px',
  borderRadius: 8,
  fontWeight: 700,
  fontSize: 13,
  background: profit > 0 ? 'rgba(34,197,94,0.14)' : profit < 0 ? 'rgba(239,68,68,0.16)' : 'rgba(96,165,250,0.14)',
  color: profit > 0 ? '#4ade80' : profit < 0 ? '#f87171' : '#60a5fa',
  border: profit < 0 ? '0.5px solid rgba(239,68,68,0.4)' : '0.5px solid transparent',
});

function paidOrLegacyCost(cost: ProviderCost) {
  return cost.purchase_amount == null ? cost.cost_per_account
    : cost.purchase_amount * (cost.purchase_usd_rate ?? 1);
}

function purchasedCostPerProfile(cost: ProviderCost) {
  return paidOrLegacyCost(cost) / Math.max(1, cost.profiles_per_account);
}

// Costo real, perfiles activos/libres y ganancia por perfil: una sola
// definición usada por la tabla de escritorio, las tarjetas móviles y
// cualquier otro lugar que necesite estos números por fila.
function computeProfileEconomics(
  cost: ProviderCost,
  activeCounts: Record<string, number>,
  linkedActiveMap: Record<string, boolean>,
  revenueByEmail: Record<string, AccountRevenue>,
  buyerBreakdownByEmail: Record<string, BuyerBreakdown> = {},
  resellerPrice = 0,
  clientPrice = 0,
  linkedPriceMap: Record<string, LinkedSubscriptionPrice> = {}
): ProfileEconomics {
  const salePrice = cost.sale_price_per_profile ?? 0;

  if (cost.tipo === 'profile') {
    const isActive = cost.linked_subscription_id
      ? linkedActiveMap[cost.linked_subscription_id] || false
      : false;
    const linked = cost.linked_subscription_id ? linkedPriceMap[cost.linked_subscription_id] : undefined;
    const effectiveSalePrice = linked?.price ?? salePrice;
    return {
      active: isActive ? 1 : 0,
      free: isActive ? 0 : 1,
      realCostPerProfile: null,
      profit: effectiveSalePrice - purchasedCostPerProfile(cost),
      pricedCount: linked ? 1 : 0,
      estimatedCount: linked ? 0 : (isActive ? 1 : 0),
      priceSource: linked?.source ?? 'manual',
    };
  }

  const email = cost.account_email;
  const active = email ? activeCounts[email] || 0 : 0;
  const totalProfiles = cost.profiles_per_account || 0;
  const free = Math.max(0, totalProfiles - active);
  const realCostPerProfile = active > 0 ? paidOrLegacyCost(cost) / active : null;
  const perProfileCostForProfit = active > 0 ? purchasedCostPerProfile(cost) : null;

  // Perfiles vendidos directo o por reseller pagan precios distintos: se usa
  // el ingreso real (payment_history) donde existe y, para el resto (p.ej.
  // perfiles dentro de un combo, que no tienen pago propio desglosado), se
  // estima según si ese perfil es de un reseller o de un cliente particular
  // (cada uno con su propio precio) en vez de asumir un único precio para
  // todos los perfiles sin pago registrado.
  const revenue = email ? revenueByEmail[email] : undefined;
  const pricedCount = Math.min(revenue?.pricedCount ?? 0, active);
  const estimatedCount = Math.max(0, active - pricedCount);

  const breakdown = email ? buyerBreakdownByEmail[email] : undefined;
  const resellerUnpriced = breakdown ? Math.max(0, breakdown.resellerActive - breakdown.resellerPriced) : 0;
  const clientUnpriced = breakdown ? Math.max(0, breakdown.clientActive - breakdown.clientPriced) : 0;
  const estimatedRevenue = breakdown
    ? resellerUnpriced * resellerPrice + clientUnpriced * clientPrice
    : estimatedCount * salePrice;

  const blendedRevenuePerProfile = active > 0
    ? ((revenue?.totalRevenue ?? 0) + estimatedRevenue) / active
    : salePrice;

  return {
    active,
    free,
    realCostPerProfile,
    profit: perProfileCostForProfit === null ? null : blendedRevenuePerProfile - perProfileCostForProfit,
    pricedCount,
    estimatedCount,
  };
}

export function ProviderCostsSection() {
  const [costs, setCosts] = useState<ProviderCost[]>([]);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const [providers, setProviders] = useState<Provider[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'all' | 'profile' | 'account'>('account');
  const [serviceOptions, setServiceOptions] = useState<Array<{ id: string; name: string; plan_type?: string }>>([]);
  const [servicePricesById, setServicePricesById] = useState<Record<string, number>>({});
  // Precio regular de los servicios con promoción de precio activa (ver servicePricePromotions.ts).
  const [promoRegularById, setPromoRegularById] = useState<Record<string, number>>({});
  const [servicePricesByName, setServicePricesByName] = useState<Record<string, number>>({});
  const [resellerPriceDefaults, setResellerPriceDefaults] = useState<ResellerPriceOverrideRow[]>([]);
  const [providerAccountOptions, setProviderAccountOptions] = useState<ProviderAccountOption[]>([]);
  const [activeCounts, setActiveCounts] = useState<Record<string, number>>({});
  const [revenueByEmail, setRevenueByEmail] = useState<Record<string, AccountRevenue>>({});
  const [buyerBreakdownByEmail, setBuyerBreakdownByEmail] = useState<Record<string, BuyerBreakdown>>({});
  const [linkedActiveMap, setLinkedActiveMap] = useState<Record<string, boolean>>({});
  const [linkedPriceMap, setLinkedPriceMap] = useState<Record<string, LinkedSubscriptionPrice>>({});
  const [editing, setEditing] = useState<ProviderCostForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [subscriptionCodeInput, setSubscriptionCodeInput] = useState('');
  const [resolvedSubscriptionLabel, setResolvedSubscriptionLabel] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [resolvingCode, setResolvingCode] = useState(false);
  // Solo visual: muestra notas / ID del servicio en el panel de edición.
  const [costMoreOpen, setCostMoreOpen] = useState(false);

  // Save form to localStorage when editing changes
  useEffect(() => {
    if (editing) {
      try {
        localStorage.setItem('provider_cost_form_draft', JSON.stringify(editing));
      } catch (e) {}
    }
  }, [editing]);

  // Restore form draft on mount if formOpen was true
  useEffect(() => {
    try {
      const draft = localStorage.getItem('provider_cost_form_draft');
      const wasOpen = localStorage.getItem('provider_cost_form_open');
      if (draft && wasOpen === 'true') {
        setEditing(JSON.parse(draft));
        setFormOpen(true);
      }
    } catch (e) {}
  }, []);

  // Track formOpen in localStorage
  useEffect(() => {
    try {
      localStorage.setItem('provider_cost_form_open', String(formOpen));
    } catch (e) {}
  }, [formOpen]);

  useEffect(() => {
    if (editing?.tipo !== 'profile') return;
    if (!subscriptionCodeInput.trim()) {
      setResolvedSubscriptionLabel(null);
      setCodeError(null);
      setEditing((prev) => prev && ({ ...prev, linked_subscription_id: null }));
      return;
    }

    setResolvingCode(true);
    const timeout = setTimeout(async () => {
      const { data, error } = await supabase.rpc('find_subscription_by_code', {
        p_code: subscriptionCodeInput.trim(),
      });

      if (error || !data || data.length === 0) {
        setResolvedSubscriptionLabel(null);
        setCodeError('No se encontró ninguna suscripción con ese ID');
        setEditing((prev) => prev && ({ ...prev, linked_subscription_id: null }));
      } else {
        const match = data[0];
        const { data: subRow } = await supabase
          .from('subscriptions')
          .select('user_id')
          .eq('id', match.id)
          .maybeSingle();
        const clientName = subRow?.user_id ? await resolveClientDisplayName(subRow.user_id) : null;
        setResolvedSubscriptionLabel(`${match.service_name} — ${clientName || match.profile_name || 'sin datos'}`);
        setCodeError(null);
        setEditing((prev) => prev && ({ ...prev, linked_subscription_id: match.id }));
      }
      setResolvingCode(false);
    }, 500);

    return () => clearTimeout(timeout);
  }, [subscriptionCodeInput, editing?.tipo]);

  const fetchCosts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('provider_costs')
      .select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, notes, is_active, created_at, tipo, account_email, service_id, sale_price_per_profile, linked_subscription_id, provider_id, provider_account_id, inventory_profile_id, purchase_amount, purchase_usd_rate')
      .order('created_at', { ascending: false });

    if (error) {
      toast.error('Error cargando los costos de proveedor');
      setCosts([]);
    } else {
      setCosts((data as ProviderCost[]) || []);
    }
    setLoading(false);
  };

  const fetchServiceNames = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('id, name, price, plan_type')
      .order('name', { ascending: true });

    if (!error && data) {
      const services = (data as Array<{ id: string; name: string; price?: number; plan_type?: string }> ) || [];
      setServiceOptions(services.map((s) => ({ id: s.id, name: s.name, plan_type: s.plan_type })));
      const byId: Record<string, number> = {};
      const byName: Record<string, number> = {};
      services.forEach((s) => {
        const price = typeof s.price === 'number' ? s.price : 0;
        byId[s.id] = price;
        byName[s.name.toLowerCase()] = price;
      });
      setServicePricesById(byId);
      setPromoRegularById(await fetchPromoRegularPrices());
      setServicePricesByName(byName);
    }
  };

  const fetchResellerPriceDefaults = async () => {
    const { data, error } = await supabase
      .from('reseller_price_defaults')
      .select('service_id, custom_price, discount_percent');

    if (!error && data) {
      setResellerPriceDefaults(data as ResellerPriceOverrideRow[]);
    }
  };

  const fetchProviders = async () => {
    const { data, error } = await supabase
      .from('providers')
      .select('id, name, product_name, service_id, cost_per_account, profiles_per_account, notes, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (!error && data) {
      setProviders(data as Provider[]);
    }
  };

  // Cuentas reales de Stock (provider_accounts), desencriptadas vía RPC, para
  // que "Cuenta completa" se vincule seleccionando en vez de tipeando el
  // correo a mano — así no se puede desalinear con la suscripción real.
  const fetchProviderAccountOptions = async () => {
    const { data, error } = await supabase.rpc('get_provider_accounts_decrypted');
    if (error || !data) {
      setProviderAccountOptions([]);
      return;
    }
    setProviderAccountOptions(
      (data as Array<{ id: string; service_name: string; credential_email: string }>).map((acc) => ({
        id: acc.id,
        service_name: acc.service_name,
        credential_email: acc.credential_email,
      }))
    );
  };

  const fetchProviderAccountsAndActiveCounts = async () => {
    const { data: costsData, error: costsErr } = await supabase
      .from('provider_costs')
      .select('account_email')
      .eq('tipo', 'account');

    if (costsErr || !costsData) {
      setActiveCounts({});
      setRevenueByEmail({});
      return;
    }

    const emails = new Set<string>();
    (costsData as { account_email: string | null }[]).forEach((row) => {
      const email = row.account_email || '';
      if (email) emails.add(email);
    });

    if (emails.size === 0) {
      setActiveCounts({});
      setRevenueByEmail({});
      setBuyerBreakdownByEmail({});
      return;
    }

    const emailList = Array.from(emails);

    const [countsRes, revenueRes, breakdownRes] = await Promise.all([
      supabase.rpc('get_active_profile_counts_by_email', { p_emails: emailList }),
      supabase.rpc('get_active_profile_revenue_by_email', { p_emails: emailList }),
      supabase.rpc('get_active_profile_buyer_breakdown_by_email', { p_emails: emailList }),
    ]);

    if (countsRes.error || !countsRes.data) {
      setActiveCounts({});
    } else {
      const counts: Record<string, number> = {};
      (countsRes.data as { account_email: string; active_count: number }[]).forEach((row) => {
        counts[row.account_email] = Number(row.active_count) || 0;
      });
      setActiveCounts(counts);
    }

    if (revenueRes.error || !revenueRes.data) {
      setRevenueByEmail({});
    } else {
      const revenue: Record<string, AccountRevenue> = {};
      (revenueRes.data as { account_email: string; priced_count: number; total_revenue: number }[]).forEach((row) => {
        revenue[row.account_email] = {
          pricedCount: Number(row.priced_count) || 0,
          totalRevenue: Number(row.total_revenue) || 0,
        };
      });
      setRevenueByEmail(revenue);
    }

    if (breakdownRes.error || !breakdownRes.data) {
      // Función nueva y opcional: si todavía no se corrió el SQL que la crea,
      // se sigue mostrando la ganancia estimada con el precio único de antes.
      setBuyerBreakdownByEmail({});
    } else {
      const breakdown: Record<string, BuyerBreakdown> = {};
      (breakdownRes.data as {
        account_email: string;
        reseller_active_count: number;
        client_active_count: number;
        reseller_priced_count: number;
        client_priced_count: number;
      }[]).forEach((row) => {
        breakdown[row.account_email] = {
          resellerActive: Number(row.reseller_active_count) || 0,
          clientActive: Number(row.client_active_count) || 0,
          resellerPriced: Number(row.reseller_priced_count) || 0,
          clientPriced: Number(row.client_priced_count) || 0,
        };
      });
      setBuyerBreakdownByEmail(breakdown);
    }
  };

  const fetchLinkedProfileStatus = async (currentCosts: ProviderCost[]) => {
    const linkedIds = Array.from(new Set(
      currentCosts
        .filter((c) => c.tipo === 'profile' && c.linked_subscription_id)
        .map((c) => c.linked_subscription_id as string)
    ));
    if (linkedIds.length === 0) {
      setLinkedActiveMap({});
      setLinkedPriceMap({});
      return;
    }

    const [subsRes, paymentsRes] = await Promise.all([
      supabase.from('subscriptions').select('id, status, reseller_sale_price, custom_price').in('id', linkedIds),
      supabase
        .from('payment_history')
        .select('subscription_id, amount, created_at')
        .eq('status', 'approved')
        .in('subscription_id', linkedIds)
        .order('created_at', { ascending: false }),
    ]);

    if (subsRes.error || !subsRes.data) {
      setLinkedActiveMap({});
    } else {
      const map: Record<string, boolean> = {};
      (subsRes.data as { id: string; status: string }[]).forEach((s) => {
        map[s.id] = s.status === 'active';
      });
      setLinkedActiveMap(map);
    }

    // El pago aprobado más reciente manda (es lo que de verdad se cobró); si
    // todavía no hay ninguno, se usa el precio configurado en la propia
    // suscripción. Si no hay ninguno de los dos, computeProfileEconomics cae
    // al campo manual "Precio de venta por perfil", como siempre.
    const priceMap: Record<string, LinkedSubscriptionPrice> = {};

    if (!subsRes.error && subsRes.data) {
      (subsRes.data as { id: string; reseller_sale_price: number | null; custom_price: number | null }[]).forEach((s) => {
        const configured = s.reseller_sale_price ?? s.custom_price;
        if (configured !== null && configured !== undefined) {
          priceMap[s.id] = { price: Number(configured), source: 'subscription' };
        }
      });
    }

    if (!paymentsRes.error && paymentsRes.data) {
      const seen = new Set<string>();
      (paymentsRes.data as { subscription_id: string | null; amount: number; created_at: string }[]).forEach((p) => {
        // Ya viene ordenado desc por created_at: la primera fila de cada
        // suscripción es su pago aprobado más reciente.
        if (!p.subscription_id || seen.has(p.subscription_id)) return;
        seen.add(p.subscription_id);
        priceMap[p.subscription_id] = { price: Number(p.amount), source: 'payment' };
      });
    }

    setLinkedPriceMap(priceMap);
  };

  useEffect(() => {
    fetchCosts();
    fetchServiceNames();
    fetchResellerPriceDefaults();
    fetchProviders();
    fetchProviderAccountsAndActiveCounts();
    fetchProviderAccountOptions();
  }, []);

  useRealtimeRefresh(
    'admin-provider-costs',
    ['provider_costs', 'providers', 'subscriptions', 'reseller_price_defaults', 'services'],
    () => {
      void fetchCosts();
      void fetchResellerPriceDefaults();
      void fetchProviders();
      void fetchProviderAccountsAndActiveCounts();
    },
  );


  // Precio reseller efectivo por servicio: precio base del catálogo con el
  // default global de reseller_price_defaults aplicado encima (misma regla
  // que usa el catálogo público vía useResellerPrice). Sirve para autocompletar
  // "Precio de venta por perfil" sin que el admin tenga que escribirlo a mano.
  const resellerPriceByServiceId = useMemo(() => {
    const merged = mergeResellerPriceRows(resellerPriceDefaults, []);
    const result: Record<string, number> = {};
    Object.keys(servicePricesById).forEach((serviceId) => {
      result[serviceId] = resolveResellerUnitPrice(merged[serviceId], servicePricesById[serviceId], promoRegularById[serviceId] ?? null);
    });
    return result;
  }, [resellerPriceDefaults, servicePricesById, promoRegularById]);

  // Resuelve el "Precio de venta por perfil" para una fila tipo "profile"
  // vinculada a una suscripción puntual: el comprador es uno solo, así que
  // se puede determinar sin ambigüedad si es reseller o cliente particular.
  // Reseller → su precio negociado (reseller_prices) si tiene uno propio,
  // si no el default global de reseller; cliente particular → precio de
  // catálogo del servicio. Sin suscripción vinculada todavía (fila nueva
  // sin linkear), se usa el mismo default de reseller como mejor estimado.
  const resolveProfileSalePrice = useCallback(async (
    linkedSubscriptionId: string | null | undefined,
    serviceId: string | undefined,
    clientPrice: number
  ): Promise<number> => {
    const resellerFallback = serviceId ? resellerPriceByServiceId[serviceId] ?? clientPrice : clientPrice;
    if (!linkedSubscriptionId) return resellerFallback;

    const { data: sub } = await supabase
      .from('subscriptions')
      .select('user_id')
      .eq('id', linkedSubscriptionId)
      .maybeSingle();
    if (!sub?.user_id) return resellerFallback;

    const { data: roleRows } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', sub.user_id)
      .eq('role', 'reseller');
    const isReseller = (roleRows || []).length > 0;
    if (!isReseller) return clientPrice;
    if (!serviceId) return resellerFallback;

    const { data: overrideRows } = await supabase
      .from('reseller_prices')
      .select('service_id, custom_price, discount_percent')
      .eq('reseller_id', sub.user_id)
      .eq('service_id', serviceId);
    const merged = mergeResellerPriceRows(resellerPriceDefaults, (overrideRows as ResellerPriceOverrideRow[]) || []);
    return resolveResellerUnitPrice(merged[serviceId], clientPrice, promoRegularById[serviceId] ?? null);
  }, [resellerPriceByServiceId, resellerPriceDefaults, promoRegularById]);

  // Resuelve el precio para una fila tipo "cuenta completa": como una misma
  // cuenta puede tener perfiles activos de resellers y de clientes
  // particulares al mismo tiempo, se pondera por cuántos activos hay de
  // cada tipo (mismo criterio que ya usa la estimación de ganancia).
  const resolveAccountSalePrice = useCallback((
    accountEmail: string | null | undefined,
    resellerPrice: number,
    clientPrice: number
  ): number => {
    const breakdown = accountEmail ? buyerBreakdownByEmail[accountEmail] : undefined;
    if (!breakdown) return resellerPrice || clientPrice || 0;
    const { resellerActive, clientActive } = breakdown;
    const total = resellerActive + clientActive;
    if (total === 0) return resellerPrice || clientPrice || 0;
    return (resellerActive * resellerPrice + clientActive * clientPrice) / total;
  }, [buyerBreakdownByEmail]);

  useEffect(() => {
    fetchLinkedProfileStatus(costs);
  }, [costs]);

  const activeCosts = useMemo(() => costs.filter((cost) => cost.is_active), [costs]);

  const providerNameById = useMemo(() => {
    const map: Record<string, string> = {};
    providers.forEach((provider) => {
      map[provider.id] = provider.product_name || provider.name;
    });
    return map;
  }, [providers]);

  // Filas del mismo proveedor real (vinculado o por nombre de servicio) se
  // ordenan juntas para que la tabla se lea ordenada en vez de mezclada.
  const groupKeyForCost = useCallback(
    (cost: ProviderCost) => (cost.provider_id && providerNameById[cost.provider_id]) || cost.service_name,
    [providerNameById]
  );

  const filteredCosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = costs.filter((cost) => {
      if (tipoFilter !== 'all' && cost.tipo !== tipoFilter) return false;
      if (!q) return true;
      const serviceName = (cost.service_name || '').toLowerCase();
      const accountEmail = (cost.account_email || '').toLowerCase();
      const notes = (cost.notes || '').toLowerCase();
      return serviceName.includes(q) || accountEmail.includes(q) || notes.includes(q);
    });
    return [...matches].sort((a, b) => groupKeyForCost(a).localeCompare(groupKeyForCost(b), 'es'));
  }, [costs, searchQuery, tipoFilter, groupKeyForCost]);

  const kpiStats = useMemo(() => {
    const count = activeCosts.length;
    const total = activeCosts.reduce((sum, cost) => sum + paidOrLegacyCost(cost), 0);

    const purchasedProfiles = activeCosts.reduce((sum, cost) => sum + Math.max(1, cost.profiles_per_account), 0);
    const avg = purchasedProfiles > 0 ? total / purchasedProfiles : 0;

    return { count, total, avg };
  }, [activeCosts]);

  // Mismo criterio que el autocompletado de "Precio de venta por perfil":
  // resuelve el servicio del catálogo de una fila por su service_id (ya
  // guardado, sea tipo "profile" o "account") y solo si una fila vieja
  // todavía no lo tiene, cae a coincidencia de nombre como antes, para
  // poder aplicarle su precio de reseller y de cliente particular a la
  // ganancia.
  const getServiceIdForCost = useCallback(
    (cost: ProviderCost) =>
      cost.service_id ?? serviceOptions.find((svc) => svc.name.toLowerCase() === cost.service_name.trim().toLowerCase())?.id,
    [serviceOptions]
  );

  const previewCostPerProfile = useMemo(() => {
    if (!editing) return 0;
    const profiles = editing.profiles_per_account || 1;
    const accountCost = editing.cost_per_account || 0;
    return profiles > 0 ? accountCost / profiles : 0;
  }, [editing]);

  const openNewForm = () => {
    setEditing({ ...emptyCost });
    setSubscriptionCodeInput('');
    setResolvedSubscriptionLabel(null);
    setCodeError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setEditing(null);
    setFormOpen(false);
    setSubscriptionCodeInput('');
    setResolvedSubscriptionLabel(null);
    setCodeError(null);
    try {
      localStorage.removeItem('provider_cost_form_draft');
      localStorage.removeItem('provider_cost_form_open');
    } catch (e) {}
  };

  const handleSelectProvider = (providerId: string) => {
    if (!providerId) {
      setEditing((prev) => prev && ({ ...prev, provider_id: null }));
      return;
    }
    const provider = providers.find((p) => p.id === providerId);
    if (!provider) return;
    setEditing((prev) => {
      if (!prev) return prev;
      if (prev.tipo === 'profile') {
        // Perfil directo siempre cuenta como 1 perfil por fila: el costo se
        // toma como costo POR PERFIL del producto madre, no el costo total
        // de la cuenta completa del proveedor.
        const costPerProfile = provider.cost_per_account / (provider.profiles_per_account || 1);
        return { ...prev, provider_id: provider.id, cost_per_account: costPerProfile };
      }
      return {
        ...prev,
        provider_id: provider.id,
        cost_per_account: provider.cost_per_account,
        profiles_per_account: provider.profiles_per_account,
      };
    });
  };

  // Al elegir una cuenta real de Stock, el correo se toma de ahí (fuente de
  // verdad) en vez de tipearse: ya no puede desalinearse con la cuenta real
  // que usan las suscripciones.
  const handleSelectProviderAccount = (accountId: string) => {
    if (!accountId) {
      setEditing((prev) => prev && ({ ...prev, provider_account_id: null }));
      return;
    }
    const account = providerAccountOptions.find((a) => a.id === accountId);
    if (!account) return;
    setEditing((prev) => prev && ({ ...prev, provider_account_id: account.id, account_email: account.credential_email }));
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.service_name.trim()) {
      toast.error('El nombre del servicio es obligatorio');
      return;
    }
    if (editing.profiles_per_account < 1) {
      toast.error('Perfiles por cuenta debe ser al menos 1');
      return;
    }
    if (editing.tipo === 'profile' && !editing.service_id) {
      toast.error('Selecciona un servicio vinculado para el tipo Perfil');
      return;
    }

    setSaving(true);
    try {
      const resolvedServiceId = editing.service_id
        ?? serviceOptions.find((svc) => svc.name.toLowerCase() === editing.service_name.trim().toLowerCase())?.id;
      const resellerPrice = resolvedServiceId ? resellerPriceByServiceId[resolvedServiceId] ?? 0 : 0;
      const clientPrice = resolvedServiceId ? servicePricesById[resolvedServiceId] ?? 0 : 0;

      const resolvedSalePrice = editing.tipo === 'profile'
        ? await resolveProfileSalePrice(editing.linked_subscription_id, resolvedServiceId, clientPrice)
        : resolveAccountSalePrice(editing.account_email, resellerPrice, clientPrice);

      const payload = {
        service_name: editing.service_name.trim(),
        cost_per_account: editing.cost_per_account,
        profiles_per_account: editing.tipo === 'profile' ? 1 : editing.profiles_per_account,
        notes: editing.notes || null,
        is_active: editing.is_active,
        tipo: editing.tipo,
        account_email: editing.tipo === 'profile' ? null : (editing.account_email || null),
        service_id: editing.service_id || null,
        sale_price_per_profile: Math.round((resolvedSalePrice || 0) * 100) / 100,
        linked_subscription_id: editing.tipo === 'profile' ? (editing.linked_subscription_id || null) : null,
        provider_id: editing.provider_id || null,
        provider_account_id: editing.tipo === 'account' ? (editing.provider_account_id || null) : null,
      };

      if (editing.id) {
        const { error } = await supabase.from('provider_costs').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast.success('Costo actualizado correctamente');
      } else {
        const { error } = await supabase.from('provider_costs').insert(payload);
        if (error) throw error;
        toast.success('Costo guardado correctamente');
      }

      await fetchCosts();
      closeForm();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (cost: ProviderCost) => {
    setEditing({
      id: cost.id,
      service_name: cost.service_name,
      cost_per_account: cost.cost_per_account,
      profiles_per_account: cost.profiles_per_account,
      notes: cost.notes || '',
      is_active: cost.is_active,
      tipo: cost.tipo,
      account_email: cost.account_email ?? '',
      service_id: cost.service_id ?? null,
      sale_price_per_profile: cost.sale_price_per_profile ?? 0,
      linked_subscription_id: cost.linked_subscription_id ?? null,
      provider_id: cost.provider_id ?? null,
      provider_account_id: cost.provider_account_id ?? null,
    });
    if (cost.linked_subscription_id) {
      const code = `VORTEX-${cost.linked_subscription_id.slice(0, 8).toUpperCase()}`;
      setSubscriptionCodeInput(code);
      supabase
        .from('subscriptions')
        .select('service_name, profile_name, user_id')
        .eq('id', cost.linked_subscription_id)
        .single()
        .then(async ({ data }) => {
          if (data) {
            const clientName = data.user_id ? await resolveClientDisplayName(data.user_id) : null;
            setResolvedSubscriptionLabel(`${data.service_name} — ${clientName || data.profile_name || 'sin datos'}`);
          }
        });
    } else {
      setSubscriptionCodeInput('');
      setResolvedSubscriptionLabel(null);
    }
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (deletingIdsRef.current.has(id)) return;
    if (!window.confirm('¿Eliminar este costo de proveedor? Esta acción no se puede deshacer.')) return;
    deletingIdsRef.current.add(id);
    try {
      const { error } = await supabase.from('provider_costs').delete().eq('id', id);
      if (error) {
        toast.error('Error al eliminar el costo');
        return;
      }
      toast.success('Costo eliminado');
      fetchCosts();
    } finally {
      deletingIdsRef.current.delete(id);
    }
  };

  const toggleActive = async (cost: ProviderCost) => {
    // Update UI immediately (optimistic update)
    setCosts((prevCosts) =>
      prevCosts.map((c) => (c.id === cost.id ? { ...c, is_active: !c.is_active } : c))
    );

    const { error } = await supabase
      .from('provider_costs')
      .update({ is_active: !cost.is_active })
      .eq('id', cost.id);

    if (error) {
      toast.error('Error al cambiar el estado');
      // Revert the optimistic update on error
      setCosts((prevCosts) =>
        prevCosts.map((c) => (c.id === cost.id ? { ...c, is_active: cost.is_active } : c))
      );
      return;
    }
    toast.success(cost.is_active ? 'Costo desactivado' : 'Costo activado');
  };

  return (
    <div className="px-3 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Costos de Proveedor</h2>
          <p className="text-sm text-muted-foreground mt-1">Compras registradas en Stock, costos anteriores y ocupación por cuenta</p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex w-full items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors sm:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nuevo costo manual</span>
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <Link className="admin-btn primary" to="/admin-access/stock">Registrar compra en Stock</Link>
        <StockCostReconciliation />
        <Link className="admin-btn" to="/admin-access/sales">Ganancia por venta</Link>
      </div>

      <div className="mb-6 relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por servicio, correo o notas..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary/50 text-sm border border-transparent focus:border-primary/50 focus:outline-none transition-colors"
        />
      </div>

      <div className="flex items-center gap-2 mb-6">
        <FilterChip
          active={tipoFilter === 'account'}
          onClick={() => setTipoFilter((prev) => (prev === 'account' ? 'all' : 'account'))}
        >
          Cuenta completa
        </FilterChip>
        <FilterChip
          active={tipoFilter === 'profile'}
          onClick={() => setTipoFilter((prev) => (prev === 'profile' ? 'all' : 'profile'))}
        >
          Perfil
        </FilterChip>
      </div>

      <div className="kpis">
        <MetricTile label="Servicios registrados" value={kpiStats.count} />
        <MetricTile label="Costo del inventario activo" value={formatMoney(kpiStats.total)} color="var(--admin-red)" />
        <MetricTile label="Costo por perfil comprado" value={formatMoney(kpiStats.avg)} color="var(--admin-red)" />
      </div>

      <AdminDrawer
        open={formOpen}
        onOpenChange={(next) => { if (!next) closeForm(); }}
        title={editing?.id ? (
          <div className="flex items-center gap-3">
            <span className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[13px] border border-[#1a8cff]/30 bg-[#1a8cff]/[0.1] text-[#5aaeff]">
              <DollarSign className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate">{editing.service_name || 'Editar costo'}</div>
              <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">
                {[editing.tipo === 'profile' ? 'Perfil directo' : 'Cuenta completa', editing.account_email].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
        ) : 'Nuevo costo de proveedor'}
        context={editing ? (editing.id ? (() => {
          const chip = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
          const linkedProvider = providers.find((p) => p.id === editing.provider_id);
          return (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={`${chip} font-semibold ${editing.is_active ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-300' : 'border-[#283042] text-[#98a1b3]'}`}>
                ● {editing.is_active ? 'Activo' : 'Inactivo'}
              </span>
              <span className={`${chip} border-[#283042] font-semibold text-white`}>{formatMoney(editing.cost_per_account ?? 0)}</span>
              {editing.tipo !== 'profile' && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>
                  {editing.profiles_per_account} perfil{editing.profiles_per_account === 1 ? '' : 'es'}
                </span>
              )}
              {linkedProvider && (
                <span className={`${chip} max-w-full border-[#1a8cff]/30 bg-[#1a8cff]/[0.07] text-[#5aaeff]`}>
                  <span className="truncate">{linkedProvider.name}</span>
                </span>
              )}
            </div>
          );
        })() : (editing.service_name || 'Lo que pagas al proveedor por un servicio')) : undefined}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={closeForm} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (() => {
          const salePrice = editing.sale_price_per_profile ?? 0;
          const hasSalePrice = !!editing.id || salePrice > 0;
          const profit = hasSalePrice && salePrice > 0 ? salePrice - previewCostPerProfile : null;
          const showMore = costMoreOpen || !!editing.notes || !!subscriptionCodeInput;
          return (
          <>
            <DrawerSection icon={Layers} title="Servicio">
              <DrawerField label="Servicio" full>
                <input
                  value={editing.service_name ?? ''}
                  onChange={(e) =>
                    setEditing((prev) => prev && ({ ...prev, service_name: e.target.value }))
                  }
                  placeholder="Nombre del servicio"
                  list="provider-cost-service-options"
                />
                <datalist id="provider-cost-service-options">
                  {serviceOptions.map((service) => (
                    <option key={service.id} value={service.name} />
                  ))}
                </datalist>
              </DrawerField>
              <div className="full">
                <label>Tipo de costo</label>
                <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
                  {[
                    { value: 'account', label: 'Cuenta completa' },
                    { value: 'profile', label: 'Perfil directo' },
                  ].map((opt) => {
                    const selected = (editing.tipo ?? 'account') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setEditing((prev) => prev && ({ ...prev, tipo: opt.value }))}
                        className={`h-9 rounded-[10px] border px-1 text-[12.5px] font-semibold transition ${
                          selected ? 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]' : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs text-[#647086]">
                  {(editing.tipo ?? 'account') === 'profile' ? 'Pagas por cada perfil.' : 'Pagas la cuenta y la divides en perfiles.'}
                </p>
              </div>
              <DrawerField label="Servicio vinculado" full>
                <select
                  value={editing.service_id ?? ''}
                  onChange={(e) =>
                    setEditing((prev) => prev && ({ ...prev, service_id: e.target.value || null }))
                  }
                >
                  <option value="">Selecciona un servicio</option>
                  {serviceOptions.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}{service.plan_type ? ` · ${service.plan_type}` : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-[#647086]">Define el precio de venta usado para la ganancia.</p>
              </DrawerField>
            </DrawerSection>

            <DrawerSection icon={DollarSign} title="Costo" aside={editing.provider_id ? 'Sincronizado con el proveedor' : undefined}>
              <DrawerField label="Proveedor (opcional)" full>
                <select
                  value={editing.provider_id ?? ''}
                  onChange={(e) => handleSelectProvider(e.target.value)}
                >
                  <option value="">Sin proveedor (costo manual)</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.product_name} · {provider.name}
                    </option>
                  ))}
                </select>
                {editing.provider_id ? (
                  <p className="mt-1 text-xs text-[#647086]">Se actualiza solo si cambia el precio del proveedor.</p>
                ) : editing.tipo === 'profile' && (
                  <p className="mt-1 text-xs text-[#647086]">
                    ¿No existe el producto madre? Créalo en Proveedores con 1 perfil por cuenta.
                  </p>
                )}
              </DrawerField>
              <DrawerField label={editing.tipo === 'profile' ? 'Costo por perfil ($)' : 'Costo por cuenta ($)'} full={editing.tipo === 'profile'}>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  readOnly={!!editing.provider_id}
                  value={editing.cost_per_account ?? 0}
                  onChange={(e) =>
                    setEditing((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))
                  }
                  className={editing.provider_id ? 'cursor-not-allowed' : undefined}
                />
              </DrawerField>
              {editing.tipo !== 'profile' && (
                <DrawerField label="Perfiles por cuenta">
                  <input
                    type="number"
                    min="1"
                    readOnly={!!editing.provider_id}
                    value={editing.profiles_per_account ?? 1}
                    onChange={(e) =>
                      setEditing((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))
                    }
                    className={editing.provider_id ? 'cursor-not-allowed' : undefined}
                  />
                </DrawerField>
              )}
              <div className="full -mt-1 space-y-0.5 text-xs text-[#98a1b3]">
                <p>
                  Costo real <span className="font-semibold text-white">{formatMoney(previewCostPerProfile)}</span>/perfil
                  {' · '}Venta {hasSalePrice ? <span className="font-semibold text-white">{formatMoney(salePrice)}</span> : <span className="text-[#647086]">se calcula al guardar</span>}
                  {profit !== null && (
                    <>
                      {' · '}
                      <span className={`font-semibold ${profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{formatGain(profit)}</span>
                    </>
                  )}
                </p>
                <p className="text-[#647086]">La venta usa el precio de reseller o de catálogo según quién compró.</p>
              </div>
            </DrawerSection>

            {editing.tipo === 'account' && (
              <DrawerSection icon={Mail} title="Cuenta de Stock" aside="Recomendado">
                <DrawerField label="Cuenta" full>
                  <select
                    value={editing.provider_account_id ?? ''}
                    onChange={(e) => handleSelectProviderAccount(e.target.value)}
                  >
                    <option value="">Escribir correo manualmente…</option>
                    {providerAccountOptions.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.service_name} · {acc.credential_email}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-[#647086]">Vinculada, el correo se completa solo y no hay typos.</p>
                </DrawerField>
                <DrawerField label="Correo de la cuenta" full>
                  <input
                    type="email"
                    placeholder="cuenta@ejemplo.com"
                    readOnly={!!editing.provider_account_id}
                    value={editing.account_email ?? ''}
                    onChange={(e) => setEditing((prev) => prev && ({ ...prev, account_email: e.target.value }))}
                    className={editing.provider_account_id ? 'cursor-not-allowed' : undefined}
                  />
                </DrawerField>
              </DrawerSection>
            )}

            {!showMore ? (
              <button type="button" onClick={() => setCostMoreOpen(true)} className="self-start text-xs font-semibold text-[#5aaeff] hover:underline">
                Más opciones{' '}
                <span className="font-medium text-[#647086]">
                  ({editing.tipo === 'profile' ? 'notas, ID del servicio' : 'notas'})
                </span>
              </button>
            ) : (
              <DrawerSection icon={FileText} title="Más opciones">
                {editing.tipo === 'profile' && (
                  <DrawerField label="ID del servicio (opcional)" full>
                    <input
                      value={subscriptionCodeInput}
                      onChange={(e) => { setCostMoreOpen(true); setSubscriptionCodeInput(e.target.value); }}
                      placeholder="VORTEX-XXXXXXXX"
                    />
                    {resolvingCode && (
                      <p className="mt-1 text-xs text-[#647086]">Buscando...</p>
                    )}
                    {resolvedSubscriptionLabel && (
                      <p className="mt-1 truncate text-xs text-emerald-400">✓ {resolvedSubscriptionLabel}</p>
                    )}
                    {codeError && (
                      <p className="mt-1 text-xs text-red-400">{codeError}</p>
                    )}
                    {!resolvingCode && !resolvedSubscriptionLabel && !codeError && (
                      <p className="mt-1 text-xs text-[#647086]">Vincula este costo a una suscripción concreta.</p>
                    )}
                  </DrawerField>
                )}
                <DrawerField label="Notas" full>
                  <textarea
                    rows={3}
                    value={editing.notes ?? ''}
                    onChange={(e) => {
                      setCostMoreOpen(true);
                      setEditing((prev) => prev && ({ ...prev, notes: e.target.value }));
                    }}
                    className="resize-none"
                  />
                </DrawerField>
              </DrawerSection>
            )}
          </>
          );
        })()}
      </AdminDrawer>

      <div className="hidden sm:block overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="admin-table-card">
            <table className="w-full table-auto">
              <thead>
                <tr>
                  <th colSpan={2} style={{ fontSize: 9.5, letterSpacing: '0.16em', color: 'rgba(255,255,255,0.28)', fontWeight: 700, padding: '6px 14px 4px', textTransform: 'uppercase' }}>
                    Identidad
                  </th>
                  <th
                    colSpan={3}
                    className="hidden md:table-cell"
                    style={{ fontSize: 9.5, letterSpacing: '0.16em', color: 'rgba(255,255,255,0.28)', fontWeight: 700, padding: '6px 14px 4px', textTransform: 'uppercase', borderLeft: '1px solid rgba(255,255,255,0.12)' }}
                  >
                    Capacidad
                  </th>
                  <th
                    colSpan={4}
                    className="hidden md:table-cell"
                    style={{ fontSize: 9.5, letterSpacing: '0.16em', color: 'rgba(74,222,128,0.55)', fontWeight: 700, padding: '6px 14px 4px', textTransform: 'uppercase', borderLeft: '1px solid rgba(255,255,255,0.12)', borderBottom: '2px solid rgba(34,197,94,0.28)' }}
                  >
                    Economía
                  </th>
                  <th className="hidden md:table-cell" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }} />
                  <th />
                </tr>
                <tr>
                  <th>Servicio</th>
                  <th>Tipo</th>
                  <th className="hidden md:table-cell text-center" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }}>Perfiles</th>
                  <th className="hidden md:table-cell text-center">Activos</th>
                  <th className="hidden md:table-cell text-center">Libres</th>
                  <th className="hidden md:table-cell" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }}>Costo/Cuenta</th>
                  <th className="hidden md:table-cell">
                    <span className="inline-flex items-center gap-1">
                      Recuperación por perfil activo
                      <span title="Costo de la cuenta repartido entre sus perfiles activos">
                        <Info className="w-2.5 h-2.5 opacity-45" />
                      </span>
                    </span>
                  </th>
                  <th className="hidden md:table-cell">
                    <span className="inline-flex items-center gap-1">
                      Costo de compra por perfil
                      <span title="Costo de la compra repartido entre los perfiles comprados">
                        <Info className="w-2.5 h-2.5 opacity-45" />
                      </span>
                    </span>
                  </th>
                  <th className="hidden md:table-cell">Margen promedio estimado</th>
                  <th className="hidden md:table-cell" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }}>Notas</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-muted-foreground">
                      Cargando...
                    </td>
                  </tr>
                ) : filteredCosts.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-muted-foreground">
                      {searchQuery.trim() ? 'No se encontraron costos con esa búsqueda.' : 'No hay costos registrados.'}
                    </td>
                  </tr>
                ) : (
                  filteredCosts.map((cost) => {
                    const costServiceId = getServiceIdForCost(cost);
                    const econ = computeProfileEconomics(
                      cost,
                      activeCounts,
                      linkedActiveMap,
                      revenueByEmail,
                      buyerBreakdownByEmail,
                      costServiceId ? resellerPriceByServiceId[costServiceId] ?? 0 : 0,
                      costServiceId ? servicePricesById[costServiceId] ?? 0 : 0,
                      linkedPriceMap
                    );
                    const lowMargin = cost.is_active && econ.profit !== null && econ.profit <= 0;
                    return (
                    <Fragment key={cost.id}>
                      <tr
                        className={`${!cost.is_active ? 'opacity-45 grayscale-[0.6]' : ''} ${lowMargin ? 'border-l-2 border-red-500/60' : ''}`}
                      >
                      <td className="font-medium text-foreground" data-l="Servicio">
                        {cost.service_name}
                        {cost.tipo === 'profile' && (
                          <div className="text-[11px] text-muted-foreground mt-1">
                            {serviceOptions.find((svc) => svc.id === cost.service_id)?.name || 'Sin servicio vinculado'}
                          </div>
                        )}
                      </td>
                      <td data-l="Tipo">
                        {!cost.is_active ? (
                          <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-medium" style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#9a9a96' }}>
                            Inactivo
                          </span>
                        ) : (
                          <span
                            className="inline-flex px-2.5 py-1 rounded-full text-xs font-medium"
                            style={{
                              backgroundColor: cost.tipo === 'profile' ? 'rgba(34,197,94,0.12)' : 'rgba(26,111,255,0.12)',
                              color: cost.tipo === 'profile' ? '#4ade80' : '#60a5fa',
                            }}
                          >
                            {cost.tipo === 'profile' ? 'Perfil' : 'Cuenta'}
                          </span>
                        )}
                      </td>
                      {cost.tipo === 'profile' ? (
                        <td colSpan={3} className="hidden md:table-cell text-center italic text-[11.5px]" style={{ color: 'var(--admin-text-hint, rgba(255,255,255,0.25))', borderLeft: '1px solid rgba(255,255,255,0.12)' }} data-l="Perfiles">
                          No aplica &middot; costo fijo por perfil
                        </td>
                      ) : (
                        <>
                          <td className="hidden md:table-cell text-center tnum" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }} data-l="Perfiles">{cost.profiles_per_account}</td>
                          <td className="hidden md:table-cell text-center tnum" data-l="Perfiles activos">{econ.active}</td>
                          <td className="hidden md:table-cell text-center tnum" data-l="Perfiles libres">{econ.free}</td>
                        </>
                      )}
                      <td className="hidden md:table-cell tnum" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }} data-l="Costo/Cuenta">
                        {cost.tipo === 'profile' ? (
                          <span style={{ color: 'var(--admin-text-hint, rgba(255,255,255,0.25))' }}>&mdash;</span>
                        ) : (
                          <span className="text-emerald-400 font-semibold">{formatMoney(paidOrLegacyCost(cost))}</span>
                        )}
                      </td>
                      <td className="hidden md:table-cell tnum" data-l="Recuperación por perfil activo">
                        {econ.realCostPerProfile === null ? (
                          <span style={{ color: 'var(--admin-text-hint, rgba(255,255,255,0.25))' }}>&mdash;</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-400">
                            <BarChart2 className="w-2.5 h-2.5 opacity-80" />
                            {formatMoney(econ.realCostPerProfile)}
                          </span>
                        )}
                      </td>
                      <td className="hidden md:table-cell tnum" data-l="Costo de compra por perfil">
                        <span
                          className="inline-flex items-center gap-1 text-[rgba(255,255,255,0.55)]"
                          style={{ borderBottom: '1px dashed rgba(255,255,255,0.25)', paddingBottom: 1 }}
                        >
                          <Pencil className="w-2.5 h-2.5 opacity-55" />
                          {formatMoney(purchasedCostPerProfile(cost))}
                        </span>
                      </td>
                      <td className="hidden md:table-cell" data-l="Margen promedio estimado">
                        <span className="tnum" style={gainPillStyle(econ.profit)}>{formatGain(econ.profit)}</span>
                        {cost.tipo !== 'profile' && (
                          <div className="text-[11px] text-muted-foreground mt-1">{econ.active} activos / {econ.free} libres</div>
                        )}
                        {cost.tipo !== 'profile' && econ.pricedCount > 0 && (
                          <div className="text-[11px] text-muted-foreground">
                            {econ.pricedCount} a precio real{econ.estimatedCount > 0 ? ` · ${econ.estimatedCount} estimados` : ''}
                          </div>
                        )}
                        {cost.tipo === 'profile' && cost.linked_subscription_id && (
                          <div className="text-[11px] text-muted-foreground">
                            {econ.priceSource === 'payment'
                              ? 'Precio real (pago aprobado)'
                              : econ.priceSource === 'subscription'
                              ? 'Precio configurado en la suscripción'
                              : 'Precio manual (sin pago ni precio configurado aún)'}
                          </div>
                        )}
                      </td>
                      <td className="hidden md:table-cell text-muted-foreground" style={{ borderLeft: '1px solid rgba(255,255,255,0.12)' }} data-l="Notas">
                        {cost.notes ? (
                          <span className="inline-flex items-center gap-1.5 max-w-[220px]">
                            <span className="truncate">{cost.notes}</span>
                            {cost.notes.length > 28 && <MoreHorizontal className="w-3 h-3 opacity-50 shrink-0" />}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td data-l="">
                        <div className="acts flex items-center gap-2 justify-end">
                          {cost.purchase_amount != null && cost.provider_account_id && (
                            <Link className="admin-btn" to={'/admin-access/stock?account=' + cost.provider_account_id}>Editar en Stock</Link>
                          )}
                          <button
                            type="button"
                            onClick={() => handleEdit(cost)}
                            className="icon-btn"
                            disabled={cost.purchase_amount != null}
                            title={cost.purchase_amount != null ? 'Edita la compra en Stock' : 'Editar costo'}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleActive(cost)}
                            className="icon-btn"
                            disabled={cost.purchase_amount != null}
                            title={cost.is_active ? 'Desactivar costo' : 'Activar costo'}
                          >
                            {cost.is_active ? <ToggleLeft className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(cost.id)}
                            className="icon-btn danger"
                            disabled={cost.purchase_amount != null}
                            title="Eliminar costo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                      </tr>
                    </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="space-y-3 sm:hidden">
        {loading ? (
          <div className="admin-card p-4 text-center text-sm text-muted-foreground">Cargando...</div>
        ) : filteredCosts.length === 0 ? (
          <div className="admin-card p-4 text-center text-sm text-muted-foreground">
            {searchQuery.trim() ? 'No se encontraron costos con esa búsqueda.' : 'No hay costos registrados.'}
          </div>
        ) : (
          filteredCosts.map((cost) => {
            const costServiceId = getServiceIdForCost(cost);
            const econ = computeProfileEconomics(
              cost,
              activeCounts,
              linkedActiveMap,
              revenueByEmail,
              buyerBreakdownByEmail,
              costServiceId ? resellerPriceByServiceId[costServiceId] ?? 0 : 0,
              costServiceId ? servicePricesById[costServiceId] ?? 0 : 0,
              linkedPriceMap
            );
            const { active, free: freeProfiles, realCostPerProfile: realCost, profit, pricedCount, estimatedCount, priceSource } = econ;
            const lowMargin = cost.is_active && profit !== null && profit <= 0;

            return (
              <Fragment key={cost.id}>
                <div className={`admin-card p-4 ${!cost.is_active ? 'opacity-45 grayscale-[0.6]' : ''} ${lowMargin ? 'border-l-2 border-red-500/60' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm leading-5">{cost.service_name}</div>
                    {cost.tipo === 'profile' && (
                      <div className="text-[11px] text-muted-foreground mt-1">
                        {serviceOptions.find((svc) => svc.id === cost.service_id)?.name || 'Sin servicio vinculado'}
                      </div>
                    )}
                  </div>
                  {!cost.is_active ? (
                    <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-medium shrink-0" style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#9a9a96' }}>
                      Inactivo
                    </span>
                  ) : (
                    <span
                      className="inline-flex px-2.5 py-1 rounded-full text-xs font-medium shrink-0"
                      style={{
                        backgroundColor: cost.tipo === 'profile' ? 'rgba(34,197,94,0.12)' : 'rgba(26,111,255,0.12)',
                        color: cost.tipo === 'profile' ? '#4ade80' : '#60a5fa',
                      }}
                    >
                      {cost.tipo === 'profile' ? 'Perfil' : 'Cuenta'}
                    </span>
                  )}
                </div>

                {cost.tipo === 'profile' ? (
                  <div className="mt-3 rounded-lg bg-secondary/50 p-2 text-center italic text-[11.5px]" style={{ color: 'var(--admin-text-hint, rgba(255,255,255,0.4))' }}>
                    No aplica &middot; costo fijo por perfil
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-lg bg-secondary/50 p-2">
                      <div className="text-[11px] text-muted-foreground">Costo/Cuenta</div>
                      <div className="font-semibold text-emerald-400">{formatMoney(paidOrLegacyCost(cost))}</div>
                    </div>
                    <div className="rounded-lg bg-secondary/50 p-2">
                      <div className="text-[11px] text-muted-foreground">Perfiles</div>
                      <div className="font-semibold">{cost.profiles_per_account}</div>
                    </div>
                    <div className="rounded-lg bg-secondary/50 p-2">
                      <div className="text-[11px] text-muted-foreground">Perfiles Activos</div>
                      <div className="font-semibold">{active}</div>
                    </div>
                    <div className="rounded-lg bg-secondary/50 p-2">
                      <div className="text-[11px] text-muted-foreground">Perfiles Libres</div>
                      <div className="font-semibold">{freeProfiles}</div>
                    </div>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Recuperación por perfil activo</div>
                    <div className="font-semibold text-sky-400 inline-flex items-center gap-1">
                      {realCost === null ? '—' : (
                        <>
                          <BarChart2 className="w-2.5 h-2.5 opacity-80" />
                          {formatMoney(realCost)}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Costo de compra por perfil</div>
                    <div
                      className="font-semibold text-[rgba(255,255,255,0.55)] inline-flex items-center gap-1"
                      style={{ borderBottom: '1px dashed rgba(255,255,255,0.25)', paddingBottom: 1 }}
                    >
                      <Pencil className="w-2.5 h-2.5 opacity-55" />
                      {formatMoney(purchasedCostPerProfile(cost))}
                    </div>
                  </div>
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Margen promedio estimado</div>
                    <span style={{ ...gainPillStyle(profit), fontSize: 12, padding: '3px 8px' }}>{formatGain(profit)}</span>
                    {cost.tipo !== 'profile' && pricedCount > 0 && (
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {pricedCount} real{estimatedCount > 0 ? ` · ${estimatedCount} est.` : ''}
                      </div>
                    )}
                    {cost.tipo === 'profile' && cost.linked_subscription_id && (
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {priceSource === 'payment' ? 'Pago real' : priceSource === 'subscription' ? 'Precio config.' : 'Manual'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5">
                  <div className="text-xs text-muted-foreground line-clamp-1">{cost.notes || '—'}</div>
                  {cost.notes && cost.notes.length > 28 && <MoreHorizontal className="w-3 h-3 opacity-50 shrink-0" />}
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  {cost.purchase_amount != null && cost.provider_account_id && (
                    <Link className="admin-btn" to={'/admin-access/stock?account=' + cost.provider_account_id}>Editar en Stock</Link>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEdit(cost)}
                    className="icon-btn"
                    disabled={cost.purchase_amount != null}
                    title={cost.purchase_amount != null ? 'Edita la compra en Stock' : 'Editar costo'}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleActive(cost)}
                    className="icon-btn"
                    disabled={cost.purchase_amount != null}
                    title={cost.is_active ? 'Desactivar costo' : 'Activar costo'}
                  >
                    {cost.is_active ? <ToggleLeft className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(cost.id)}
                    className="icon-btn danger"
                    disabled={cost.purchase_amount != null}
                    title="Eliminar costo"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              </Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}

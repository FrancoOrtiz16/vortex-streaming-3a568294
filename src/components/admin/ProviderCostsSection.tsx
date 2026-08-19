import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Save,
  X,
  ToggleLeft,
  CheckCircle2,
  Search,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';
import { mergeResellerPriceRows, applyResellerPriceEntry, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';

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
  account_email?: string | null;
  service_id?: string | null;
  sale_price_per_profile?: number | null;
  linked_subscription_id?: string | null;
  provider_id?: string | null;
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
}

interface Provider {
  id: string;
  name: string;
  service_id: string | null;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string | null;
  is_active: boolean;
}

interface ProviderForm {
  id?: string;
  name: string;
  service_id: string | null;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string;
}

interface ProfileEconomics {
  active: number;
  free: number;
  realCostPerProfile: number | null;
  profit: number;
  pricedCount: number;
  estimatedCount: number;
}

interface AccountRevenue {
  pricedCount: number;
  totalRevenue: number;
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
};

const emptyProvider: ProviderForm = {
  name: '',
  service_id: null,
  cost_per_account: 0,
  profiles_per_account: 1,
  notes: '',
};

const formatMoney = (value: number) => `$${value.toFixed(2)}`;

// Costo real, perfiles activos/libres y ganancia por perfil: una sola
// definición usada por la tabla de escritorio, las tarjetas móviles y
// cualquier otro lugar que necesite estos números por fila.
function computeProfileEconomics(
  cost: ProviderCost,
  activeCounts: Record<string, number>,
  linkedActiveMap: Record<string, boolean>,
  revenueByEmail: Record<string, AccountRevenue>
): ProfileEconomics {
  const salePrice = cost.sale_price_per_profile ?? 0;

  if (cost.tipo === 'profile') {
    const isActive = cost.linked_subscription_id
      ? linkedActiveMap[cost.linked_subscription_id] || false
      : false;
    return {
      active: isActive ? 1 : 0,
      free: isActive ? 0 : 1,
      realCostPerProfile: null,
      profit: salePrice - (cost.cost_per_profile || 0),
      pricedCount: 0,
      estimatedCount: isActive ? 1 : 0,
    };
  }

  const email = cost.account_email;
  const active = email ? activeCounts[email] || 0 : 0;
  const totalProfiles = cost.profiles_per_account || 0;
  const free = Math.max(0, totalProfiles - active);
  const realCostPerProfile = active > 0 ? cost.cost_per_account / active : null;
  const perProfileCostForProfit = (cost.cost_per_account || 0) / Math.max(1, active);

  // Perfiles vendidos directo o por reseller pagan precios distintos: se usa
  // el ingreso real (payment_history) donde existe y el precio manual como
  // estimado solo para el resto (p.ej. perfiles dentro de un combo, que no
  // tienen pago propio desglosado por servicio), en vez de asumir que todos
  // los perfiles activos se vendieron al mismo precio de "Precio de venta".
  const revenue = email ? revenueByEmail[email] : undefined;
  const pricedCount = Math.min(revenue?.pricedCount ?? 0, active);
  const estimatedCount = Math.max(0, active - pricedCount);
  const blendedRevenuePerProfile = active > 0
    ? ((revenue?.totalRevenue ?? 0) + estimatedCount * salePrice) / active
    : salePrice;

  return {
    active,
    free,
    realCostPerProfile,
    profit: blendedRevenuePerProfile - perProfileCostForProfit,
    pricedCount,
    estimatedCount,
  };
}

export function ProviderCostsSection() {
  const [costs, setCosts] = useState<ProviderCost[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderForm | null>(null);
  const [savingProvider, setSavingProvider] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'all' | 'profile' | 'account'>('all');
  const [serviceOptions, setServiceOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [servicePricesById, setServicePricesById] = useState<Record<string, number>>({});
  const [servicePricesByName, setServicePricesByName] = useState<Record<string, number>>({});
  const [resellerPriceDefaults, setResellerPriceDefaults] = useState<ResellerPriceOverrideRow[]>([]);
  const [salePriceTouched, setSalePriceTouched] = useState(false);
  const [accountsByService, setAccountsByService] = useState<Record<string, string>>({});
  const [activeCounts, setActiveCounts] = useState<Record<string, number>>({});
  const [revenueByEmail, setRevenueByEmail] = useState<Record<string, AccountRevenue>>({});
  const [linkedActiveMap, setLinkedActiveMap] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<ProviderCostForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [subscriptionCodeInput, setSubscriptionCodeInput] = useState('');
  const [resolvedSubscriptionLabel, setResolvedSubscriptionLabel] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [resolvingCode, setResolvingCode] = useState(false);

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
        setResolvedSubscriptionLabel(`${match.service_name} — ${match.credential_email || match.profile_name || 'sin datos'}`);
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
      .select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, notes, is_active, created_at, tipo, account_email, service_id, sale_price_per_profile, linked_subscription_id, provider_id')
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
      .select('id, name, price')
      .order('name', { ascending: true });

    if (!error && data) {
      const services = (data as Array<{ id: string; name: string; price?: number }> ) || [];
      setServiceOptions(services.map((s) => ({ id: s.id, name: s.name })));
      const byId: Record<string, number> = {};
      const byName: Record<string, number> = {};
      services.forEach((s) => {
        const price = typeof s.price === 'number' ? s.price : 0;
        byId[s.id] = price;
        byName[s.name.toLowerCase()] = price;
      });
      setServicePricesById(byId);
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
      .select('id, name, service_id, cost_per_account, profiles_per_account, notes, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (!error && data) {
      setProviders(data as Provider[]);
    }
  };

  const openNewProviderForm = () => {
    setEditingProvider({ ...emptyProvider });
  };

  const closeProviderForm = () => setEditingProvider(null);

  const handleEditProvider = (provider: Provider) => {
    setEditingProvider({
      id: provider.id,
      name: provider.name,
      service_id: provider.service_id,
      cost_per_account: provider.cost_per_account,
      profiles_per_account: provider.profiles_per_account,
      notes: provider.notes || '',
    });
  };

  const handleSaveProvider = async () => {
    if (!editingProvider) return;
    if (!editingProvider.name.trim()) {
      toast.error('El nombre del proveedor es obligatorio');
      return;
    }
    if (!editingProvider.service_id) {
      toast.error('Selecciona a qué servicio corresponde este proveedor');
      return;
    }

    setSavingProvider(true);
    try {
      const payload = {
        name: editingProvider.name.trim(),
        service_id: editingProvider.service_id,
        cost_per_account: editingProvider.cost_per_account,
        profiles_per_account: Math.max(1, editingProvider.profiles_per_account),
        notes: editingProvider.notes || null,
      };

      if (editingProvider.id) {
        const { error } = await supabase.from('providers').update(payload).eq('id', editingProvider.id);
        if (error) throw error;
        toast.success('Proveedor actualizado. Los costos vinculados se actualizan solos.');
      } else {
        const { error } = await supabase.from('providers').insert(payload);
        if (error) throw error;
        toast.success('Proveedor creado');
      }

      await Promise.all([fetchProviders(), fetchCosts()]);
      closeProviderForm();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al guardar el proveedor';
      toast.error(message);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleDeleteProvider = async (provider: Provider) => {
    const { error } = await supabase.from('providers').update({ is_active: false }).eq('id', provider.id);
    if (error) {
      toast.error('Error al eliminar el proveedor');
      return;
    }
    toast.success('Proveedor eliminado');
    fetchProviders();
  };

  const fetchProviderAccountsAndActiveCounts = async () => {
    const { data: costsData, error: costsErr } = await supabase
      .from('provider_costs')
      .select('account_email')
      .eq('tipo', 'account');

    if (costsErr || !costsData) {
      setAccountsByService({});
      setActiveCounts({});
      setRevenueByEmail({});
      return;
    }

    const emails = new Set<string>();
    (costsData as { account_email: string | null }[]).forEach((row) => {
      const email = row.account_email || '';
      if (email) emails.add(email);
    });

    setAccountsByService({});

    if (emails.size === 0) {
      setActiveCounts({});
      setRevenueByEmail({});
      return;
    }

    const emailList = Array.from(emails);

    const [countsRes, revenueRes] = await Promise.all([
      supabase.rpc('get_active_profile_counts_by_email', { p_emails: emailList }),
      supabase.rpc('get_active_profile_revenue_by_email', { p_emails: emailList }),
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
  };

  const fetchLinkedProfileStatus = async (currentCosts: ProviderCost[]) => {
    const linkedIds = Array.from(new Set(
      currentCosts
        .filter((c) => c.tipo === 'profile' && c.linked_subscription_id)
        .map((c) => c.linked_subscription_id as string)
    ));
    if (linkedIds.length === 0) {
      setLinkedActiveMap({});
      return;
    }
    const { data, error } = await supabase
      .from('subscriptions')
      .select('id, status')
      .in('id', linkedIds);
    if (error || !data) {
      setLinkedActiveMap({});
      return;
    }
    const map: Record<string, boolean> = {};
    (data as { id: string; status: string }[]).forEach((s) => {
      map[s.id] = s.status === 'active';
    });
    setLinkedActiveMap(map);
  };

  useEffect(() => {
    fetchCosts();
    fetchServiceNames();
    fetchResellerPriceDefaults();
    fetchProviders();
    fetchProviderAccountsAndActiveCounts();
  }, []);

  // Precio reseller efectivo por servicio: precio base del catálogo con el
  // default global de reseller_price_defaults aplicado encima (misma regla
  // que usa el catálogo público vía useResellerPrice). Sirve para autocompletar
  // "Precio de venta por perfil" sin que el admin tenga que escribirlo a mano.
  const resellerPriceByServiceId = useMemo(() => {
    const merged = mergeResellerPriceRows(resellerPriceDefaults, []);
    const result: Record<string, number> = {};
    Object.keys(servicePricesById).forEach((serviceId) => {
      result[serviceId] = applyResellerPriceEntry(merged[serviceId], servicePricesById[serviceId]);
    });
    return result;
  }, [resellerPriceDefaults, servicePricesById]);

  // Autocompleta el precio de venta por perfil en cuanto se resuelve el
  // servicio (por selección directa en tipo "profile" o por coincidencia de
  // nombre en tipo "account"), salvo que el usuario ya lo haya tocado a mano.
  useEffect(() => {
    if (!editing || salePriceTouched) return;
    const resolvedServiceId = editing.tipo === 'profile'
      ? editing.service_id
      : serviceOptions.find(
          (svc) => svc.name.toLowerCase() === editing.service_name.trim().toLowerCase()
        )?.id;
    if (!resolvedServiceId) return;
    const autoPrice = resellerPriceByServiceId[resolvedServiceId];
    if (autoPrice === undefined) return;
    const rounded = Math.round(autoPrice * 100) / 100;
    setEditing((prev) => (prev && prev.sale_price_per_profile !== rounded ? { ...prev, sale_price_per_profile: rounded } : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.tipo, editing?.service_id, editing?.service_name, salePriceTouched, resellerPriceByServiceId, serviceOptions]);

  useEffect(() => {
    fetchLinkedProfileStatus(costs);
  }, [costs]);

  const activeCosts = useMemo(() => costs.filter((cost) => cost.is_active), [costs]);

  const providerNameById = useMemo(() => {
    const map: Record<string, string> = {};
    providers.forEach((provider) => {
      const serviceName = serviceOptions.find((svc) => svc.id === provider.service_id)?.name;
      map[provider.id] = serviceName || provider.name;
    });
    return map;
  }, [providers, serviceOptions]);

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
    const total = activeCosts.reduce((sum, cost) => sum + cost.cost_per_account, 0);

    // Promedio ponderado por perfiles activos: refleja el costo real del mes
    // en vez de promediar filas planas sin importar cuántos perfiles venden.
    let weightedSum = 0;
    let weightTotal = 0;
    activeCosts.forEach((cost) => {
      const econ = computeProfileEconomics(cost, activeCounts, linkedActiveMap, revenueByEmail);
      const perProfileCost = econ.realCostPerProfile ?? cost.cost_per_profile;
      if (econ.active > 0) {
        weightedSum += perProfileCost * econ.active;
        weightTotal += econ.active;
      }
    });
    const avg = weightTotal > 0
      ? weightedSum / weightTotal
      : activeCosts.length
        ? activeCosts.reduce((sum, cost) => sum + cost.cost_per_profile, 0) / activeCosts.length
        : 0;

    return { count, total, avg };
  }, [activeCosts, activeCounts, linkedActiveMap, revenueByEmail]);

  const previewCostPerProfile = useMemo(() => {
    if (!editing) return 0;
    const profiles = editing.profiles_per_account || 1;
    const accountCost = editing.cost_per_account || 0;
    return profiles > 0 ? accountCost / profiles : 0;
  }, [editing]);

  const openNewForm = () => {
    setEditing({ ...emptyCost });
    setSalePriceTouched(false);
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
    setEditing((prev) => prev && ({
      ...prev,
      provider_id: provider.id,
      cost_per_account: provider.cost_per_account,
      profiles_per_account: provider.profiles_per_account,
    }));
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
      const payload = {
        service_name: editing.service_name.trim(),
        cost_per_account: editing.cost_per_account,
        profiles_per_account: editing.tipo === 'profile' ? 1 : editing.profiles_per_account,
        notes: editing.notes || null,
        is_active: editing.is_active,
        tipo: editing.tipo,
        account_email: editing.tipo === 'profile' ? null : (editing.account_email || null),
        service_id: editing.tipo === 'profile' ? editing.service_id || null : null,
        sale_price_per_profile: editing.sale_price_per_profile || 0,
        linked_subscription_id: editing.tipo === 'profile' ? (editing.linked_subscription_id || null) : null,
        provider_id: editing.tipo === 'account' ? (editing.provider_id || null) : null,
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
    });
    setSalePriceTouched((cost.sale_price_per_profile ?? 0) > 0);
    if (cost.linked_subscription_id) {
      const code = `VORTEX-${cost.linked_subscription_id.slice(0, 8).toUpperCase()}`;
      setSubscriptionCodeInput(code);
      supabase
        .from('subscriptions')
        .select('service_name, profile_name')
        .eq('id', cost.linked_subscription_id)
        .single()
        .then(async ({ data }) => {
          if (data) {
            const { data: credData } = await supabase.rpc('get_subscription_credentials', {
              _subscription_id: cost.linked_subscription_id,
            });
            const credRow = Array.isArray(credData) ? credData[0] : credData;
            setResolvedSubscriptionLabel(`${data.service_name} — ${credRow?.credential_email || data.profile_name || 'sin datos'}`);
          }
        });
    } else {
      setSubscriptionCodeInput('');
      setResolvedSubscriptionLabel(null);
    }
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('provider_costs').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar el costo');
      return;
    }
    toast.success('Costo eliminado');
    fetchCosts();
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
          <p className="text-sm text-muted-foreground mt-1">Registra lo que pagas al proveedor por cada servicio</p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex w-full items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors sm:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nuevo costo</span>
        </button>
      </div>

      <div className="mb-6 glass rounded-xl p-4">
        <button
          type="button"
          onClick={() => setProvidersOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-3"
        >
          <div className="text-left">
            <h3 className="font-display font-semibold text-sm">Proveedores</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Precio real que cobra cada proveedor. Cámbialo aquí una sola vez y se actualiza solo en todos los costos vinculados.
            </p>
          </div>
          <span className="text-xs text-muted-foreground shrink-0">{providersOpen ? 'Ocultar' : 'Mostrar'}</span>
        </button>

        {providersOpen && (
          <div className="mt-4 space-y-3">
            {providers.length === 0 && !editingProvider && (
              <p className="text-xs text-muted-foreground">Aún no hay proveedores registrados.</p>
            )}
            {providers.map((provider) => (
              <div key={provider.id} className="flex items-center justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2">
                <div>
                  <div className="text-sm font-medium">
                    {serviceOptions.find((svc) => svc.id === provider.service_id)?.name || 'Sin servicio vinculado'}
                    <span className="text-muted-foreground font-normal"> · {provider.name}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatMoney(provider.cost_per_account)} / cuenta · {provider.profiles_per_account} perfiles
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={() => handleEditProvider(provider)} className="icon-btn" title="Editar proveedor">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => handleDeleteProvider(provider)} className="icon-btn danger" title="Eliminar proveedor">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}

            {editingProvider ? (
              <div className="rounded-lg border border-border p-3 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Servicio</label>
                  <select
                    value={editingProvider.service_id ?? ''}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, service_id: e.target.value || null }))}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  >
                    <option value="">Selecciona el servicio (Netflix, Disney+...)</option>
                    {serviceOptions.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">A quién le pagas (proveedor)</label>
                  <input
                    value={editingProvider.name}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, name: e.target.value }))}
                    placeholder="Mikrostore, cuenta directa, Adrianny..."
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Costo/cuenta ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingProvider.cost_per_account}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Perfiles/cuenta</label>
                  <input
                    type="number"
                    min="1"
                    value={editingProvider.profiles_per_account}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  />
                </div>
                <div className="sm:col-span-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveProvider}
                    disabled={savingProvider}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Guardar proveedor
                  </button>
                  <button
                    type="button"
                    onClick={closeProviderForm}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={openNewProviderForm}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dashed border-border text-xs text-muted-foreground hover:bg-secondary transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Nuevo proveedor
              </button>
            )}
          </div>
        )}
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

      <div className="flex gap-2 mb-6">
        <FilterChip active={tipoFilter === 'all'} onClick={() => setTipoFilter('all')}>
          Todos
        </FilterChip>
        <FilterChip active={tipoFilter === 'account'} onClick={() => setTipoFilter('account')}>
          Cuenta completa
        </FilterChip>
        <FilterChip active={tipoFilter === 'profile'} onClick={() => setTipoFilter('profile')}>
          Perfil
        </FilterChip>
      </div>

      <div className="kpis">
        <MetricTile label="Servicios registrados" value={kpiStats.count} />
        <MetricTile label="Costo total mensual" value={formatMoney(kpiStats.total)} color="var(--admin-red)" />
        <MetricTile label="Costo promedio por perfil" value={formatMoney(kpiStats.avg)} color="var(--admin-red)" />
      </div>

      {formOpen && (
        <div className="mb-6 glass rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-semibold text-sm">
                {editing?.id ? 'Editar costo' : 'Nuevo costo de proveedor'}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Completa los datos para registrar el costo del proveedor.
              </p>
            </div>
            <button type="button" onClick={closeForm} className="p-2 rounded-lg hover:bg-secondary transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Servicio</label>
              <input
                value={editing?.service_name ?? ''}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, service_name: e.target.value }))
                }
                placeholder="Nombre del servicio"
                list="provider-cost-service-options"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
              <datalist id="provider-cost-service-options">
                {serviceOptions.map((service) => (
                  <option key={service.id} value={service.name} />
                ))}
              </datalist>
            </div>
            {editing?.tipo === 'profile' && (
              <>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Servicio vinculado</label>
                  <select
                    value={editing.service_id ?? ''}
                    onChange={(e) =>
                      setEditing((prev) => prev && ({ ...prev, service_id: e.target.value || null }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  >
                    <option value="">Selecciona un servicio</option>
                    {serviceOptions.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                    ID del servicio (opcional — vincula a una suscripción específica)
                  </label>
                  <input
                    value={subscriptionCodeInput}
                    onChange={(e) => setSubscriptionCodeInput(e.target.value)}
                    placeholder="VORTEX-XXXXXXXX"
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  />
                  {resolvingCode && (
                    <p className="text-xs text-muted-foreground mt-1">Buscando...</p>
                  )}
                  {resolvedSubscriptionLabel && (
                    <p className="text-xs text-emerald-400 mt-1">✓ {resolvedSubscriptionLabel}</p>
                  )}
                  {codeError && (
                    <p className="text-xs text-red-400 mt-1">{codeError}</p>
                  )}
                </div>
              </>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Tipo de costo</label>
              <select
                value={editing?.tipo ?? 'account'}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, tipo: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                <option value="account">Cuenta completa (divido en perfiles)</option>
                <option value="profile">Perfil directo (pago por perfil)</option>
              </select>
            </div>
            {editing?.tipo === 'account' && (
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Vincular a proveedor (opcional)
                </label>
                <select
                  value={editing.provider_id ?? ''}
                  onChange={(e) => handleSelectProvider(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                >
                  <option value="">Sin proveedor (costo manual)</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {serviceOptions.find((svc) => svc.id === provider.service_id)?.name || 'Sin servicio'} · {provider.name}
                    </option>
                  ))}
                </select>
                {editing.provider_id && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Se actualiza automáticamente si cambia el precio del proveedor.
                  </p>
                )}
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Costo por cuenta al proveedor ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                readOnly={!!editing?.provider_id}
                value={editing?.cost_per_account ?? 0}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))
                }
                className={`w-full px-3 py-2 rounded-xl text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors ${editing?.provider_id ? 'bg-background/70 cursor-not-allowed' : 'bg-secondary'}`}
              />
            </div>
            {editing?.tipo !== 'profile' && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Perfiles por cuenta</label>
              <input
                type="number"
                min="1"
                readOnly={!!editing?.provider_id}
                value={editing?.profiles_per_account ?? 1}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))
                }
                className={`w-full px-3 py-2 rounded-xl text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors ${editing?.provider_id ? 'bg-background/70 cursor-not-allowed' : 'bg-secondary'}`}
              />
            </div>
            )}
            {editing?.tipo === 'account' && (
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Correo de la cuenta</label>
                <input
                  type="email"
                  placeholder="cuenta@ejemplo.com"
                  value={editing?.account_email ?? ''}
                  onChange={(e) => setEditing((prev) => prev && ({ ...prev, account_email: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                />
              </div>
            )}
            {editing?.tipo === 'account' && (
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Precio de venta por perfil ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={editing?.sale_price_per_profile ?? 0}
                  onChange={(e) => {
                    setSalePriceTouched(true);
                    setEditing((prev) => prev && ({ ...prev, sale_price_per_profile: parseFloat(e.target.value) || 0 }));
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Autocompletado con el precio reseller del servicio. Puedes ajustarlo si hace falta.
                </p>
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Costo real por perfil ($)</label>
              <input
                type="text"
                readOnly
                value={formatMoney(previewCostPerProfile)}
                className="w-full px-3 py-2 rounded-xl bg-background/70 text-sm border border-border text-foreground cursor-not-allowed"
              />
            </div>
            {editing?.tipo === 'profile' && (
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Precio de venta por perfil ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={editing?.sale_price_per_profile ?? 0}
                  onChange={(e) => {
                    setSalePriceTouched(true);
                    setEditing((prev) => prev && ({ ...prev, sale_price_per_profile: parseFloat(e.target.value) || 0 }));
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Autocompletado con el precio reseller del servicio. Puedes ajustarlo si hace falta.
                </p>
              </div>
            )}
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notas</label>
              <textarea
                rows={3}
                value={editing?.notes ?? ''}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, notes: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="hidden sm:block overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="admin-table-card">
            <table className="w-full table-auto">
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th>Tipo</th>
                  <th>Costo/Cuenta</th>
                  <th className="hidden md:table-cell">Perfiles</th>
                  <th className="hidden md:table-cell">Perfiles activos</th>
                  <th className="hidden md:table-cell">Perfiles libres</th>
                  <th className="hidden md:table-cell">Costo real/perfil</th>
                  <th className="hidden md:table-cell">Costo/Perfil</th>
                  <th className="hidden md:table-cell">Ganancia/perfil</th>
                  <th className="hidden md:table-cell">Notas</th>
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
                    const econ = computeProfileEconomics(cost, activeCounts, linkedActiveMap, revenueByEmail);
                    const lowMargin = cost.is_active && econ.profit <= 0;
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
                      <td className="text-emerald-400 font-semibold tnum" data-l="Costo/Cuenta">{formatMoney(cost.cost_per_account)}</td>
                      <td className="hidden md:table-cell text-center" data-l="Perfiles">{cost.tipo === 'profile' ? '—' : cost.profiles_per_account}</td>
                      <td className="hidden md:table-cell text-center" data-l="Perfiles activos">{econ.active}</td>
                      <td className="hidden md:table-cell text-center" data-l="Perfiles libres">{econ.free}</td>
                      <td className="hidden md:table-cell text-sky-400 font-semibold tnum" data-l="Costo real/perfil">{econ.realCostPerProfile === null ? '—' : formatMoney(econ.realCostPerProfile)}</td>
                      <td className="hidden md:table-cell text-sky-400 font-semibold tnum" data-l="Costo/Perfil">{formatMoney(cost.cost_per_profile)}</td>
                      <td className="hidden md:table-cell" data-l="Ganancia/perfil">
                        <div className={`font-semibold tnum ${econ.profit > 0 ? 'text-green-400' : econ.profit < 0 ? 'text-red-400' : 'text-sky-400'}`}>{formatMoney(econ.profit)}</div>
                        {cost.tipo !== 'profile' && (
                          <div className="text-[11px] text-muted-foreground mt-1">{econ.active} activos / {econ.free} libres</div>
                        )}
                        {cost.tipo !== 'profile' && econ.pricedCount > 0 && (
                          <div className="text-[11px] text-muted-foreground">
                            {econ.pricedCount} a precio real{econ.estimatedCount > 0 ? ` · ${econ.estimatedCount} estimados` : ''}
                          </div>
                        )}
                      </td>
                      <td className="hidden md:table-cell max-w-[220px] truncate text-muted-foreground" data-l="Notas">{cost.notes || '—'}</td>
                      <td data-l="">
                        <div className="acts flex items-center gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => handleEdit(cost)}
                            className="icon-btn"
                            title="Editar costo"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleActive(cost)}
                            className="icon-btn"
                            title={cost.is_active ? 'Desactivar costo' : 'Activar costo'}
                          >
                            {cost.is_active ? <ToggleLeft className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(cost.id)}
                            className="icon-btn danger"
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
            const econ = computeProfileEconomics(cost, activeCounts, linkedActiveMap, revenueByEmail);
            const { active, free: freeProfiles, realCostPerProfile: realCost, profit, pricedCount, estimatedCount } = econ;
            const lowMargin = cost.is_active && profit <= 0;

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

                <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-secondary/50 p-2">
                    <div className="text-[11px] text-muted-foreground">Costo/Cuenta</div>
                    <div className="font-semibold text-emerald-400">{formatMoney(cost.cost_per_account)}</div>
                  </div>
                  <div className="rounded-lg bg-secondary/50 p-2">
                    <div className="text-[11px] text-muted-foreground">Perfiles</div>
                    <div className="font-semibold">{cost.tipo === 'profile' ? '—' : cost.profiles_per_account}</div>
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

                <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Costo real/perfil</div>
                    <div className="font-semibold text-sky-400">{realCost === null ? '—' : formatMoney(realCost)}</div>
                  </div>
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Costo/perfil</div>
                    <div className="font-semibold text-sky-400">{formatMoney(cost.cost_per_profile)}</div>
                  </div>
                  <div className="rounded-lg bg-secondary/40 p-2">
                    <div className="text-[11px] text-muted-foreground">Ganancia/perfil</div>
                    <div className={`font-semibold ${profit > 0 ? 'text-green-400' : profit < 0 ? 'text-red-400' : 'text-sky-400'}`}>{formatMoney(profit)}</div>
                    {cost.tipo !== 'profile' && pricedCount > 0 && (
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {pricedCount} real{estimatedCount > 0 ? ` · ${estimatedCount} est.` : ''}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <div className="text-xs text-muted-foreground line-clamp-1">{cost.notes || '—'}</div>
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleEdit(cost)}
                    className="icon-btn"
                    title="Editar costo"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleActive(cost)}
                    className="icon-btn"
                    title={cost.is_active ? 'Desactivar costo' : 'Activar costo'}
                  >
                    {cost.is_active ? <ToggleLeft className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(cost.id)}
                    className="icon-btn danger"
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

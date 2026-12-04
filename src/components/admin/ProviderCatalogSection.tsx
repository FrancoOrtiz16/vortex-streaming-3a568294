import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Package, ChevronDown, Phone, Link2, Copy, ExternalLink, RefreshCw, MessageCircle, DollarSign } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { ProviderSubmissionsPanel } from './ProviderSubmissionsPanel';
import { ProviderApiConnection } from './ProviderApiConnection';
import { formatShortDate, formatUsd, isPromoActive, providerPortalUrl, stockLabel } from '@/lib/providerPortal';
import { openWhatsApp } from '@/lib/whatsappChooser';

interface ProviderPortalRow {
  id: string;
  provider_name: string;
  token: string;
  is_active: boolean;
  last_used_at: string | null;
}

interface ProviderPromo {
  promo_cost: number | null;
  promo_starts_at: string | null;
  promo_ends_at: string | null;
}

/** Token nuevo de 64 caracteres hex (mismo largo que el que crea la base). */
function newPortalToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface ServiceInfo {
  id: string;
  name: string;
  account_type: string | null;
  duration_days: number | null;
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
  /** Solo para uso interno del admin — nunca se muestra fuera de esta sección. */
  contact_phone: string | null;
}

interface ProviderForm {
  id?: string;
  name: string;
  product_name: string;
  service_id: string | null;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string;
  contact_phone: string;
  external_sku?: string;
  initial_cost_per_account?: number;
}

const emptyProvider: ProviderForm = {
  name: '',
  product_name: '',
  service_id: null,
  cost_per_account: 0,
  profiles_per_account: 1,
  notes: '',
  contact_phone: '',
};

const formatMoney = (value: number) => `$${value.toFixed(2)}`;

const getDurationLabel = (days?: number | null): string => {
  if (!days) return 'Sin duración definida';
  switch (days) {
    case 15:
      return '15 Días';
    case 30:
      return '1 Mes';
    case 90:
      return '3 Meses';
    case 180:
      return '6 Meses';
    case 365:
      return '1 Año';
    default:
      return `${days} Días`;
  }
};

// El tipo de cuenta vive como texto libre en services.account_type ("Cuenta
// completa", "1 pantalla", "Perfil extra"...); si falta, se infiere del
// nombre del servicio, igual que en el resto del panel admin.
const isProfileAccountType = (service: ServiceInfo | undefined) => {
  const key = `${service?.account_type || ''} ${service?.name || ''}`.toLowerCase();
  return key.includes('perfil') || key.includes('pantalla');
};

// Canva (y productos similares) se venden como cuenta completa pero no
// tienen perfil ni PIN: el acceso es solo por correo.
const getAccountTypeLabel = (service: ServiceInfo | undefined) => {
  if (!service) return 'Sin servicio vinculado';
  if (isProfileAccountType(service)) return 'Perfil individual';
  if (service.name.toLowerCase().includes('canva')) {
    return 'Cuenta completa (por correo, sin perfil ni PIN)';
  }
  return 'Cuenta completa';
};

export function ProviderCatalogSection() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [serviceOptions, setServiceOptions] = useState<ServiceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingProvider, setEditingProvider] = useState<ProviderForm | null>(null);
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());
  const [savingProvider, setSavingProvider] = useState(false);
  // Enlaces del portal de proveedores (uno por proveedor) y promociones
  // aprobadas. Ambas cosas existen solo después de correr el SQL
  // 20261114000000_provider_portal.sql: si no, se ignoran sin romper la vista.
  const [portals, setPortals] = useState<ProviderPortalRow[]>([]);
  const [promos, setPromos] = useState<Record<string, ProviderPromo>>({});
  const [stock, setStock] = useState<Record<string, { qty: number | null; at: string | null }>>({});
  const [apiSkus, setApiSkus] = useState<Record<string, string> | null>(null);
  const [portalFor, setPortalFor] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);

  const fetchPortals = async () => {
    const [portalRes, promoRes, stockRes, skuRes] = await Promise.all([
      supabase.from('provider_portals' as never).select('id, provider_name, token, is_active, last_used_at'),
      supabase.from('providers').select('id, promo_cost, promo_starts_at, promo_ends_at' as never).not('promo_ends_at' as never, 'is', null),
      supabase.from('providers').select('id, available_qty, stock_updated_at').not('available_qty', 'is', null),
      supabase.from('providers').select('id, external_sku').not('external_sku', 'is', null).eq('is_active', true),
    ]);
    if (!portalRes.error) setPortals((portalRes.data as unknown as ProviderPortalRow[]) ?? []);
    if (!stockRes.error) {
      const map: Record<string, { qty: number | null; at: string | null }> = {};
      (stockRes.data ?? []).forEach((row) => {
        map[row.id] = { qty: row.available_qty, at: row.stock_updated_at };
      });
      setStock(map);
    }
    if (!skuRes.error) {
      const skus: Record<string, string> = {};
      for (const { id, external_sku } of skuRes.data ?? []) {
        if (external_sku) skus[id] = external_sku;
      }
      setApiSkus(skus);
    }
    if (!promoRes.error) {
      const map: Record<string, ProviderPromo> = {};
      ((promoRes.data as unknown as Array<ProviderPromo & { id: string }>) ?? []).forEach((row) => {
        map[row.id] = row;
      });
      setPromos(map);
    }
  };

  const portalOf = (name: string) =>
    portals.find((portal) => portal.provider_name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;

  const runPortalAction = async (action: () => PromiseLike<{ error: unknown }>, success: string) => {
    setPortalBusy(true);
    const { error } = await action();
    setPortalBusy(false);
    if (error) {
      toast.error('No se pudo guardar el enlace. ¿Ya corriste el SQL del portal de proveedores?');
      return;
    }
    toast.success(success);
    await fetchPortals();
  };

  const copyPortalLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(providerPortalUrl(token));
      toast.success('Enlace copiado');
    } catch {
      toast.error('No se pudo copiar. Selecciónalo y cópialo a mano.');
    }
  };

  const fetchServiceNames = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('id, name, account_type, duration_days')
      .order('name', { ascending: true });

    if (!error && data) {
      setServiceOptions(data as ServiceInfo[]);
    }
  };

  const fetchProviders = async () => {
    setLoading(true);
    const withPhone = await supabase
      .from('providers')
      .select('id, name, product_name, service_id, cost_per_account, profiles_per_account, notes, is_active, contact_phone')
      .eq('is_active', true)
      .order('name', { ascending: true });

    let data: any[] | null = withPhone.data;
    let error: any = withPhone.error;

    // `contact_phone` puede no existir todavía si la migración no se corrió
    // a mano en el editor SQL — se reintenta sin ella para no romper la vista.
    if (error && isSchemaCacheMissingColumnError(error)) {
      const fallback = await supabase
        .from('providers')
        .select('id, name, product_name, service_id, cost_per_account, profiles_per_account, notes, is_active')
        .eq('is_active', true)
        .order('name', { ascending: true });
      data = (fallback.data ?? []).map((row) => ({ ...row, contact_phone: null }));
      error = fallback.error;
    }

    if (!error && data) {
      setProviders(data as Provider[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchServiceNames();
    fetchProviders();
    void fetchPortals();
  }, []);

  useRealtimeRefresh('admin-provider-catalog', ['providers', 'services'], () => {
    void fetchServiceNames();
    void fetchProviders();
    void fetchPortals();
  });

  const openNewProviderForm = (prefillName?: string) =>
    setEditingProvider({ ...emptyProvider, name: prefillName ?? '' });
  const closeProviderForm = () => setEditingProvider(null);

  const toggleExpanded = (name: string) => {
    setExpandedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  // Agrupa por proveedor (mismo `name`) para que la UI muestre "un proveedor
  // con varios productos" en vez de tarjetas sueltas sin relación visual.
  const providerGroups = useMemo(() => {
    const groups = new Map<string, Provider[]>();
    providers.forEach((provider) => {
      const key = provider.name.trim();
      const list = groups.get(key) ?? [];
      list.push(provider);
      groups.set(key, list);
    });
    return Array.from(groups.entries()).map(([name, items]) => ({
      name,
      items,
      contactPhone: items.find((i) => i.contact_phone)?.contact_phone ?? null,
    }));
  }, [providers]);

  const providerNames = useMemo(
    () => Array.from(new Set(providers.map((p) => p.name.trim()).filter(Boolean))),
    [providers]
  );

  const handleEditProvider = (provider: Provider) => {
    setEditingProvider({
      id: provider.id,
      name: provider.name,
      product_name: provider.product_name,
      service_id: provider.service_id,
      cost_per_account: provider.cost_per_account,
      initial_cost_per_account: provider.cost_per_account,
      profiles_per_account: provider.profiles_per_account,
      notes: provider.notes || '',
      contact_phone: provider.contact_phone || '',
    });
  };

  const handleSaveProvider = async () => {
    if (!editingProvider) return;
    if (!editingProvider.name.trim()) {
      toast.error('El nombre del proveedor es obligatorio');
      return;
    }
    if (!editingProvider.product_name.trim()) {
      toast.error('Escribe el nombre del producto tal como lo vende el proveedor');
      return;
    }

    setSavingProvider(true);
    try {
      const name = editingProvider.name.trim();
      const payload = {
        name,
        product_name: editingProvider.product_name.trim(),
        service_id: editingProvider.service_id,
        // Guardar otro campo no debe pisar un costo recibido por la API mientras el formulario estaba abierto.
        ...(editingProvider.cost_per_account !== editingProvider.initial_cost_per_account
          && { cost_per_account: editingProvider.cost_per_account }),
        profiles_per_account: Math.max(1, editingProvider.profiles_per_account),
        notes: editingProvider.notes || null,
        ...(editingProvider.external_sku !== undefined && { external_sku: editingProvider.external_sku.trim() || null }),
      };
      const contactPhone = editingProvider.contact_phone.trim() || null;
      const payloadWithPhone = { ...payload, contact_phone: contactPhone };

      if (editingProvider.id) {
        let { error } = await supabase.from('providers').update(payloadWithPhone).eq('id', editingProvider.id);
        // `contact_phone` puede no existir todavía si la migración no se corrió a mano.
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('providers').update(payload).eq('id', editingProvider.id));
        }
        if (error) throw error;
        toast.success('Proveedor actualizado. Los costos vinculados se actualizan solos.');
      } else {
        let { error } = await supabase.from('providers').insert(payloadWithPhone);
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('providers').insert(payload));
        }
        if (error) throw error;
        toast.success('Proveedor creado');
      }

      // El teléfono de contacto es del proveedor, no del producto: se
      // replica en el resto de productos que ya tenga cargados ese mismo
      // proveedor para no tener que repetirlo en cada uno.
      if (contactPhone) {
        const { error: syncError } = await supabase
          .from('providers')
          .update({ contact_phone: contactPhone })
          .eq('name', name);
        if (syncError && !isSchemaCacheMissingColumnError(syncError)) {
          console.warn('[ProviderCatalogSection] No se pudo sincronizar el teléfono con los demás productos:', syncError);
        }
      }

      await fetchProviders();
      void fetchPortals();
      closeProviderForm();
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === '23505'
        && 'message' in err && String(err.message).includes('providers_active_external_sku_idx')) {
        toast.error('Ya hay un producto activo con ese SKU para este proveedor');
      } else {
        toast.error(err instanceof Error ? err.message : 'Error al guardar el proveedor');
      }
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

  const allExpanded = providerGroups.length > 0 && providerGroups.every((g) => expandedProviders.has(g.name));
  const toggleAll = () =>
    setExpandedProviders(allExpanded ? new Set() : new Set(providerGroups.map((g) => g.name)));

  return (
    <div className="px-3 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl">Proveedores</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Gestiona proveedores, sus costos y su stock. En «Enlace» puedes recibir propuestas para aprobar o conectar su API.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {providerGroups.length > 0 && (
            <button type="button" onClick={toggleAll} className="admin-btn">
              {allExpanded ? 'Contraer todos' : 'Ver todos los productos'}
            </button>
          )}
          <button type="button" onClick={() => openNewProviderForm()} className="admin-btn primary inline-flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Nuevo proveedor
          </button>
        </div>
      </div>

      <ProviderSubmissionsPanel />

      <div className="space-y-3">
        {loading && <p className="text-xs text-muted-foreground">Cargando...</p>}
        {!loading && providers.length === 0 && !editingProvider && (
          <p className="text-xs text-muted-foreground">Aún no hay proveedores registrados.</p>
        )}

        {!loading && providerGroups.map((group) => {
          const isExpanded = expandedProviders.has(group.name);
          const linkedCount = group.items.filter((i) => i.service_id).length;
          return (
          <div key={group.name} className="rounded-xl border border-border/60 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <button
                type="button"
                onClick={() => toggleExpanded(group.name)}
                aria-expanded={isExpanded}
                className="flex items-center gap-3 flex-1 min-w-0 text-left"
              >
                <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">{group.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span>{group.items.length} producto{group.items.length === 1 ? '' : 's'}</span>
                    <span>{linkedCount} vinculado{linkedCount === 1 ? '' : 's'} a tu catálogo</span>
                    {group.contactPhone && (
                      <span className="inline-flex items-center gap-1" title="Teléfono de contacto (solo visible acá)">
                        <Phone className="w-3 h-3" />
                        {group.contactPhone}
                      </span>
                    )}
                  </div>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPortalFor(group.name)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                    portalOf(group.name)?.is_active
                      ? 'border-primary/40 text-primary hover:bg-primary/10'
                      : 'border-border text-muted-foreground hover:bg-secondary'
                  }`}
                >
                  <Link2 className="w-3 h-3" />
                  Enlace
                </button>
                <button
                  type="button"
                  onClick={() => openNewProviderForm(group.name)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dashed border-border text-[11px] text-muted-foreground hover:bg-secondary transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Agregar producto
                </button>
              </div>
            </div>
            {isExpanded && (
            <div className="border-t border-border/60">
              <div className="hidden md:grid grid-cols-[2fr_2fr_1fr_1fr_1fr_auto] gap-3 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-secondary/30">
                <span>Producto del proveedor</span>
                <span>Se usa para (tu catálogo)</span>
                <span>Duración</span>
                <span>Te cuesta</span>
                <span>Por perfil</span>
                <span className="w-[72px]" />
              </div>
              {group.items.map((provider) => {
                const service = serviceOptions.find((svc) => svc.id === provider.service_id);
                const isProfile = isProfileAccountType(service);
                const perProfile = provider.cost_per_account / Math.max(1, provider.profiles_per_account);

                return (
                  <div key={provider.id} className="grid grid-cols-2 md:grid-cols-[2fr_2fr_1fr_1fr_1fr_auto] gap-x-3 gap-y-2 items-center px-4 py-3 border-t border-border/40 first:border-t-0 text-xs">
                    <div className="col-span-2 md:col-span-1 min-w-0">
                      <div className="text-sm font-medium text-foreground truncate">{provider.product_name}</div>
                      {provider.notes && <div className="text-[11px] text-muted-foreground truncate">{provider.notes}</div>}
                      {apiSkus?.[provider.id] && <div className="truncate text-[11px] text-muted-foreground">SKU API · {apiSkus[provider.id]}</div>}
                      {stock[provider.id] && (
                        <span className={`mt-1 mr-1 inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${stock[provider.id].qty === 0 ? 'border-red-400/30 bg-red-400/[0.08] text-red-300' : 'border-border text-muted-foreground'}`}>
                          {stockLabel(stock[provider.id].qty)}{stock[provider.id].at ? ` · ${formatShortDate(stock[provider.id].at)}` : ''}
                        </span>
                      )}
                      {promos[provider.id] && isPromoActive(promos[provider.id].promo_ends_at, promos[provider.id].promo_starts_at) && (
                        <span className="mt-1 inline-flex rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-2 py-px text-[10px] font-semibold text-emerald-400">
                          Promo {formatUsd(promos[provider.id].promo_cost)} hasta {formatShortDate(promos[provider.id].promo_ends_at)}
                        </span>
                      )}
                    </div>
                    <div className="col-span-2 md:col-span-1 min-w-0">
                      {service ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground truncate">{service.name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${isProfile ? 'bg-emerald-500/15 text-emerald-300' : 'bg-primary/15 text-primary'}`}>
                            {getAccountTypeLabel(service)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-amber-300/80">Sin vincular</span>
                      )}
                    </div>
                    <div>
                      <span className="md:hidden text-muted-foreground">Duración: </span>
                      {service ? getDurationLabel(service.duration_days) : '—'}
                    </div>
                    <div>
                      <span className="md:hidden text-muted-foreground">Te cuesta: </span>
                      <span className="font-semibold text-foreground">{formatMoney(provider.cost_per_account)}</span>
                      <span className="text-muted-foreground"> / {provider.profiles_per_account === 1 ? 'perfil' : `cuenta (${provider.profiles_per_account} perfiles)`}</span>
                    </div>
                    <div>
                      <span className="md:hidden text-muted-foreground">Por perfil: </span>
                      {formatMoney(perProfile)}
                    </div>
                    <div className="flex items-center gap-1 justify-end">
                      <button type="button" onClick={() => handleEditProvider(provider)} className="icon-btn" title="Editar producto" aria-label={`Editar ${provider.product_name}`}>
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => { if (confirm(`¿Eliminar "${provider.product_name}" de ${group.name}?`)) void handleDeleteProvider(provider); }} className="icon-btn danger" title="Eliminar producto" aria-label={`Eliminar ${provider.product_name}`}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
          );
        })}
      </div>

      <AdminDrawer
        open={!!portalFor}
        onOpenChange={(next) => { if (!next) setPortalFor(null); }}
        title={
          <div className="flex items-center gap-3">
            <span className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[13px] border border-[#1a8cff]/30 bg-[#1a8cff]/[0.1] text-[#5aaeff]">
              <Link2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate">{portalFor ?? 'Proveedor'}</div>
              <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">Enlace del proveedor</p>
            </div>
          </div>
        }
        context={portalFor ? (() => {
          const portal = portalOf(portalFor);
          const group = providerGroups.find((g) => g.name === portalFor);
          const chip = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
          return (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {portal ? (
                <span className={`${chip} font-semibold ${portal.is_active ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-300' : 'border-red-400/30 bg-red-400/[0.07] text-red-300'}`}>
                  ● {portal.is_active ? 'Activo' : 'Desactivado'}
                </span>
              ) : (
                <span className={`${chip} border-[#283042] text-[#98a1b3]`}>Sin enlace</span>
              )}
              {portal && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>
                  {portal.last_used_at ? `Último uso ${formatShortDate(portal.last_used_at)}` : 'Sin usar'}
                </span>
              )}
              {group && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>
                  <Package className="h-3 w-3" /> {group.items.length} producto{group.items.length === 1 ? '' : 's'}
                </span>
              )}
              {group?.contactPhone && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>
                  <Phone className="h-3 w-3" /> {group.contactPhone}
                </span>
              )}
            </div>
          );
        })() : undefined}
        footer={<button type="button" onClick={() => setPortalFor(null)} className="admin-btn flex-1">Cerrar</button>}
      >
        {portalFor && (() => {
          const portal = portalOf(portalFor);
          const phone = providerGroups.find((g) => g.name === portalFor)?.contactPhone ?? null;
          if (!portal) {
            return (
              <DrawerSection icon={Link2} title="Portal de proveedor">
                <p className="full text-xs text-[#647086]">
                  Un enlace privado para que {portalFor} te proponga productos, precios, promociones y combos. Nada se aplica sin tu aprobación.
                </p>
                <div className="full">
                  <button
                    type="button"
                    disabled={portalBusy}
                    onClick={() => void runPortalAction(
                      () => supabase.from('provider_portals' as never).insert({ provider_name: portalFor } as never),
                      'Enlace creado',
                    )}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[11px] bg-[#2563eb] px-4 text-[13px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:opacity-60"
                  >
                    <Link2 className="h-3.5 w-3.5" /> Crear enlace
                  </button>
                </div>
              </DrawerSection>
            );
          }
          const url = providerPortalUrl(portal.token);
          const actionBtn = 'inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-[10px] border px-2 text-[12.5px] font-semibold transition';
          return (
            <>
              <DrawerSection icon={Link2} title="Enlace" aside={portal.is_active ? undefined : 'Desactivado'}>
                <div className="full">
                  <div className={`relative rounded-[11px] border border-[#283042] bg-white/[0.03] py-2.5 pl-3 pr-11 ${portal.is_active ? '' : 'opacity-60'}`}>
                    <p className="break-all font-mono text-[11.5px] leading-relaxed text-[#cbd5e1]">{url}</p>
                    <button
                      type="button"
                      onClick={() => void copyPortalLink(portal.token)}
                      aria-label="Copiar enlace"
                      className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className={`full grid gap-1.5 ${phone ? 'grid-cols-[repeat(3,minmax(0,1fr))]' : 'grid-cols-[repeat(2,minmax(0,1fr))]'}`}>
                  <button type="button" onClick={() => void copyPortalLink(portal.token)} className={`${actionBtn} border-[#2563eb] bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}>
                    <Copy className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Copiar</span>
                  </button>
                  <a href={url} target="_blank" rel="noreferrer" className={`${actionBtn} border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]`}>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Abrir</span>
                  </a>
                  {phone && (
                    <button
                      type="button"
                      onClick={() => openWhatsApp(`whatsapp://send?phone=${phone.replace(/\D/g, '')}&text=${encodeURIComponent(`Hola, este es tu enlace para cargar productos y precios en Vortex Streaming: ${url}`)}`)}
                      className={`${actionBtn} border-emerald-400/25 bg-emerald-400/[0.07] text-emerald-300 hover:bg-emerald-400/[0.12]`}
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">WhatsApp</span>
                    </button>
                  )}
                </div>
                <p className="full text-xs text-[#647086]">
                  Quien tenga el enlace puede enviarte propuestas (no ve tus notas, clientes ni otros proveedores).
                </p>
              </DrawerSection>
              <DrawerSection icon={RefreshCw} title="Seguridad">
                <div className="full grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
                  <button
                    type="button"
                    disabled={portalBusy}
                    onClick={() => {
                      if (!confirm('El enlace anterior dejará de funcionar. ¿Generar uno nuevo?')) return;
                      void runPortalAction(
                        () => supabase.from('provider_portals' as never).update({ token: newPortalToken(), is_active: true } as never).eq('id', portal.id),
                        'Enlace nuevo generado',
                      );
                    }}
                    className={`${actionBtn} border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05] disabled:opacity-60`}
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Generar nuevo</span>
                  </button>
                  <button
                    type="button"
                    disabled={portalBusy}
                    onClick={() => void runPortalAction(
                      () => supabase.from('provider_portals' as never).update({ is_active: !portal.is_active } as never).eq('id', portal.id),
                      portal.is_active ? 'Enlace desactivado' : 'Enlace activado',
                    )}
                    className={`${actionBtn} disabled:opacity-60 ${portal.is_active ? 'border-red-400/30 text-red-300 hover:bg-red-400/[0.07]' : 'border-emerald-400/30 text-emerald-300 hover:bg-emerald-400/[0.07]'}`}
                  >
                    <span className="truncate">{portal.is_active ? 'Desactivar' : 'Activar'}</span>
                  </button>
                </div>
                <p className="full text-xs text-[#647086]">Si el enlace se filtra, genera uno nuevo: el anterior deja de funcionar.</p>
              </DrawerSection>
              <ProviderApiConnection key={portal.id} portalId={portal.id} isActive={portal.is_active} />
            </>
          );
        })()}
      </AdminDrawer>

      <AdminDrawer
        open={!!editingProvider}
        onOpenChange={(next) => { if (!next) closeProviderForm(); }}
        title={editingProvider?.id ? (
          <div className="flex items-center gap-3">
            <span className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[13px] border border-[#1a8cff]/30 bg-[#1a8cff]/[0.1] text-[#5aaeff]">
              <Package className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate">{editingProvider.product_name || 'Editar producto'}</div>
              <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">{editingProvider.name || 'Editar proveedor'}</p>
            </div>
          </div>
        ) : 'Nuevo proveedor'}
        context={editingProvider ? (editingProvider.id ? (() => {
          const chip = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
          const linked = serviceOptions.find((svc) => svc.id === editingProvider.service_id);
          return (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={`${chip} border-[#283042] font-semibold text-white`}>{formatMoney(editingProvider.cost_per_account)}</span>
              <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>
                {editingProvider.profiles_per_account} perfil{editingProvider.profiles_per_account === 1 ? '' : 'es'}
              </span>
              {linked ? (
                <span className={`${chip} max-w-full border-[#1a8cff]/30 bg-[#1a8cff]/[0.07] text-[#5aaeff]`}>
                  <Link2 className="h-3 w-3 shrink-0" /> <span className="truncate">{linked.name}</span>
                </span>
              ) : (
                <span className={`${chip} border-amber-400/30 bg-amber-400/[0.07] text-amber-300`}>Sin vincular</span>
              )}
            </div>
          );
        })() : (editingProvider.name ? `Proveedor: ${editingProvider.name}` : 'Lo que te cobra un proveedor por un producto')) : undefined}
        footer={
          <>
            <button type="button" onClick={handleSaveProvider} disabled={savingProvider} className="admin-btn primary">
              {savingProvider ? 'Guardando...' : 'Guardar proveedor'}
            </button>
            <button type="button" onClick={closeProviderForm} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editingProvider && (() => {
          const linked = serviceOptions.find((svc) => svc.id === editingProvider.service_id);
          const perProfile = editingProvider.cost_per_account / Math.max(1, editingProvider.profiles_per_account);
          return (
            <>
              <DrawerSection icon={Package} title="Producto">
                <DrawerField label="Producto del proveedor" full>
                  <input
                    value={editingProvider.product_name}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, product_name: e.target.value }))}
                    placeholder="Nombre tal como lo vende el proveedor"
                  />
                  <p className="mt-1 text-xs text-[#647086]">No tiene que coincidir con tu catálogo.</p>
                </DrawerField>
                <DrawerField label="Vincular a mi catálogo (opcional)" full>
                  <select
                    value={editingProvider.service_id ?? ''}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, service_id: e.target.value || null }))}
                  >
                    <option value="">Sin vincular</option>
                    {serviceOptions.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 truncate text-xs text-[#647086]">
                    {linked
                      ? `${getAccountTypeLabel(linked)} · ${getDurationLabel(linked.duration_days)}`
                      : 'Hereda la duración y el tipo de cuenta del servicio.'}
                  </p>
                </DrawerField>
                {apiSkus && (
                  <DrawerField label="SKU del proveedor (API)" full>
                    <input
                      value={editingProvider.external_sku ?? (editingProvider.id ? apiSkus[editingProvider.id] ?? '' : '')}
                      onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, external_sku: e.target.value }))}
                      placeholder="Identificador exacto en su catálogo"
                      maxLength={100}
                      autoComplete="off"
                    />
                  </DrawerField>
                )}
              </DrawerSection>

              <DrawerSection icon={DollarSign} title="Costo">
                <DrawerField label="Costo/cuenta ($)">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingProvider.cost_per_account}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))}
                  />
                </DrawerField>
                <DrawerField label="Perfiles/cuenta">
                  <input
                    type="number"
                    min="1"
                    value={editingProvider.profiles_per_account}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                  />
                </DrawerField>
                <p className="full -mt-1 text-xs text-[#98a1b3]">
                  {formatMoney(perProfile)} por perfil
                  {editingProvider.profiles_per_account > 1 && <span className="text-[#647086]"> · {formatMoney(editingProvider.cost_per_account)} la cuenta</span>}
                </p>
              </DrawerSection>

              <DrawerSection icon={Phone} title="Proveedor">
                <DrawerField label="A quién le pagas" full>
                  <input
                    value={editingProvider.name}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, name: e.target.value }))}
                    placeholder="Mikrostore, cuenta directa, Adrianny..."
                    list="provider-catalog-name-options"
                  />
                  <datalist id="provider-catalog-name-options">
                    {providerNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  <p className="mt-1 text-xs text-[#647086]">Elige uno existente para agrupar sus productos.</p>
                </DrawerField>
                <DrawerField label="Teléfono de contacto" full>
                  <input
                    value={editingProvider.contact_phone}
                    onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, contact_phone: e.target.value }))}
                    placeholder="Ej. +58 412 1234567"
                  />
                  <p className="mt-1 text-xs text-[#647086]">Solo tú lo ves. Se copia a los demás productos de este proveedor.</p>
                </DrawerField>
              </DrawerSection>
            </>
          );
        })()}
      </AdminDrawer>
    </div>
  );
}

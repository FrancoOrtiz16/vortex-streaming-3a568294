import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Package, ChevronDown, Phone, Link2, Copy, ExternalLink, RefreshCw, MessageCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { ProviderSubmissionsPanel } from './ProviderSubmissionsPanel';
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
  const [portalFor, setPortalFor] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);

  const fetchPortals = async () => {
    const [portalRes, promoRes] = await Promise.all([
      supabase.from('provider_portals' as never).select('id, provider_name, token, is_active, last_used_at'),
      supabase.from('providers').select('id, promo_cost, promo_starts_at, promo_ends_at' as never).not('promo_ends_at' as never, 'is', null),
    ]);
    if (!portalRes.error) setPortals((portalRes.data as unknown as ProviderPortalRow[]) ?? []);
    // Stock informado por el proveedor (columna del SQL de stock del portal).
    const stockRes = await supabase.from('providers').select('id, available_qty, stock_updated_at' as never).not('available_qty' as never, 'is', null);
    if (!stockRes.error) {
      const map: Record<string, { qty: number | null; at: string | null }> = {};
      ((stockRes.data as unknown as Array<{ id: string; available_qty: number | null; stock_updated_at: string | null }>) ?? []).forEach((row) => {
        map[row.id] = { qty: row.available_qty, at: row.stock_updated_at };
      });
      setStock(map);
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
        cost_per_account: editingProvider.cost_per_account,
        profiles_per_account: Math.max(1, editingProvider.profiles_per_account),
        notes: editingProvider.notes || null,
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

  const allExpanded = providerGroups.length > 0 && providerGroups.every((g) => expandedProviders.has(g.name));
  const toggleAll = () =>
    setExpandedProviders(allExpanded ? new Set() : new Set(providerGroups.map((g) => g.name)));

  return (
    <div className="px-3 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl">Proveedores</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Lo que te cobra cada proveedor por producto. Si cambias un precio aquí, se actualiza solo en todos los costos vinculados. Con "Enlace", cada proveedor puede proponerte productos, precios, promociones y combos; nada se aplica sin tu aprobación.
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
        title="Enlace del proveedor"
        context={portalFor ? `Proveedor: ${portalFor}` : undefined}
        footer={<button type="button" onClick={() => setPortalFor(null)} className="admin-btn">Cerrar</button>}
      >
        {portalFor && (() => {
          const portal = portalOf(portalFor);
          const phone = providerGroups.find((g) => g.name === portalFor)?.contactPhone ?? null;
          if (!portal) {
            return (
              <DrawerSection icon={Link2} title="Portal de proveedor">
                <p className="text-xs text-muted-foreground">
                  Crea un enlace privado para que {portalFor} te proponga productos nuevos, cambios de precio, promociones por tiempo limitado y combos. Te llegará una notificación con cada envío y nada se aplica sin tu aprobación.
                </p>
                <button
                  type="button"
                  disabled={portalBusy}
                  onClick={() => void runPortalAction(
                    () => supabase.from('provider_portals' as never).insert({ provider_name: portalFor } as never),
                    'Enlace creado',
                  )}
                  className="admin-btn primary mt-3 inline-flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5" /> Crear enlace
                </button>
              </DrawerSection>
            );
          }
          const url = providerPortalUrl(portal.token);
          return (
            <DrawerSection icon={Link2} title="Portal de proveedor">
              <div className={`rounded-lg border px-3 py-2 text-xs ${portal.is_active ? 'border-border' : 'border-red-400/30 opacity-60'}`}>
                <p className="break-all font-mono text-[11px] text-foreground">{url}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {portal.is_active ? 'Activo' : 'Desactivado'}
                  {portal.last_used_at ? ` · último uso ${formatShortDate(portal.last_used_at)}` : ' · todavía sin usar'}
                </p>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyPortalLink(portal.token)} className="admin-btn primary inline-flex items-center gap-1.5">
                  <Copy className="w-3.5 h-3.5" /> Copiar
                </button>
                <a href={url} target="_blank" rel="noreferrer" className="admin-btn inline-flex items-center gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5" /> Abrir
                </a>
                {phone && (
                  <button
                    type="button"
                    onClick={() => openWhatsApp(`whatsapp://send?phone=${phone.replace(/\D/g, '')}&text=${encodeURIComponent(`Hola, este es tu enlace para cargar productos y precios en Vortex Streaming: ${url}`)}`)}
                    className="admin-btn inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </button>
                )}
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-3">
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
                  className="admin-btn inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Generar nuevo
                </button>
                <button
                  type="button"
                  disabled={portalBusy}
                  onClick={() => void runPortalAction(
                    () => supabase.from('provider_portals' as never).update({ is_active: !portal.is_active } as never).eq('id', portal.id),
                    portal.is_active ? 'Enlace desactivado' : 'Enlace activado',
                  )}
                  className={`admin-btn ${portal.is_active ? 'border-red-400/30 text-red-300' : ''}`}
                >
                  {portal.is_active ? 'Desactivar' : 'Activar'}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Quien tenga el enlace puede enviarte propuestas (nunca ve tus notas, tus clientes ni a otros proveedores). Si se filtra, genera uno nuevo.
              </p>
            </DrawerSection>
          );
        })()}
      </AdminDrawer>

      <AdminDrawer
        open={!!editingProvider}
        onOpenChange={(next) => { if (!next) closeProviderForm(); }}
        title={editingProvider?.id ? 'Editar proveedor' : 'Nuevo proveedor'}
        context={editingProvider?.name ? `Proveedor: ${editingProvider.name}` : undefined}
        footer={
          <>
            <button type="button" onClick={handleSaveProvider} disabled={savingProvider} className="admin-btn primary">
              {savingProvider ? 'Guardando...' : 'Guardar proveedor'}
            </button>
            <button type="button" onClick={closeProviderForm} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editingProvider && (
          <DrawerSection icon={Package} title="Datos del producto">
            <DrawerField label="Producto del proveedor" full>
              <input
                value={editingProvider.product_name}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, product_name: e.target.value }))}
                placeholder="Nombre tal como lo vende el proveedor"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
              <p className="text-xs text-muted-foreground mt-1">
                No tiene que coincidir con un servicio de tu catálogo: el proveedor vende sus propios productos.
              </p>
            </DrawerField>
            <DrawerField label="A quién le pagas (proveedor)" full>
              <input
                value={editingProvider.name}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, name: e.target.value }))}
                placeholder="Mikrostore, cuenta directa, Adrianny..."
                list="provider-catalog-name-options"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
              <datalist id="provider-catalog-name-options">
                {providerNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <p className="text-xs text-muted-foreground mt-1">
                Elegí un proveedor existente de la lista para agrupar este producto con sus otros productos.
              </p>
            </DrawerField>
            <DrawerField label="Teléfono de contacto (solo para vos)" full>
              <input
                value={editingProvider.contact_phone}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, contact_phone: e.target.value }))}
                placeholder="Ej. +58 412 1234567"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Nunca se muestra fuera de esta sección — es solo para que tengas a mano cómo contactar a este proveedor.
              </p>
            </DrawerField>
            <DrawerField label="Vincular a un servicio de mi catálogo (opcional)" full>
              <select
                value={editingProvider.service_id ?? ''}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, service_id: e.target.value || null }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                <option value="">Sin vincular</option>
                {serviceOptions.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                Solo para heredar la duración y el tipo de cuenta cuando sí corresponde a algo de tu catálogo.
              </p>
            </DrawerField>
            <DrawerField label="Costo/cuenta ($)">
              <input
                type="number"
                step="0.01"
                min="0"
                value={editingProvider.cost_per_account}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Perfiles/cuenta">
              <input
                type="number"
                min="1"
                value={editingProvider.profiles_per_account}
                onChange={(e) => setEditingProvider((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
          </DrawerSection>
        )}
      </AdminDrawer>
    </div>
  );
}

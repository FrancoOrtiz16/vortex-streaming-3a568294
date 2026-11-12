import { useState, useEffect, useMemo } from 'react';
import { Plus, Pencil, Trash2, Loader2, Search, Tag, Image, Layers, Boxes } from 'lucide-react';
import { getServiceStyles } from '@/lib/serviceStyles';
import ServiceLogo from '@/components/shop/ServiceLogo';
import { supabase } from '@/integrations/supabase/client';
import { Service } from '@/hooks/useServices';
import { toast } from 'sonner';
import { Slider } from '@/components/ui/slider';
import { PLAN_DURATION_OPTIONS } from '@/lib/durationVariants';
import { planTypeToDays } from '@/lib/durationManager';
import ComboServiceManager from '@/components/admin/ComboServiceManager';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { computeBasePriceChanges, sendResellerPriceChangePush } from '@/lib/resellerPriceChangeNotice';
import { fetchPromoRegularPrices } from '@/lib/servicePricePromotions';

type Category = {
  id: string;
  name: string;
  color: string;
  sort_order: number;
};

type EditableService = Omit<Service, 'id'> & { id?: string; account_type: string | null; tier_name: string | null };

const emptyService: EditableService = {
  name: '',
  description: '',
  price: 0,
  category: 'streaming',
  image_url: '',
  badge: null,
  plan_type: '1 Mes',
  duration_days: planTypeToDays('1 Mes'),
  plan_badge: null,
  screen_count: null,
  quality_label: null,
  is_available: true,
  sort_order: 0,
  group_name: null,
  image_scale: 100,
  account_type: null,
  tier_name: null,
  is_featured: false,
  is_upcoming: false,
  requires_email: false,
  requires_password: false,
  is_renewable: true,
  color: null,
  secondary_color: null,
  promo_regular_price: null,
  promo_ends_at: null,
  manual_out_of_stock: false,
};

// Columnas de la tabla de planes (computadora); en celular cada plan es una
// ficha de 2 columnas.
const COLS = 'px-4 lg:grid-cols-[minmax(170px,1.5fr)_110px_minmax(120px,1fr)_130px_86px_100px_118px_76px] lg:items-center lg:gap-3';

type InvFilter = 'all' | 'visible' | 'hidden' | 'promo' | 'out' | `cat:${string}`;

const DEFAULT_COLOR = '#1a6fff';
const DEFAULT_SECONDARY_COLOR = '#0d9488';

export function InventorySection() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [editing, setEditing] = useState<EditableService | null>(null);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [invFilter, setInvFilter] = useState<InvFilter>('all');
  // Agotados a mano (se marcan en Stock): solo para mostrarlo aquí.
  const [outOfStockIds, setOutOfStockIds] = useState<Set<string>>(new Set());

  const fetchCategories = async () => {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, color, sort_order')
        .order('sort_order', { ascending: true });

      if (error) {
        console.error('[InventorySection] Error loading categories:', error);
        setCategories([]);
      } else {
        setCategories((data as Category[]) || []);
      }
    } catch (err) {
      console.error('[InventorySection] Fetch categories failed:', err);
      setCategories([]);
    } finally {
      setCategoriesLoading(false);
    }
  };

  const fetchServices = async () => {
    const { data: withPassword, error } = await supabase
      .from('services')
      .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, plan_badge, screen_count, quality_label, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, requires_password, is_renewable, color, secondary_color')
      .order('sort_order');

    let data: Array<Record<string, unknown>> | null = withPassword;
    let currentError = error;

    // `requires_password` puede no existir todavía si la migración no se
    // corrió a mano en el editor SQL — se reintenta sin ella.
    if (currentError && isSchemaCacheMissingColumnError(currentError)) {
      const withoutPassword = await supabase
        .from('services')
        .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, plan_badge, screen_count, quality_label, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, is_renewable, color, secondary_color')
        .order('sort_order');
      data = (withoutPassword.data ?? []).map((row) => ({ ...row, requires_password: false }));
      currentError = withoutPassword.error;

      // `is_renewable` es la otra columna que puede faltar (bug histórico ya
      // documentado) — si TAMBIÉN falta, se reintenta sin ninguna de las dos.
      if (currentError && isSchemaCacheMissingColumnError(currentError)) {
        const withoutEither = await supabase
          .from('services')
          .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, plan_badge, screen_count, quality_label, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, color, secondary_color')
          .order('sort_order');
        if (withoutEither.error) {
          toast.error('Error cargando el inventario: ' + withoutEither.error.message);
        }
        data = (withoutEither.data ?? []).map((row) => ({ ...row, requires_password: false, is_renewable: true }));
        currentError = withoutEither.error;
      }
    } else if (currentError) {
      // Cualquier otro error (RLS, red, timeout) antes quedaba en silencio:
      // data se guardaba como null → [] y el panel mostraba "Inventario (0)"
      // sin ningún aviso, como si se hubiera borrado todo el catálogo.
      toast.error('Error cargando el inventario: ' + currentError.message);
    }

    // Promociones de precio activas: mientras dure una, `price` es el precio
    // promo y la base rechaza cambiarlo (guard_services_price_promotion).
    const promoRegularById = await fetchPromoRegularPrices();
    // Si la columna no existe todavía, simplemente no se marca ninguno.
    try {
      const { data: stockRows, error: stockError } = await supabase
        .from('services')
        .select('id, manual_out_of_stock' as never)
        .eq('manual_out_of_stock' as never, true as never);
      if (!stockError) {
        setOutOfStockIds(new Set(((stockRows as unknown as Array<{ id: string }>) || []).map((r) => r.id)));
      }
    } catch {
      // sin datos de agotado
    }
    setServices(
      ((data as unknown as Service[]) || []).map((service) => ({
        ...service,
        promo_regular_price: promoRegularById[service.id] ?? null,
        promo_ends_at: null,
      })),
    );
    setLoading(false);
  };

  useEffect(() => {
    fetchCategories();
    fetchServices();
  }, []);

  useRealtimeRefresh('admin-inventory', ['services', 'categories', 'service_durations', 'combo_items'], () => {
    void fetchCategories();
    void fetchServices();
  });


  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const colorPayload = {
        color: editing.color || null,
        secondary_color: isComboCategory ? (editing.secondary_color || null) : null,
      };
      const basePayload = {
        name: editing.name,
        description: editing.description,
        price: editing.price,
        category: editing.category,
        image_url: editing.image_url,
        badge: editing.badge,
        plan_type: editing.plan_type,
        plan_badge: editing.plan_badge?.trim() || null,
        screen_count: editing.screen_count,
        quality_label: editing.quality_label?.trim() || null,
        is_available: editing.is_available,
        sort_order: editing.sort_order,
        group_name: editing.group_name || null,
        image_scale: editing.image_scale ?? 100,
        duration_days: planTypeToDays(editing.plan_type),
        account_type: editing.account_type || null,
        tier_name: editing.tier_name || null,
        is_featured: editing.is_featured ?? false,
        is_upcoming: editing.is_upcoming ?? false,
        requires_email: editing.requires_email ?? false,
        ...colorPayload,
      };
      const payloadWithRenewable = { ...basePayload, is_renewable: editing.is_renewable ?? true };
      const fullPayload = { ...payloadWithRenewable, requires_password: editing.requires_password ?? false };
      const previousService = editing.id ? services.find((service) => service.id === editing.id) : undefined;
      const basePriceChanged = Boolean(previousService && Number(previousService.price) !== Number(editing.price));

      if (editing.id) {
        let { error } = await supabase.from('services').update(fullPayload).eq('id', editing.id);
        // `requires_password`/`is_renewable` pueden no existir todavía si la
        // migración no se corrió a mano en el editor SQL — se reintenta
        // sacándolas una por una, la más nueva primero.
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').update(payloadWithRenewable).eq('id', editing.id));
        }
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').update(basePayload).eq('id', editing.id));
        }
        if (error) throw error;
      } else {
        let { error } = await supabase.from('services').insert(fullPayload);
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').insert(payloadWithRenewable));
        }
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').insert(basePayload));
        }
        if (error) throw error;
      }
      if (editing.id && previousService && basePriceChanged) {
        const [rolesResult, defaultsResult, overridesResult] = await Promise.all([
          supabase.from('user_roles').select('user_id').eq('role', 'reseller' as any),
          supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent').eq('service_id', editing.id).maybeSingle(),
          supabase.from('reseller_prices').select('reseller_id, service_id, custom_price, discount_percent').eq('service_id', editing.id),
        ]);
        if (rolesResult.error || defaultsResult.error || overridesResult.error) {
          console.error('[InventorySection] No se pudo calcular el aviso reseller', rolesResult.error || defaultsResult.error || overridesResult.error);
          toast.error('Servicio guardado, pero no se pudo preparar el aviso a los resellers');
        } else {
          const changes = computeBasePriceChanges({
            productId: editing.id,
            previousBasePrice: Number(previousService.price),
            nextBasePrice: Number(editing.price),
            resellerIds: (rolesResult.data ?? []).map((row) => row.user_id),
            defaultPrice: defaultsResult.data ? { product_id: defaultsResult.data.service_id, custom_price: defaultsResult.data.custom_price, discount_percent: defaultsResult.data.discount_percent } : undefined,
            resellerPrices: (overridesResult.data ?? []).flatMap((row) => row.reseller_id ? [{ reseller_id: row.reseller_id, product_id: row.service_id ?? editing.id, custom_price: row.custom_price, discount_percent: row.discount_percent }] : []),
          });
          await sendResellerPriceChangePush('streaming', changes);
        }
      }
      toast.success('Servicio guardado');
      setEditing(null);
      fetchServices();
    } catch (err) {
      // Los errores de Supabase no son `Error` — sin esto el mensaje real
      // (p. ej. "tiene una promoción de precio activa") se perdía.
      const message = err instanceof Error
        ? err.message
        : (typeof err === 'object' && err && 'message' in err && typeof (err as { message: unknown }).message === 'string')
          ? (err as { message: string }).message
          : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const getCombosUsingService = async (serviceId: string): Promise<string[]> => {
    const { data: items, error: itemsError } = await supabase
      .from('combo_items')
      .select('combo_service_id')
      .eq('included_service_id', serviceId);
    if (itemsError || !items || items.length === 0) return [];

    const comboIds = Array.from(new Set(items.map((item) => item.combo_service_id).filter(Boolean)));
    if (comboIds.length === 0) return [];

    const { data: combos } = await supabase.from('services').select('name').in('id', comboIds);
    return (combos ?? []).map((c) => c.name);
  };

  const handleDelete = async (id: string) => {
    const comboNames = await getCombosUsingService(id);
    if (comboNames.length > 0) {
      const confirmed = window.confirm(
        `Este servicio está incluido en ${comboNames.length === 1 ? 'el combo' : 'los combos'} "${comboNames.join('", "')}". `
        + 'Si lo eliminás, ese combo quedará con un servicio inexistente. ¿Eliminar de todas formas?',
      );
      if (!confirmed) return;
    }

    const { error } = await supabase.from('services').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar');
    } else {
      toast.success('Servicio eliminado');
      fetchServices();
    }
  };

  const toggleAvailability = async (s: Service) => {
    if (s.is_available) {
      const comboNames = await getCombosUsingService(s.id);
      if (comboNames.length > 0) {
        const confirmed = window.confirm(
          `Este servicio está incluido en ${comboNames.length === 1 ? 'el combo' : 'los combos'} "${comboNames.join('", "')}". `
          + 'Si lo ocultás, ese combo puede quedar sin stock o incompleto. ¿Continuar?',
        );
        if (!confirmed) return;
      }
    }

    await supabase.from('services').update({ is_available: !s.is_available }).eq('id', s.id);
    fetchServices();
  };

  const getServiceLogo = (service: Service) => {
    const name = service.name.toLowerCase();
    const label = service.category === 'gaming_subscription'
      ? (service.name.split(' ').map((part) => part[0] ?? '').join('').slice(0, 2).toUpperCase() || 'G')
      : service.name.slice(0, 1).toUpperCase();

    if (service.color) {
      return {
        label,
        background: service.secondary_color
          ? `linear-gradient(135deg, ${service.color}, ${service.secondary_color})`
          : service.color,
      };
    }

    if (name.includes('netflix')) return { label: 'N', background: '#e50914' };
    if (name.includes('disney')) return { label: 'D+', background: '#0063e5' };
    if (name.includes('max')) return { label: 'M', background: '#002be2' };
    if (name.includes('spotify')) return { label: 'S', background: '#1db954' };
    if (name.includes('hbo')) return { label: 'H', background: '#5822b4' };
    if (service.category === 'gaming_subscription') {
      return { label, background: '#ff6600' };
    }
    return { label, background: '#334155' };
  };

  const categoryLabel = (value: string) => {
    if (value === 'gaming_subscription') return 'Gaming';
    const match = categories.find((cat) => cat.id === value || cat.name === value);
    const name = match?.name ?? value;
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Sin categoría';
  };

  const filteredServices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let list = services;
    if (invFilter === 'visible') list = list.filter((s) => s.is_available);
    else if (invFilter === 'hidden') list = list.filter((s) => !s.is_available);
    else if (invFilter === 'promo') list = list.filter((s) => s.promo_regular_price != null);
    else if (invFilter === 'out') list = list.filter((s) => outOfStockIds.has(s.id));
    else if (invFilter.startsWith('cat:')) list = list.filter((s) => categoryLabel(s.category) === invFilter.slice(4));
    if (!query) return list;
    return list.filter((service) =>
      [service.name, service.group_name, service.category, service.account_type, service.tier_name, service.plan_type]
        .some((v) => (v || '').toLowerCase().includes(query)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, services, invFilter, outOfStockIds, categories]);

  // Planes agrupados por producto (group_name o, si no tiene, su nombre),
  // en el orden del catálogo.
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; plans: Service[]; order: number }>();
    filteredServices.forEach((service) => {
      const name = service.group_name || service.name;
      const key = name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.plans.push(service);
        existing.order = Math.min(existing.order, service.sort_order ?? 0);
      } else {
        map.set(key, { key, name, plans: [service], order: service.sort_order ?? 0 });
      }
    });
    return Array.from(map.values())
      .map((g) => ({ ...g, plans: [...g.plans].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.price - b.price) }))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  }, [filteredServices]);

  const productCount = useMemo(() => new Set(services.map((s) => (s.group_name || s.name).toLowerCase())).size, [services]);
  const visibleTotal = services.filter((s) => s.is_available).length;
  const promoTotal = services.filter((s) => s.promo_regular_price != null).length;

  const kpiTiles: Array<{ label: string; value: number; hint: string; target: InvFilter; tone?: string }> = [
    { label: 'Planes', value: services.length, hint: `${productCount} productos`, target: 'all' },
    { label: 'Visibles en tienda', value: visibleTotal, hint: 'Se pueden comprar', target: 'visible', tone: 'text-emerald-400' },
    { label: 'Ocultos', value: services.length - visibleTotal, hint: 'No aparecen en la tienda', target: 'hidden' },
    { label: 'En promoción', value: promoTotal, hint: 'Con precio rebajado', target: 'promo', tone: promoTotal > 0 ? 'text-amber-400' : undefined },
  ];

  const filterChips = useMemo(() => {
    const counts = new Map<string, number>();
    services.forEach((s) => {
      const label = categoryLabel(s.category);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    });
    return [
      { value: 'all' as InvFilter, label: 'Todas', count: services.length },
      ...Array.from(counts.entries()).map(([label, count]) => ({ value: `cat:${label}` as InvFilter, label, count })),
      { value: 'hidden' as InvFilter, label: 'Ocultos', count: services.length - services.filter((s) => s.is_available).length },
      { value: 'out' as InvFilter, label: 'Agotados', count: outOfStockIds.size },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, categories, outOfStockIds]);


  const isComboCategory = useMemo(() => {
    if (!editing) return false;
    if (editing.category === 'Combos') return true;
    const categoryItem = categories.find((categoryItem) =>
      categoryItem.id === editing.category || categoryItem.name === editing.category,
    );
    return categoryItem?.name === 'Combos';
  }, [categories, editing]);

  const inputClass = "w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors";

  const renderEditDrawer = () => (
    <AdminDrawer
      open={!!editing}
      onOpenChange={(next) => { if (!next) setEditing(null); }}
      title={editing?.id ? 'Editar Servicio' : 'Nuevo Servicio'}
      context={editing?.name || undefined}
      footer={
        <>
          <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
          <button type="button" onClick={() => setEditing(null)} className="admin-btn">Cancelar</button>
        </>
      }
    >
      <DrawerSection icon={Tag} title="Información básica">
        <DrawerField label="Nombre">
          <input
            value={editing?.name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, name: e.target.value } : null)}
            className={inputClass}
          />
        </DrawerField>
        <DrawerField label="Precio">
          <input
            type="number"
            step="0.01"
            value={editing?.price ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, price: parseFloat(e.target.value) || 0 } : null)}
            disabled={editing?.promo_regular_price != null}
            className={inputClass}
          />
          {editing?.promo_regular_price != null && (
            <p className="mt-1 text-xs text-amber-300">
              En promoción: el precio regular es ${editing.promo_regular_price.toFixed(2)} y vuelve solo al terminar.
              Para cambiarlo, cancelá la promoción en Promociones.
            </p>
          )}
        </DrawerField>
        <DrawerField label="Categoría">
          <select
            value={editing?.category ?? categories[0]?.id ?? 'streaming'}
            onChange={e => setEditing(prev => prev ? { ...prev, category: e.target.value } : null)}
            className={inputClass}
          >
            {categories.map((categoryItem) => (
              <option key={categoryItem.id} value={categoryItem.id}>
                {categoryItem.name}
              </option>
            ))}
          </select>
          {categoriesLoading && (
            <p className="text-[10px] text-muted-foreground mt-1">Cargando categorías...</p>
          )}
        </DrawerField>
        <DrawerField label="Tipo de Plan">
          <select
            value={editing?.plan_type || '1 Mes'}
            onChange={e => setEditing(prev => prev ? { ...prev, plan_type: e.target.value } : null)}
            className={inputClass}
          >
            {PLAN_DURATION_OPTIONS.map(option => (
              <option key={option.days} value={option.label}>{option.label}</option>
            ))}
          </select>
          <p className="text-[10px] text-muted-foreground mt-1">Esta duración se usa para calcular la vigencia del servicio; el precio sigue siendo manual.</p>
        </DrawerField>
        <DrawerField label="Disponibilidad" full>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={editing?.is_available ?? false}
              onChange={e => setEditing(prev => prev ? { ...prev, is_available: e.target.checked } : null)}
              className="rounded"
            />
            <span className="text-muted-foreground">Disponible</span>
          </label>
        </DrawerField>
      </DrawerSection>

      <DrawerSection icon={Image} title="Presentación">
        <DrawerField label="URL de Imagen">
          <input
            value={editing?.image_url ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, image_url: e.target.value } : null)}
            className={inputClass}
            placeholder="https://..."
          />
        </DrawerField>
        <DrawerField label="Badge (opcional)">
          <input
            value={editing?.badge ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, badge: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Popular, Nuevo, Oferta..."
          />
        </DrawerField>
        <DrawerField label={isComboCategory ? 'Color 1' : 'Color'}>
          <input
            type="color"
            value={editing?.color || DEFAULT_COLOR}
            onChange={e => setEditing(prev => prev ? { ...prev, color: e.target.value } : null)}
            className="w-full h-12 rounded-xl border border-border bg-secondary p-0"
          />
        </DrawerField>
        {isComboCategory && (
          <DrawerField label="Color 2 (combo)">
            <input
              type="color"
              value={editing?.secondary_color || DEFAULT_SECONDARY_COLOR}
              onChange={e => setEditing(prev => prev ? { ...prev, secondary_color: e.target.value } : null)}
              className="w-full h-12 rounded-xl border border-border bg-secondary p-0"
            />
          </DrawerField>
        )}
        <DrawerField label="Vista previa del color" full>
          <div
            className="h-14 rounded-xl border border-border"
            style={{
              background: isComboCategory
                ? `linear-gradient(135deg, ${editing?.color || DEFAULT_COLOR}, ${editing?.secondary_color || DEFAULT_SECONDARY_COLOR})`
                : (editing?.color || DEFAULT_COLOR),
            }}
          />
          <p className="text-[10px] text-muted-foreground mt-1">
            {isComboCategory
              ? 'Los dos colores del combo se combinan en degradado en la tienda y en el inventario.'
              : 'Si no elegís un color, se usa el estilo automático por nombre de servicio.'}
          </p>
        </DrawerField>
        <DrawerField label="Escala de Imagen (%)" full>
          <div className="px-3">
            <Slider
              value={[editing?.image_scale ?? 100]}
              onValueChange={(value) => {
                const newScale = value[0];
                setEditing(prev => prev ? { ...prev, image_scale: newScale } : null);
                if (editing?.id) {
                  updateImageScale(editing.id, newScale);
                }
              }}
              min={50}
              max={150}
              step={5}
              className="w-full"
            />
            <div className="flex justify-between text-xs text-muted-foreground mt-1">
              <span>50%</span>
              <span className="font-medium">{editing?.image_scale ?? 100}%</span>
              <span>150%</span>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">Ajusta el tamaño de la imagen en la tienda</p>
        </DrawerField>
        <DrawerField label="Orden de Prioridad">
          <input
            type="number"
            step="0.1"
            value={editing?.sort_order ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, sort_order: parseFloat(e.target.value) || 0 } : null)}
            className={inputClass}
            placeholder="0.1 = después del 0, antes del 1"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Menor número = aparece primero en el catálogo. Acepta decimales (ej. 0.1) para insertar entre dos posiciones existentes.</p>
        </DrawerField>
        <DrawerField label="Descripción" full>
          <textarea
            value={editing?.description ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, description: e.target.value } : null)}
            rows={2}
            className={`${inputClass} resize-none`}
          />
        </DrawerField>
      </DrawerSection>

      <DrawerSection icon={Layers} title="Variantes">
        <DrawerField label="Grupo (variantes)">
          <input
            value={editing?.group_name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, group_name: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Ej: Netflix (deja vacío si no agrupa)"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Productos con el mismo grupo se muestran como variantes</p>
        </DrawerField>
        <DrawerField label="Tipo de cuenta (opcional)">
          <input
            value={editing?.account_type ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, account_type: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Ej: 1 pantalla, Cuenta completa, Perfil extra"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Solo si este servicio debe verse como tarjeta plegable con varios tipos de cuenta.</p>
        </DrawerField>
        <DrawerField label="Nivel de plan (opcional)">
          <input
            value={editing?.tier_name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, tier_name: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Ej: Básico, Estándar, Premium"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Solo si el precio de este tipo de cuenta varía por nivel en vez de por duración.</p>
        </DrawerField>
        <DrawerField label="Etiqueta destacada (opcional)">
          <input
            value={editing?.plan_badge ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, plan_badge: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Ej: Más barato, Más elegido"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Aparece junto al nombre o duración de este plan.</p>
        </DrawerField>
        <DrawerField label="Cantidad de pantallas (opcional)">
          <input
            type="number"
            min="0"
            step="1"
            value={editing?.screen_count ?? ''}
            onChange={e => setEditing(prev => prev ? {
              ...prev,
              screen_count: e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value))),
            } : null)}
            className={inputClass}
            placeholder="Ej: 1"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Dejalo vacío si no querés mostrar pantallas.</p>
        </DrawerField>
        <DrawerField label="Calidad (opcional)">
          <input
            value={editing?.quality_label ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, quality_label: e.target.value || null } : null)}
            className={inputClass}
            placeholder="Ej: Full HD, 4K + HDR"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Dejala vacía si este plan no necesita indicar calidad.</p>
        </DrawerField>
        <DrawerField label="" full>
          <button
            type="button"
            onClick={() => setEditing(prev => prev ? { ...prev, requires_email: !prev.requires_email } : null)}
            className={`inline-flex items-center justify-center rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
              editing?.requires_email
                ? 'border-blue-400/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20'
                : 'border-border text-muted-foreground hover:bg-secondary'
            }`}
          >
            {editing?.requires_email ? 'Quitar solicitud de correo al cliente' : 'Solicitar correo al cliente'}
          </button>
          <p className="text-[10px] text-muted-foreground mt-1">
            Activalo si este producto se entrega por invitación a un correo específico (ej. Cuenta Completa, Perfil
            Extra, Canva) en vez de compartir un usuario/contraseña ya existente. El checkout le va a pedir el correo
            al cliente antes de agregarlo al carrito.
          </p>
        </DrawerField>
        <DrawerField label="" full>
          <button
            type="button"
            onClick={() => setEditing(prev => prev ? { ...prev, requires_password: !prev.requires_password } : null)}
            className={`inline-flex items-center justify-center rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
              editing?.requires_password
                ? 'border-blue-400/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20'
                : 'border-border text-muted-foreground hover:bg-secondary'
            }`}
          >
            {editing?.requires_password ? 'Quitar solicitud de contraseña al cliente' : 'Solicitar contraseña al cliente'}
          </button>
          <p className="text-[10px] text-muted-foreground mt-1">
            Activalo si además del correo necesitás que el cliente escriba su propia contraseña (ej. para configurar
            el acceso con credenciales que él mismo define). El checkout va a pedirle confirmar ambos datos antes de
            agregarlo al carrito. La contraseña se guarda cifrada, nunca en texto plano.
          </p>
        </DrawerField>
        <DrawerField label="" full>
          <button
            type="button"
            onClick={() => setEditing(prev => prev ? { ...prev, is_renewable: !(prev.is_renewable ?? true) } : null)}
            className={`inline-flex items-center justify-center rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
              editing?.is_renewable === false
                ? 'border-red-400/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
            }`}
          >
            {editing?.is_renewable === false ? 'No renovable' : 'Renovable'}
          </button>
          <p className="text-[10px] text-muted-foreground mt-1">
            Si lo marcás como "No renovable", antes de comprarlo el cliente verá un aviso donde confirma que el
            servicio se garantiza solo durante el tiempo contratado y que, al vencer, no podrá renovarlo.
          </p>
        </DrawerField>
      </DrawerSection>

      {isComboCategory && (
        <DrawerSection icon={Boxes} title="Combo">
          <DrawerField label="" full>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setEditing(prev => prev ? { ...prev, is_featured: !prev.is_featured, is_upcoming: false } : null)}
                className="inline-flex items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
              >
                {editing?.is_featured ? 'Quitar de destacados' : 'Colocar en destacados'}
              </button>
              <button
                type="button"
                onClick={() => setEditing(prev => {
                  if (!prev) return null;
                  const nextIsUpcoming = !prev.is_upcoming;
                  return {
                    ...prev,
                    is_upcoming: nextIsUpcoming,
                    is_featured: false,
                    // Un combo "Próximamente" no debe poder comprarse todavía;
                    // al quitarlo de "próximo" el admin decide manualmente
                    // cuándo marcarlo como disponible otra vez.
                    is_available: nextIsUpcoming ? false : prev.is_available,
                  };
                })}
                className="inline-flex items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
              >
                {editing?.is_upcoming ? 'Quitar como próximo' : 'Próximamente'}
              </button>
            </div>
            {editing?.is_upcoming && (
              <p className="mt-2 text-[10px] text-amber-300/80">
                Este combo se muestra solo en la sección "Próximamente" y no puede comprarse mientras esté marcado así.
              </p>
            )}
          </DrawerField>
          <DrawerField label="Servicios del combo" full>
            <ComboServiceManager
              comboServiceId={editing?.id}
              isCombo={isComboCategory}
              services={services}
            />
          </DrawerField>
        </DrawerSection>
      )}
    </AdminDrawer>
  );

  const updateImageScale = async (id: string, scale: number) => {
    const { error } = await supabase
      .from('services')
      .update({ image_scale: scale })
      .eq('id', id);
    if (error) {
      toast.error('Error al actualizar escala');
    } else {
      toast.success('Escala actualizada');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="relative space-y-4 text-white">
      {renderEditDrawer()}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl">Inventario</h2>
          <p>Los servicios que se muestran en la tienda, con todos los datos de cada plan.</p>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ ...emptyService })}
          className="inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[11px] bg-[#1a8cff] px-4 text-[13px] font-semibold text-white transition hover:bg-[#3a9cff] sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          Nuevo servicio
        </button>
      </div>

      {/* Cifras: tocar una filtra la lista. */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
        {kpiTiles.map((t) => {
          const active = invFilter === t.target;
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => setInvFilter(active && t.target !== 'all' ? 'all' : t.target)}
              className={`rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] px-4 py-3 text-left transition hover:border-[#1a8cff]/50 ${active ? 'ring-1 ring-inset ring-[#1a8cff]' : ''}`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">{t.label}</p>
              <p className={`mt-0.5 font-display text-[22px] font-bold leading-tight ${t.tone ?? 'text-white'}`}>{t.value}</p>
              <p className="truncate text-[11px] text-[#98a1b3]">{t.hint}</p>
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5">
        <label className="relative block">
          <span className="sr-only">Buscar en el inventario</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar servicio, plan o categoría…"
            className="h-[38px] w-full rounded-full border border-[#283042] bg-white/[0.04] pl-10 pr-4 text-[13px] text-white outline-none placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </label>
        <div className="-mx-[13px] flex gap-1.5 overflow-x-auto px-[13px] [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          {filterChips.map((chip) => {
            const active = invFilter === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                onClick={() => setInvFilter(chip.value)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition ${
                  active ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {chip.label}
                <span className={`text-[11px] ${active ? 'text-white/80' : 'text-[#647086]'}`}>{chip.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#283042] p-8 text-center text-sm text-[#98a1b3]">
          No se encontraron servicios.
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => {
            const first = group.plans[0];
            const styles = getServiceStyles(group.name, first.color, first.secondary_color);
            const visibleCount = group.plans.filter((p) => p.is_available).length;
            return (
              <article key={group.key} className="overflow-hidden rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]">
                {/* Cabecera del producto */}
                <div className="flex items-center gap-3 border-b border-[#1c2230] px-4 py-3">
                  <span
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border"
                    style={{ borderColor: styles.border, background: `radial-gradient(circle at 50% 35%, ${styles.accent}73, #0b0f17 75%)` }}
                  >
                    {first.image_url ? (
                      <ServiceLogo src={first.image_url} alt="" accent={styles.accent} className="max-h-[70%] max-w-[78%] object-contain" />
                    ) : (
                      <span className="font-display text-sm font-bold" style={{ color: styles.accent }}>{getServiceLogo(first).label}</span>
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-base font-semibold">{group.name}</p>
                    <p className="text-xs text-[#647086]">
                      {group.plans.length} {group.plans.length === 1 ? 'plan' : 'planes'} · {visibleCount} {visibleCount === 1 ? 'visible' : 'visibles'}
                    </p>
                  </div>
                  <span className="hidden whitespace-nowrap rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#98a1b3] sm:inline">
                    {categoryLabel(first.category)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditing({
                      ...emptyService,
                      name: group.name,
                      group_name: first.group_name ?? null,
                      category: first.category,
                      image_url: first.image_url,
                      color: first.color ?? null,
                      secondary_color: first.secondary_color ?? null,
                    })}
                    className="inline-flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[9px] border border-[#1a8cff]/30 bg-[#1a8cff]/[0.12] px-2.5 text-xs font-semibold text-[#5aaeff] transition hover:bg-[#1a8cff]/20"
                    title="Agregar un plan a este producto"
                  >
                    <Plus className="h-3.5 w-3.5" /> Agregar plan
                  </button>
                </div>

                {/* Títulos de columnas (computadora) */}
                <div className={`${COLS} hidden bg-[#0b0e15] py-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#647086] lg:grid`}>
                  <span>Plan</span>
                  <span>Duración</span>
                  <span>Detalles</span>
                  <span>Datos que pide</span>
                  <span>Renovable</span>
                  <span>Precio</span>
                  <span>Estado</span>
                  <span className="text-right">Acciones</span>
                </div>

                {group.plans.map((service) => {
                  const planTitle = [service.account_type, service.tier_name].filter(Boolean).join(' · ') || service.plan_type || service.name;
                  const details = [
                    service.screen_count ? `${service.screen_count} ${service.screen_count === 1 ? 'pantalla' : 'pantallas'}` : null,
                    service.quality_label,
                  ].filter(Boolean);
                  const isPromo = service.promo_regular_price != null;
                  const isOut = outOfStockIds.has(service.id);
                  const label = (text: string) => <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[#647086] lg:hidden">{text}</span>;
                  return (
                    <div
                      key={service.id}
                      className={`${COLS} grid grid-cols-[repeat(2,minmax(0,1fr))] gap-x-3.5 gap-y-2.5 border-t border-[#1c2230] py-3 first-of-type:border-t-0 ${service.is_available ? '' : 'opacity-55'}`}
                    >
                      <div className="col-span-2 min-w-0 lg:col-span-1">
                        <p className="truncate text-[13px] font-semibold">{planTitle}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {service.badge && <span className="rounded-full bg-[#e0ae3e]/[0.14] px-2 py-0.5 text-[10.5px] font-semibold text-[#e0ae3e]">{service.badge}</span>}
                          {service.plan_badge && <span className="rounded-full bg-[#1a8cff]/[0.14] px-2 py-0.5 text-[10.5px] font-semibold text-[#5aaeff]">{service.plan_badge}</span>}
                          {isPromo && <span className="rounded-full bg-amber-400/[0.14] px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">Promo</span>}
                          {isOut && <span className="rounded-full bg-rose-400/[0.12] px-2 py-0.5 text-[10.5px] font-semibold text-rose-400">Agotado</span>}
                        </div>
                      </div>
                      <div className="text-[13px]">
                        {label('Duración')}
                        {service.plan_type || '—'}
                        {service.duration_days && !/d[ií]as?/i.test(service.plan_type || '') && (
                          <span className="block text-[11px] text-[#647086]">{service.duration_days} días</span>
                        )}
                      </div>
                      <div className="text-[13px]">
                        {label('Detalles')}
                        {details.length > 0 ? (
                          <>
                            {details[0]}
                            {details[1] && <span className="block text-[11px] text-[#647086]">{details[1]}</span>}
                          </>
                        ) : (
                          <span className="text-xs text-[#647086]">—</span>
                        )}
                      </div>
                      <div>
                        {label('Datos que pide')}
                        <div className="flex flex-wrap gap-1">
                          {service.requires_email && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-semibold text-[#98a1b3]">Correo</span>}
                          {service.requires_password && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-semibold text-[#98a1b3]">Contraseña</span>}
                          {!service.requires_email && !service.requires_password && <span className="text-xs text-[#647086]">Ninguno</span>}
                        </div>
                      </div>
                      <div className="text-xs">
                        {label('Renovable')}
                        {(service.is_renewable ?? true) ? <span className="font-semibold text-emerald-400">Sí</span> : <span className="text-[#647086]">No</span>}
                      </div>
                      <div>
                        {label('Precio')}
                        <span className="font-display text-[15px] font-bold tnum">${service.price.toFixed(2)}</span>
                        {isPromo && <span className="block text-[11px] text-[#647086] line-through">${service.promo_regular_price!.toFixed(2)}</span>}
                      </div>
                      <div>
                        {label('Estado')}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={service.is_available}
                          onClick={() => toggleAvailability(service)}
                          title={service.is_available ? 'Ocultar de la tienda' : 'Mostrar en la tienda'}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-[#98a1b3]"
                        >
                          <span className={`relative h-5 w-[34px] shrink-0 rounded-full transition ${service.is_available ? 'bg-emerald-400/35' : 'bg-[#283042]'}`}>
                            <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-all ${service.is_available ? 'left-4 bg-emerald-400' : 'left-0.5 bg-[#98a1b3]'}`} />
                          </span>
                          {service.is_available ? 'Visible' : 'Oculto'}
                        </button>
                      </div>
                      <div className="col-span-2 flex justify-end gap-1.5 border-t border-[#1c2230] pt-2.5 lg:col-span-1 lg:border-0 lg:pt-0">
                        <button type="button" onClick={() => setEditing(service)} className="grid h-8 w-8 place-items-center rounded-[9px] border border-[#283042] text-slate-300 transition hover:bg-white/[0.08] hover:text-white" title="Editar" aria-label="Editar">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => handleDelete(service.id)} className="grid h-8 w-8 place-items-center rounded-[9px] border border-[#283042] text-[#647086] transition hover:border-rose-400/45 hover:text-rose-400" title="Eliminar" aria-label="Eliminar">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

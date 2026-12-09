import { useState, useEffect, useMemo, useCallback } from 'react';
import { Plus, Pencil, Trash2, Loader2, Search, Tag, Image, Layers, Boxes, Palette, ShoppingCart, ChevronDown, Zap } from 'lucide-react';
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
import { notifyResellersOfServicePriceChange } from '@/lib/resellerPriceChangeNotice';
import { ProviderSubmissionsPanel } from './ProviderSubmissionsPanel';
import { fetchPromoRegularPrices } from '@/lib/servicePricePromotions';
import { defaultServiceTerms, fetchServiceTermsMap } from '@/lib/serviceTerms';
import { refetchServices } from '@/lib/shop/servicesStore';
import { resolveServiceCategory } from '@/lib/serviceCategory';
import { ScrollText } from 'lucide-react';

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
  terms: null,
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
  const [automaticDeliveryAvailable, setAutomaticDeliveryAvailable] = useState(false);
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
    const [promoRegularById, { data: deliveryRows, error: deliveryError }] = await Promise.all([
      fetchPromoRegularPrices(),
      supabase.from('services').select('id, automatic_delivery'),
    ]);
    setAutomaticDeliveryAvailable(!deliveryError);
    const automaticById = new Map((deliveryRows ?? []).map((row) => [row.id, row.automatic_delivery]));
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
        automatic_delivery: automaticById.get(service.id),
      })),
    );
    setLoading(false);
  };

  // Términos y condiciones de cada servicio (services.terms). Se leen y se
  // guardan aparte del resto del formulario: si el SQL todavía no se corrió,
  // el inventario sigue funcionando igual.
  const [termsById, setTermsById] = useState<Record<string, string | null>>({});
  const [termsAvailable, setTermsAvailable] = useState(true);
  const [termsDraft, setTermsDraft] = useState('');
  const [termsForGroup, setTermsForGroup] = useState(true);
  const fetchTerms = async () => {
    const { map, available } = await fetchServiceTermsMap();
    setTermsById(map);
    setTermsAvailable(available);
  };

  useEffect(() => {
    fetchCategories();
    fetchServices();
    void fetchTerms();
  }, []);

  useRealtimeRefresh('admin-inventory', ['services', 'categories', 'service_durations', 'combo_items'], () => {
    void fetchCategories();
    void fetchServices();
    void fetchTerms();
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
        category: resolveServiceCategory(editing.category, categories),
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
        ...(automaticDeliveryAvailable && editing.automatic_delivery !== undefined
          ? { automatic_delivery: editing.automatic_delivery }
          : {}),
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
        const newTerms = termsAvailable ? { terms: termsDraft.trim() || null } : {};
        let { error } = await supabase.from('services').insert({ ...fullPayload, ...newTerms });
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').insert({ ...payloadWithRenewable, ...newTerms }));
        }
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('services').insert({ ...basePayload, ...newTerms }));
        }
        if (error) throw error;
      }
      if (editing.id && previousService && basePriceChanged) {
        await notifyResellersOfServicePriceChange(editing.id, Number(previousService.price), Number(editing.price));
      }
      if (editing.id && termsAvailable) {
        const nextTerms = termsDraft.trim() || null;
        // Solo si se cambió el texto: guardar otro dato del servicio (precio,
        // nombre...) no debe tocar los términos de sus variantes.
        if (nextTerms !== (termsById[editing.id] ?? null)) {
          let termsQuery = supabase.from('services').update({ terms: nextTerms } as never);
          termsQuery = termsForGroup && editing.group_name
            ? termsQuery.eq('group_name', editing.group_name)
            : termsQuery.eq('id', editing.id);
          const { error: termsError } = await termsQuery;
          if (termsError) toast.error('Servicio guardado, pero no se pudieron guardar sus términos');
        }
      }
      toast.success('Servicio guardado');
      setEditing(null);
      void Promise.all([refetchServices('full'), refetchServices('public')]);
      fetchServices();
      void fetchTerms();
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

  const categoryLabel = useCallback((value: string) => {
    if (value === 'gaming_subscription') return 'Gaming';
    const name = resolveServiceCategory(value, categories);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Sin categoría';
  }, [categories]);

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
      [service.name, service.group_name, categoryLabel(service.category), service.account_type, service.tier_name, service.plan_type]
        .some((v) => (v || '').toLowerCase().includes(query)),
    );
  }, [searchQuery, services, invFilter, outOfStockIds, categoryLabel]);

  // Planes agrupados por producto (group_name o, si no tiene, su nombre),
  // en el orden del catálogo.
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; plans: Service[]; order: number }>();
    filteredServices.forEach((service) => {
      const name = service.group_name || service.name;
      const key = JSON.stringify([categoryLabel(service.category), name.toLowerCase()]);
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
  }, [filteredServices, categoryLabel]);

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
  }, [services, categoryLabel, outOfStockIds]);


  const isComboCategory = useMemo(() => {
    if (!editing) return false;
    return resolveServiceCategory(editing.category, categories).toLowerCase() === 'combos';
  }, [categories, editing]);

  const inputClass = "w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors";

  // Opciones avanzadas del drawer (variantes, estilo, checkout): solo visual.
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  useEffect(() => {
    setTermsDraft(editing?.id ? termsById[editing.id] ?? '' : '');
    setTermsForGroup(true);
    // Solo al cambiar de servicio abierto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  const chipClass = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
  const segmentClass = (selected: boolean, tone: 'green' | 'blue' = 'blue') =>
    `h-9 min-w-0 truncate rounded-[10px] border px-1 text-[12.5px] font-semibold transition ${
      selected
        ? tone === 'green'
          ? 'border-emerald-400/45 bg-emerald-400/[0.1] text-emerald-400'
          : 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]'
        : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
    }`;

  /** Fila con interruptor (label + pista corta + switch a la derecha). */
  const switchRow = (label: string, hint: string, checked: boolean, onToggle: () => void, tone: 'blue' | 'green' = 'blue') => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="full flex w-full min-w-0 items-center gap-3 rounded-xl border border-[#1c2230] px-3 py-2.5 text-left transition hover:bg-white/[0.03]"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-white">{label}</span>
        <span className="block text-xs text-[#647086]">{hint}</span>
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? (tone === 'green' ? 'bg-emerald-500' : 'bg-[#2563eb]') : 'bg-[#283042]'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );

  const renderEditDrawer = () => {
    const isPromo = editing?.promo_regular_price != null;
    const editingStyle = getServiceStyles(editing?.name || '', editing?.color, isComboCategory ? editing?.secondary_color : null);
    const imageScale = editing?.image_scale ?? 100;
    const editingInitials = (editing?.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
    const currentPlan = editing?.plan_type || '1 Mes';
    const currentCategory = resolveServiceCategory(editing?.category ?? emptyService.category, categories);
    const planIsListed = PLAN_DURATION_OPTIONS.some((option) => option.label === currentPlan);
    const colorPreview = isComboCategory
      ? `linear-gradient(135deg, ${editing?.color || DEFAULT_COLOR}, ${editing?.secondary_color || DEFAULT_SECONDARY_COLOR})`
      : (editing?.color || DEFAULT_COLOR);
    const advancedCount = [
      editing?.group_name, editing?.account_type, editing?.tier_name, editing?.plan_badge,
      editing?.screen_count != null ? 'x' : null, editing?.quality_label, editing?.badge, editing?.color,
      editing?.requires_email ? 'x' : null, editing?.requires_password ? 'x' : null, editing?.is_renewable === false ? 'x' : null,
    ].filter(Boolean).length;

    const drawerTitle = editing?.id ? (
      <div className="flex items-center gap-3">
        <span
          className="grid h-[46px] w-[46px] shrink-0 place-items-center overflow-hidden rounded-[13px] border font-display text-[13px] font-bold"
          style={{ background: editingStyle.background, borderColor: editingStyle.border, color: editingStyle.accent }}
        >
          {editing.image_url ? (
            <ServiceLogo src={editing.image_url} alt="" accent={editingStyle.accent} scalePercent={imageScale} className="max-h-[66%] max-w-[66%] object-contain" />
          ) : (
            editingInitials
          )}
        </span>
        <div className="min-w-0">
          <div className="truncate">{editing.name || 'Sin nombre'}</div>
          <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">
            {[categoryLabel(editing.category), editing.group_name && editing.group_name !== editing.name ? editing.group_name : null].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
    ) : 'Nuevo servicio';

    const drawerContext = editing?.id ? (
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className={`${chipClass} border-[#283042] font-semibold text-white`}>${Number(editing.price || 0).toFixed(2)}</span>
        <span className={`${chipClass} border-[#283042] text-[#cbd5e1]`}>{currentPlan}</span>
        <span className={`${chipClass} font-semibold ${editing.is_available ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-400' : 'border-[#283042] text-[#98a1b3]'}`}>
          ● {editing.is_available ? 'Visible' : 'Oculto'}
        </span>
        {isPromo && (
          <span className={`${chipClass} border-amber-400/30 bg-amber-400/[0.07] text-amber-300`}>En promoción</span>
        )}
        {editing.is_upcoming && (
          <span className={`${chipClass} border-amber-400/30 bg-amber-400/[0.07] text-amber-300`}>Próximamente</span>
        )}
        {editing.id && outOfStockIds.has(editing.id) && (
          <span className={`${chipClass} border-red-400/30 bg-red-400/[0.07] text-red-300`}>Agotado</span>
        )}
      </div>
    ) : 'Completa nombre, precio y plan.';

    return (
    <AdminDrawer
      open={!!editing}
      onOpenChange={(next) => { if (!next) setEditing(null); }}
      title={drawerTitle}
      context={drawerContext}
      footer={
        <>
          <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
          <button type="button" onClick={() => setEditing(null)} className="admin-btn">Cancelar</button>
        </>
      }
    >
      <DrawerSection icon={Tag} title="Plan y precio">
        <DrawerField label="Nombre" full>
          <input
            value={editing?.name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, name: e.target.value } : null)}
            className={inputClass}
            placeholder="Ej: Netflix 1 pantalla"
          />
        </DrawerField>
        <DrawerField label="Precio (USD)">
          <input
            type="number"
            step="0.01"
            value={editing?.price ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, price: parseFloat(e.target.value) || 0 } : null)}
            disabled={isPromo}
            className={inputClass}
          />
        </DrawerField>
        <DrawerField label="Categoría">
          <select
            aria-label="Categoría"
            value={currentCategory}
            disabled={categoriesLoading}
            onChange={e => setEditing(prev => prev ? { ...prev, category: e.target.value } : null)}
            className={inputClass}
          >
            {!categories.some((item) => item.name === currentCategory) && (
              <option value={currentCategory}>{categoryLabel(currentCategory)}</option>
            )}
            {categories.map((categoryItem) => (
              <option key={categoryItem.id} value={categoryItem.name}>
                {categoryItem.name}
              </option>
            ))}
          </select>
          {categoriesLoading && (
            <p className="mt-1 text-xs text-[#647086]">Cargando categorías...</p>
          )}
        </DrawerField>
        {isPromo && (
          <div className="full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            En promoción: el precio no se puede cambiar. Vuelve solo a ${editing?.promo_regular_price?.toFixed(2)} al terminar; para cambiarlo antes, cancela la promoción en Promociones.
          </div>
        )}
        <div className="full">
          <label>Duración del plan</label>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1.5">
            {PLAN_DURATION_OPTIONS.map(option => (
              <button
                key={option.days}
                type="button"
                onClick={() => setEditing(prev => prev ? { ...prev, plan_type: option.label } : null)}
                aria-pressed={currentPlan === option.label}
                className={segmentClass(currentPlan === option.label)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-[#647086]">
            {planIsListed ? 'Define la vigencia; el precio es manual.' : `Plan actual: ${currentPlan} (elige una duración para cambiarlo).`}
          </p>
        </div>
        <div className="full">
          <label>En la tienda</label>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(prev => prev ? { ...prev, is_available: true } : null)}
              aria-pressed={Boolean(editing?.is_available)}
              className={segmentClass(Boolean(editing?.is_available), 'green')}
            >
              Visible
            </button>
            <button
              type="button"
              onClick={() => setEditing(prev => prev ? { ...prev, is_available: false } : null)}
              aria-pressed={!editing?.is_available}
              className={segmentClass(!editing?.is_available)}
            >
              Oculto
            </button>
          </div>
        </div>
      </DrawerSection>

      <DrawerSection icon={Image} title="Imagen y descripción">
        <DrawerField label="URL de imagen" full>
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[11px] border font-display text-[11px] font-bold"
              style={{ background: editingStyle.background, borderColor: editingStyle.border, color: editingStyle.accent }}
            >
              {editing?.image_url ? (
                <ServiceLogo src={editing.image_url} alt="" accent={editingStyle.accent} scalePercent={imageScale} className="max-h-[66%] max-w-[66%] object-contain" />
              ) : (
                editingInitials
              )}
            </span>
            <input
              value={editing?.image_url ?? ''}
              onChange={e => setEditing(prev => prev ? { ...prev, image_url: e.target.value } : null)}
              className={`${inputClass} min-w-0 flex-1`}
              placeholder="https://..."
            />
          </div>
        </DrawerField>
        <DrawerField label="Descripción" full>
          <textarea
            value={editing?.description ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, description: e.target.value } : null)}
            rows={2}
            className={`${inputClass} resize-none`}
          />
        </DrawerField>
        <DrawerField label="Orden en el catálogo" full>
          <input
            type="number"
            step="0.1"
            value={editing?.sort_order ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, sort_order: parseFloat(e.target.value) || 0 } : null)}
            className={inputClass}
            placeholder="0.1 = después del 0, antes del 1"
          />
          <p className="mt-1 text-xs text-[#647086]">Menor número = primero. Usa decimales (0.1) para meterlo entre dos.</p>
        </DrawerField>
      </DrawerSection>

      <DrawerSection icon={ScrollText} title="Términos y condiciones" aside="Mensaje y web">
        {!termsAvailable ? (
          <p className="full text-xs text-amber-300">Falta correr el SQL 20261123000000_service_terms.sql para guardar términos por servicio.</p>
        ) : !editing?.id ? (
          <p className="full text-xs text-[#647086]">Guarda el servicio primero; luego podrás escribir sus términos.</p>
        ) : (
          <>
            <DrawerField label="" full>
              <textarea
                value={termsDraft}
                onChange={(e) => setTermsDraft(e.target.value)}
                rows={5}
                placeholder={defaultServiceTerms(editing?.name || '', editing?.account_type)}
                className={`${inputClass} min-h-[110px] resize-y`}
              />
              <p className="mt-1 text-xs text-[#647086]">
                Se envían en el mensaje de credenciales y se muestran antes de pagar. Vacío = el texto de ejemplo de arriba.
              </p>
            </DrawerField>
            {editing?.group_name && (
              <label className="full flex items-center gap-2 text-[12.5px] text-[#cbd5e1]">
                <input type="checkbox" checked={termsForGroup} onChange={(e) => setTermsForGroup(e.target.checked)} />
                Usar en todas las variantes de «{editing.group_name}»
              </label>
            )}
          </>
        )}
      </DrawerSection>

      <DrawerSection icon={Zap} title="Entrega">
        {automaticDeliveryAvailable ? switchRow(
          'Entrega automática',
          'Entrega los perfiles disponibles de Stock cuando se confirma el pago.',
          Boolean(editing?.automatic_delivery),
          () => setEditing((prev) => prev ? { ...prev, automatic_delivery: !prev.automatic_delivery } : null),
          'green',
        ) : <p className="full text-xs text-muted-foreground">No se pudo cargar la configuración de entrega automática.</p>}
      </DrawerSection>

      {isComboCategory && (
        <DrawerSection icon={Boxes} title="Combo">
          {/* "Destacado" y "Próximamente" alimentaban la sección de combos de
              la home, que ya no existe. Solo queda la forma de quitar la
              marca de "Próximamente" a un combo que la tenga de antes, porque
              mientras la tenga no se muestra ni se puede comprar. */}
          {editing?.is_upcoming && (
            <div className="full flex min-w-0 items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
              <p className="min-w-0 flex-1 text-xs text-amber-300">
                Marcado como "Próximamente": no se muestra ni se puede comprar. Quítalo, guarda y hazlo visible.
              </p>
              <button
                type="button"
                onClick={() => setEditing(prev => (prev ? { ...prev, is_upcoming: false } : null))}
                className="h-8 shrink-0 rounded-[10px] border border-amber-400/40 px-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
              >
                Quitar de "Próximamente"
              </button>
            </div>
          )}
          <DrawerField label="Servicios del combo" full>
            <ComboServiceManager
              comboServiceId={editing?.id}
              isCombo={isComboCategory}
              services={services}
            />
          </DrawerField>
        </DrawerSection>
      )}

      <button
        type="button"
        onClick={() => setShowMoreOptions((v) => !v)}
        aria-expanded={showMoreOptions}
        className="inline-flex items-center gap-1 self-start text-xs font-semibold text-[#5aaeff] hover:underline"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMoreOptions ? 'rotate-180' : ''}`} />
        {showMoreOptions ? 'Menos opciones' : 'Más opciones'}
        <span className="font-medium text-[#647086]">
          (variantes, estilo, checkout{advancedCount > 0 ? ` · ${advancedCount} en uso` : ''})
        </span>
      </button>

      {showMoreOptions && (
        <>
          <DrawerSection icon={Layers} title="Variantes" aside="Opcional">
            <DrawerField label="Grupo" full>
              <input
                value={editing?.group_name ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, group_name: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Ej: Netflix (vacío si no agrupa)"
              />
              <p className="mt-1 text-xs text-[#647086]">Mismo grupo = se muestran como variantes de un producto.</p>
            </DrawerField>
            <DrawerField label="Tipo de cuenta">
              <input
                value={editing?.account_type ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, account_type: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Ej: Perfil extra"
              />
            </DrawerField>
            <DrawerField label="Nivel de plan">
              <input
                value={editing?.tier_name ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, tier_name: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Ej: Premium"
              />
            </DrawerField>
            <p className="full -mt-1 text-xs text-[#647086]">
              Tipo de cuenta: para tarjetas plegables con varios tipos. Nivel: si el precio varía por nivel y no por duración.
            </p>
            <DrawerField label="Etiqueta del plan">
              <input
                value={editing?.plan_badge ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, plan_badge: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Ej: Más elegido"
              />
            </DrawerField>
            <DrawerField label="Pantallas">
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
                placeholder="Vacío = no mostrar"
              />
            </DrawerField>
            <DrawerField label="Calidad" full>
              <input
                value={editing?.quality_label ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, quality_label: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Ej: Full HD, 4K + HDR (vacío = no mostrar)"
              />
            </DrawerField>
          </DrawerSection>

          <DrawerSection icon={Palette} title="Estilo en la tienda">
            <DrawerField label="Insignia">
              <input
                value={editing?.badge ?? ''}
                onChange={e => setEditing(prev => prev ? { ...prev, badge: e.target.value || null } : null)}
                className={inputClass}
                placeholder="Popular, Nuevo..."
              />
            </DrawerField>
            <div className={isComboCategory ? 'full' : ''}>
              <label>{isComboCategory ? 'Colores del combo' : 'Color'}</label>
              <div className="flex min-w-0 items-center gap-2">
                <input
                  type="color"
                  aria-label={isComboCategory ? 'Color 1' : 'Color'}
                  value={editing?.color || DEFAULT_COLOR}
                  onChange={e => setEditing(prev => prev ? { ...prev, color: e.target.value } : null)}
                  className="w-14 shrink-0"
                />
                {isComboCategory && (
                  <input
                    type="color"
                    aria-label="Color 2 (combo)"
                    value={editing?.secondary_color || DEFAULT_SECONDARY_COLOR}
                    onChange={e => setEditing(prev => prev ? { ...prev, secondary_color: e.target.value } : null)}
                    className="w-14 shrink-0"
                  />
                )}
                <span
                  className="h-10 min-w-0 flex-1 rounded-[11px] border border-[#283042]"
                  style={{ background: colorPreview }}
                  aria-label="Vista previa del color"
                />
              </div>
            </div>
            <p className="full -mt-1 text-xs text-[#647086]">
              {isComboCategory
                ? 'Los dos colores se combinan en degradado.'
                : 'Sin color elegido se usa el estilo automático por nombre.'}
            </p>
            <DrawerField label={`Escala de imagen · ${imageScale}%`} full>
              <div
                className="mb-3 flex items-center justify-center overflow-hidden rounded-[11px] border border-[#283042]"
                style={{
                  background: editingStyle.background,
                  // La misma altura base que la tarjeta del catálogo (104px) y
                  // caja que crece con la escala para no recortar la vista previa.
                  height: Math.max(112, Math.round((104 * imageScale) / 100) + 24),
                }}
              >
                {editing?.image_url ? (
                  <ServiceLogo
                    src={editing.image_url}
                    alt="Vista previa de la imagen"
                    accent={editingStyle.accent}
                    scalePercent={imageScale}
                    className="h-auto w-auto max-h-[104px] max-w-[76%] object-contain"
                  />
                ) : <span className="text-xs text-muted-foreground">Añade una URL de imagen para ver la escala.</span>}
              </div>
              <div className="px-1 pt-1">
                <Slider
                  aria-label="Escala de imagen"
                  value={[imageScale]}
                  onValueChange={([value]) => setEditing(prev => prev ? { ...prev, image_scale: value } : null)}
                  min={50}
                  max={250}
                  step={5}
                  className="w-full"
                />
                <div className="mt-1.5 flex justify-between text-xs text-[#647086]">
                  <span>50%</span>
                  <span>250%</span>
                </div>
              </div>
              <p className="mt-2 text-xs text-[#647086]">Guarda para aplicar el tamaño en el catálogo.</p>
            </DrawerField>
          </DrawerSection>

          <DrawerSection icon={ShoppingCart} title="Checkout">
            {switchRow(
              'Pedir correo al cliente',
              'Para entregas por invitación a su correo (Cuenta completa, Canva...).',
              Boolean(editing?.requires_email),
              () => setEditing(prev => prev ? { ...prev, requires_email: !prev.requires_email } : null),
            )}
            {switchRow(
              'Pedir contraseña al cliente',
              'Si necesitas que defina su propia contraseña. Se guarda cifrada.',
              Boolean(editing?.requires_password),
              () => setEditing(prev => prev ? { ...prev, requires_password: !prev.requires_password } : null),
            )}
            {switchRow(
              'Renovable',
              editing?.is_renewable === false
                ? 'No renovable: el cliente confirma que al vencer no podrá renovarlo.'
                : 'El cliente puede renovarlo al vencer.',
              editing?.is_renewable !== false,
              () => setEditing(prev => prev ? { ...prev, is_renewable: !(prev.is_renewable ?? true) } : null),
              'green',
            )}
          </DrawerSection>
        </>
      )}
    </AdminDrawer>
    );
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

      {/* Lo que mandan los proveedores desde su enlace: al aprobarlo se crea
          o se cambia aquí (ver ProviderSubmissionsPanel). */}
      <ProviderSubmissionsPanel onApplied={fetchServices} />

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
                      <ServiceLogo src={first.image_url} alt="" accent={styles.accent} scalePercent={first.image_scale} className="max-h-[66%] max-w-[66%] object-contain" />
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
                  <span className="max-w-[35%] truncate rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#98a1b3]" title={categoryLabel(first.category)}>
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

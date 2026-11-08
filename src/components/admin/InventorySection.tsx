import { useState, useEffect, useMemo } from 'react';
import { Plus, Pencil, Trash2, Loader2, Eye, EyeOff, Search, Tag, Image, Layers, Boxes } from 'lucide-react';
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
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 8;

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

  const filteredServices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return services;
    return services.filter((service) =>
      service.name.toLowerCase().includes(query) ||
      service.category.toLowerCase().includes(query)
    );
  }, [searchQuery, services]);

  const totalPages = Math.max(1, Math.ceil(filteredServices.length / ITEMS_PER_PAGE));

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

  const currentPage = Math.min(page, totalPages);
  const paginatedServices = filteredServices.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  useEffect(() => {
    setPage((prevPage) => Math.min(prevPage, totalPages));
  }, [totalPages]);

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
    <div className="relative">
      {renderEditDrawer()}

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Inventario ({services.length})</h2>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ ...emptyService })}
          className="inline-flex w-full max-w-[220px] items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors md:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Nuevo servicio</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_auto] mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar servicio o tipo..."
            className="w-full pl-10 pr-4 py-3 rounded-xl bg-secondary/80 border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground justify-end">
          <span className="hidden sm:inline">Mostrando:</span>
          <span className="font-semibold text-foreground">{filteredServices.length}</span>
          <span>resultados</span>
        </div>
      </div>

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th> </th>
              <th>Servicio</th>
              <th>Tipo</th>
              <th>Duración</th>
              <th className="text-right">Precio</th>
              <th className="text-center">Visible</th>
              <th className="text-center">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {paginatedServices.map((service) => {
              const logo = getServiceLogo(service);
              return (
                <tr key={service.id} className={service.is_available ? '' : 'opacity-60'}>
                  <td data-l="">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-[5px] text-sm font-semibold text-white"
                      style={{ background: logo.background }}
                    >
                      {logo.label}
                    </div>
                  </td>
                  <td data-l="Servicio" className="tname">{service.name}</td>
                  <td data-l="Tipo">
                    <span className="inline-flex rounded-full border border-border bg-secondary/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {service.category}
                    </span>
                  </td>
                  <td data-l="Duración">{service.plan_type}</td>
                  <td data-l="Precio" className="text-right tnum" style={{ color: 'var(--admin-blue)', fontWeight: 600 }}>${service.price.toFixed(2)}{service.promo_regular_price != null && <span className="ml-1 text-xs text-amber-300" title={`Precio regular $${service.promo_regular_price.toFixed(2)}`}>promo</span>}</td>
                  <td data-l="Visible" className="text-center">
                    <button
                      type="button"
                      onClick={() => toggleAvailability(service)}
                      className={`p-2 rounded-lg transition-colors ${
                        service.is_available
                          ? 'text-emerald-400 hover:bg-emerald-500/10'
                          : 'text-red-400 hover:bg-red-500/10'
                      }`}
                      title={service.is_available ? 'Ocultar servicio' : 'Mostrar servicio'}
                    >
                      {service.is_available ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                  </td>
                  <td data-l="">
                    <div className="acts">
                      <button type="button" onClick={() => setEditing(service)} className="icon-btn" title="Editar">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete(service.id)} className="icon-btn danger" title="Eliminar">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {paginatedServices.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-sm text-muted-foreground">
                  No se encontraron servicios.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-muted-foreground">
          Página {currentPage} de {totalPages}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={currentPage === 1}
            className="rounded-xl border border-border bg-secondary/80 px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50 hover:bg-secondary transition-colors"
          >
            Anterior
          </button>
          <button
            type="button"
            onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
            disabled={currentPage === totalPages}
            className="rounded-xl border border-border bg-secondary/80 px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50 hover:bg-secondary transition-colors"
          >
            Siguiente
          </button>
        </div>
      </div>
    </div>
  );
}

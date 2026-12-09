import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Gamepad2, ChevronDown, Search, Image, IdCard } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { MetricTile } from './MetricTile';
import { Slider } from '@/components/ui/slider';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { FilterChip } from './FilterChip';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { computeBasePriceChanges, sendResellerPriceChangePush } from '@/lib/resellerPriceChangeNotice';
import { getServiceStyles, priceGlowStyle } from '@/lib/serviceStyles';
import ServiceLogo from '@/components/shop/ServiceLogo';

type GamingProduct = Tables<'gaming_products'>;

const emptyProduct: Omit<GamingProduct, 'id' | 'created_at' | 'updated_at' | 'owner_id'> = {
  game_name: '',
  package_name: '',
  denomination_amount: null,
  price: 0,
  category: 'topup',
  requires_player_id: true,
  player_id_label: 'Player ID',
  requires_server_id: false,
  server_id_label: 'ID de Servidor',
  requires_email: false,
  image_url: null,
  image_scale: 100,
  badge: null,
  sort_order: 0,
  is_available: true,
  is_featured: false,
  color: null,
  secondary_color: null,
};

const DEFAULT_COLOR = '#1a6fff';
const DEFAULT_SECONDARY_COLOR = '#0d9488';

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors disabled:opacity-40';

const formatPrice = (value: number) => `$${Number(value).toFixed(2)}`;

const hasPriceLoaded = (product: Pick<GamingProduct, 'price'>) =>
  product.price !== null && product.price !== undefined && Number(product.price) > 0;

const getGroupCategory = (items: GamingProduct[]) => (items[0]?.category === 'gift_card' ? 'gift_card' : 'topup');

const CATEGORY_TABS: { value: 'all' | 'topup' | 'gift_card'; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'topup', label: 'Recargas Gaming' },
  { value: 'gift_card', label: 'Gift Card' },
];

const chipClass = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';

const segmentClass = (selected: boolean, tone: 'green' | 'blue' = 'blue') =>
  `h-9 min-w-0 truncate rounded-[10px] border px-1 text-[12.5px] font-semibold transition ${
    selected
      ? tone === 'green'
        ? 'border-emerald-400/45 bg-emerald-400/[0.1] text-emerald-400'
        : 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]'
      : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
  }`;

const gameInitials = (name: string) =>
  (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || 'G';

/** Fila con interruptor (label + pista corta + switch a la derecha). */
const switchRow = (label: string, hint: string, checked: boolean, onToggle: () => void) => (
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
    <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-[#2563eb]' : 'bg-[#283042]'}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  </button>
);

export function GamingInventorySection() {
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [editing, setEditing] = useState<GamingProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'topup' | 'gift_card'>('all');
  const [expandedGames, setExpandedGames] = useState<Set<string>>(new Set());
  // Opciones avanzadas del drawer (insignia, color, tamaño): solo visual.
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const fetchProducts = async () => {
    const { data, error } = await supabase
      .from('gaming_products')
      .select('*')
      .order('game_name', { ascending: true })
      .order('sort_order', { ascending: true });

    if (error) {
      toast.error('Error cargando catálogo gaming');
      setProducts([]);
      return;
    }

    setProducts((data as GamingProduct[]) || []);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchProducts();
      setLoading(false);
    };
    void load();
  }, []);

  useRealtimeRefresh('admin-gaming-inventory', ['gaming_products'], () => {
    void fetchProducts();
  });

  const grouped = useMemo(() => {
    const map = new Map<string, GamingProduct[]>();
    products.forEach((p) => {
      const list = map.get(p.game_name) || [];
      list.push(p);
      map.set(p.game_name, list);
    });
    return Array.from(map.entries());
  }, [products]);

  const missingPriceCount = useMemo(
    () => products.filter((p) => !hasPriceLoaded(p)).length,
    [products]
  );
  const visibleCount = useMemo(() => products.filter((p) => p.is_available).length, [products]);

  const groupedByCategory = useMemo(
    () => (categoryFilter === 'all' ? grouped : grouped.filter(([, items]) => getGroupCategory(items) === categoryFilter)),
    [grouped, categoryFilter]
  );

  const topupGamesCount = useMemo(() => grouped.filter(([, items]) => getGroupCategory(items) === 'topup').length, [grouped]);
  const giftCardGamesCount = useMemo(() => grouped.filter(([, items]) => getGroupCategory(items) === 'gift_card').length, [grouped]);

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return groupedByCategory;
    return groupedByCategory
      .map(([gameName, items]) => {
        if (gameName.toLowerCase().includes(query)) return [gameName, items] as const;
        const matches = items.filter((i) => i.package_name.toLowerCase().includes(query));
        return matches.length > 0 ? ([gameName, matches] as const) : null;
      })
      .filter((entry): entry is [string, GamingProduct[]] => entry !== null);
  }, [groupedByCategory, search]);

  const toggleExpanded = (gameName: string) => {
    setExpandedGames((prev) => {
      const next = new Set(prev);
      if (next.has(gameName)) next.delete(gameName);
      else next.add(gameName);
      return next;
    });
  };

  const startCreate = () => {
    setEditing({ ...emptyProduct } as GamingProduct);
  };

  const handleCancel = () => setEditing(null);

  const handleSave = async () => {
    if (!editing) return;
    const isGiftCard = editing.category === 'gift_card';
    if (!editing.game_name.trim() || !editing.package_name.trim()) {
      toast.error('Juego y paquete son obligatorios');
      return;
    }
    // Las gift cards no necesitan pedirle nada al cliente: se identifican
    // por su cuenta y reciben los datos por WhatsApp al momento de la entrega.
    if (!isGiftCard && !editing.requires_player_id && !editing.requires_server_id && !editing.requires_email) {
      toast.error('Selecciona al menos un dato para pedirle al cliente');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        game_name: editing.game_name.trim(),
        package_name: editing.package_name.trim(),
        denomination_amount: editing.denomination_amount,
        price: editing.price ?? 0,
        requires_player_id: editing.requires_player_id ?? true,
        player_id_label: editing.player_id_label?.trim() || 'Player ID',
        requires_server_id: editing.requires_server_id ?? false,
        server_id_label: editing.server_id_label?.trim() || 'ID de Servidor',
        requires_email: editing.requires_email ?? false,
        image_url: editing.image_url,
        image_scale: editing.image_scale ?? 100,
        badge: editing.badge,
        sort_order: editing.sort_order ?? 0,
        is_available: editing.is_available ?? true,
        is_featured: editing.is_featured ?? false,
      };
      const payloadWithCategory = { ...payload, category: editing.category === 'gift_card' ? 'gift_card' : 'topup' };
      // Color de la tarjeta: es por juego (la tienda agrupa por game_name),
      // así que también se replica en las demás denominaciones más abajo.
      const colorPayload = {
        color: editing.color || null,
        secondary_color: editing.color ? (editing.secondary_color || null) : null,
      };
      const payloadWithColor = { ...payloadWithCategory, ...colorPayload };
      const previousProduct = editing.id ? products.find((product) => product.id === editing.id) : undefined;
      const basePriceChanged = Boolean(previousProduct && Number(previousProduct.price) !== Number(editing.price));

      let savedId: string | null = editing.id ?? null;
      if (editing.id) {
        let { error } = await supabase.from('gaming_products').update(payloadWithColor).eq('id', editing.id);
        // `color`/`secondary_color` y `category` pueden no existir todavía si
        // sus migraciones no se corrieron a mano — se reintenta sin ellas (la
        // más nueva primero) para no bloquear la edición del resto del producto.
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('gaming_products').update(payloadWithCategory).eq('id', editing.id));
        }
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ error } = await supabase.from('gaming_products').update(payload).eq('id', editing.id));
        }
        if (error) throw error;
      } else {
        let { data: inserted, error } = await supabase.from('gaming_products').insert(payloadWithColor).select('id').maybeSingle();
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ data: inserted, error } = await supabase.from('gaming_products').insert(payloadWithCategory).select('id').maybeSingle());
        }
        if (error && isSchemaCacheMissingColumnError(error)) {
          ({ data: inserted, error } = await supabase.from('gaming_products').insert(payload).select('id').maybeSingle());
        }
        if (error) throw error;
        savedId = inserted?.id ?? null;
      }

      // Los "datos requeridos", la categoría y el color de la tarjeta
      // normalmente son iguales para todas las denominaciones de un mismo
      // juego — se replican en las demás para no repetir la edición en cada una.
      const siblingsPayload = {
        requires_player_id: payload.requires_player_id,
        player_id_label: payload.player_id_label,
        requires_server_id: payload.requires_server_id,
        server_id_label: payload.server_id_label,
        requires_email: payload.requires_email,
      };
      const siblingsPayloadWithCategory = { ...siblingsPayload, category: payloadWithCategory.category };
      const siblingsPayloadWithColor = { ...siblingsPayloadWithCategory, ...colorPayload };
      let siblingsQuery = supabase.from('gaming_products').update(siblingsPayloadWithColor).eq('game_name', payload.game_name);
      if (savedId) siblingsQuery = siblingsQuery.neq('id', savedId);
      let { error: syncError } = await siblingsQuery;
      if (syncError && isSchemaCacheMissingColumnError(syncError)) {
        let withoutColorQuery = supabase.from('gaming_products').update(siblingsPayloadWithCategory).eq('game_name', payload.game_name);
        if (savedId) withoutColorQuery = withoutColorQuery.neq('id', savedId);
        ({ error: syncError } = await withoutColorQuery);
      }
      if (syncError && isSchemaCacheMissingColumnError(syncError)) {
        let fallbackQuery = supabase.from('gaming_products').update(siblingsPayload).eq('game_name', payload.game_name);
        if (savedId) fallbackQuery = fallbackQuery.neq('id', savedId);
        ({ error: syncError } = await fallbackQuery);
      }
      if (syncError) {
        console.warn('[GamingInventorySection] No se pudo sincronizar con las demás denominaciones del juego:', syncError);
      }

      if (savedId && previousProduct && basePriceChanged) {
        const [rolesResult, defaultsResult, overridesResult] = await Promise.all([
          supabase.from('user_roles').select('user_id').eq('role', 'reseller' as any),
          supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent').eq('gaming_product_id', savedId).maybeSingle(),
          supabase.from('gaming_reseller_prices').select('reseller_id, gaming_product_id, custom_price, discount_percent').eq('gaming_product_id', savedId),
        ]);
        if (rolesResult.error || defaultsResult.error || overridesResult.error) {
          console.error('[GamingInventorySection] No se pudo calcular el aviso reseller', rolesResult.error || defaultsResult.error || overridesResult.error);
          toast.error('Producto guardado, pero no se pudo preparar el aviso a los resellers');
        } else {
          const changes = computeBasePriceChanges({
            productId: savedId,
            previousBasePrice: Number(previousProduct.price),
            nextBasePrice: Number(editing.price),
            resellerIds: (rolesResult.data ?? []).map((row) => row.user_id),
            defaultPrice: defaultsResult.data ? { product_id: defaultsResult.data.gaming_product_id, custom_price: defaultsResult.data.custom_price, discount_percent: defaultsResult.data.discount_percent } : undefined,
            resellerPrices: (overridesResult.data ?? []).map((row) => ({ reseller_id: row.reseller_id, product_id: row.gaming_product_id, custom_price: row.custom_price, discount_percent: row.discount_percent })),
          });
          await sendResellerPriceChangePush('gaming', changes);
        }
      }

      const siblingCount = products.filter((p) => p.game_name === payload.game_name && p.id !== savedId).length;
      const baseMessage = editing.id ? 'Producto actualizado' : 'Producto creado';
      toast.success(
        !syncError && siblingCount > 0
          ? `${baseMessage} y sincronizado con ${siblingCount} denominaci${siblingCount === 1 ? 'ón' : 'ones'} más de ${payload.game_name}`
          : baseMessage
      );

      await fetchProducts();
      setExpandedGames((prev) => new Set(prev).add(payload.game_name));
      setEditing(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al guardar producto';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (product: GamingProduct) => {
    const confirmed = window.confirm(`¿Eliminar "${product.game_name} - ${product.package_name}"? Esta acción no se puede deshacer.`);
    if (!confirmed) return;

    const { error } = await supabase.from('gaming_products').delete().eq('id', product.id);
    if (error) {
      toast.error('No se pudo eliminar (puede estar en uso en costos o pedidos)');
      return;
    }

    toast.success('Producto eliminado');
    await fetchProducts();
  };

  const updateImageScale = async (id: string, scale: number) => {
    const { error } = await supabase.from('gaming_products').update({ image_scale: scale }).eq('id', id);
    if (error) {
      toast.error('Error al actualizar el tamaño del logo');
    }
  };

  const toggleAvailability = async (product: GamingProduct) => {
    const { error } = await supabase
      .from('gaming_products')
      .update({ is_available: !product.is_available })
      .eq('id', product.id);
    if (error) {
      toast.error('No se pudo actualizar disponibilidad');
      return;
    }
    await fetchProducts();
  };

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Catálogo Gaming</h2>
          <p className="text-sm text-muted-foreground mt-1">Administra los juegos y denominaciones de recarga disponibles en la tienda.</p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nueva denominación
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Juegos cargados" value={grouped.length} />
        <MetricTile label="Visibles en tienda" value={`${visibleCount}/${products.length}`} />
        <MetricTile
          label="Sin precio cargado"
          value={missingPriceCount}
          hint={missingPriceCount > 0 ? 'No se pueden publicar' : undefined}
          critical={missingPriceCount > 0}
          color={missingPriceCount > 0 ? 'var(--admin-amber)' : undefined}
        />
      </div>

      <AdminDrawer
        open={!!editing}
        onOpenChange={(next) => { if (!next) handleCancel(); }}
        title={editing?.id ? (() => {
          const headerStyle = getServiceStyles(editing.game_name || '', editing.color, editing.secondary_color);
          return (
            <div className="flex items-center gap-3">
              <span
                className="grid h-[46px] w-[46px] shrink-0 place-items-center overflow-hidden rounded-[13px] border font-display text-[13px] font-bold"
                style={{ background: headerStyle.background, borderColor: headerStyle.border, color: headerStyle.accent }}
              >
                {editing.image_url ? (
                  <ServiceLogo src={editing.image_url} alt="" accent={headerStyle.accent} className="max-h-[70%] max-w-[78%] object-contain" />
                ) : (
                  gameInitials(editing.game_name)
                )}
              </span>
              <div className="min-w-0">
                <div className="truncate">{editing.game_name || 'Sin juego'}</div>
                <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">{editing.package_name || 'Sin paquete'}</p>
              </div>
            </div>
          );
        })() : 'Nueva denominación'}
        context={editing?.id ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={`${chipClass} font-semibold ${hasPriceLoaded(editing) ? 'border-[#283042] text-white' : 'border-amber-400/30 bg-amber-400/[0.07] text-amber-300'}`}>
              {hasPriceLoaded(editing) ? formatPrice(Number(editing.price)) : 'Sin precio'}
            </span>
            <span className={`${chipClass} border-[#283042] text-[#cbd5e1]`}>{editing.category === 'gift_card' ? 'Gift Card' : 'Recarga'}</span>
            <span className={`${chipClass} font-semibold ${editing.is_available ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-400' : 'border-[#283042] text-[#98a1b3]'}`}>
              ● {editing.is_available ? 'Visible' : 'Oculto'}
            </span>
            {editing.badge && <span className={`${chipClass} border-[#1a8cff]/40 bg-[#1a8cff]/[0.08] text-[#5aaeff]`}>{editing.badge}</span>}
          </div>
        ) : 'Completa juego, paquete y precio.'}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={handleCancel} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <>
            <DrawerSection icon={Gamepad2} title="Producto">
              <DrawerField label="Juego">
                <input
                  value={editing.game_name}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, game_name: e.target.value } : null)}
                  className={inputClass}
                  placeholder="Ej. Free Fire"
                />
              </DrawerField>
              <DrawerField label="Paquete">
                <input
                  value={editing.package_name}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, package_name: e.target.value } : null)}
                  className={inputClass}
                  placeholder="Ej. 100 Diamantes"
                />
              </DrawerField>
              <DrawerField label="Precio (USD)">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editing.price}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, price: Math.max(0, parseFloat(e.target.value) || 0) } : null)}
                  className={inputClass}
                />
              </DrawerField>
              <DrawerField label="Orden dentro del juego">
                <input
                  type="number"
                  step="0.01"
                  value={editing.sort_order ?? 0}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, sort_order: parseFloat(e.target.value) || 0 } : null)}
                  className={inputClass}
                />
              </DrawerField>
              <div className="full">
                <label>Tipo</label>
                <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => prev ? { ...prev, category: 'topup' } : null)}
                    aria-pressed={(editing.category ?? 'topup') === 'topup'}
                    className={segmentClass((editing.category ?? 'topup') === 'topup')}
                  >
                    Recarga
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => prev ? { ...prev, category: 'gift_card' } : null)}
                    aria-pressed={editing.category === 'gift_card'}
                    className={segmentClass(editing.category === 'gift_card')}
                  >
                    Gift Card
                  </button>
                </div>
                <p className="mt-1 text-xs text-[#647086]">Las gift cards salen en su propia pestaña de la tienda.</p>
              </div>
              <div className="full">
                <label>En la tienda</label>
                <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => prev ? { ...prev, is_available: true } : null)}
                    aria-pressed={editing.is_available ?? true}
                    className={segmentClass(editing.is_available ?? true, 'green')}
                  >
                    Visible
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => prev ? { ...prev, is_available: false } : null)}
                    aria-pressed={!(editing.is_available ?? true)}
                    className={segmentClass(!(editing.is_available ?? true))}
                  >
                    Oculto
                  </button>
                </div>
              </div>
            </DrawerSection>

            <DrawerSection icon={IdCard} title="Datos del cliente" aside="Para todo el juego">
              {switchRow(
                'Player ID / UID',
                'El cliente escribe su ID de jugador.',
                editing.requires_player_id ?? true,
                () => setEditing((prev) => prev ? { ...prev, requires_player_id: !(prev.requires_player_id ?? true) } : null),
              )}
              {(editing.requires_player_id ?? true) && (
                <DrawerField label="Etiqueta del campo" full>
                  <input
                    value={editing.player_id_label}
                    onChange={(e) => setEditing((prev) => prev ? { ...prev, player_id_label: e.target.value } : null)}
                    className={inputClass}
                    placeholder="Etiqueta a mostrar"
                  />
                </DrawerField>
              )}
              {switchRow(
                'ID de servidor / zona',
                'Para juegos con servidor o zona.',
                editing.requires_server_id ?? false,
                () => setEditing((prev) => prev ? { ...prev, requires_server_id: !(prev.requires_server_id ?? false) } : null),
              )}
              {editing.requires_server_id && (
                <DrawerField label="Etiqueta del campo" full>
                  <input
                    value={editing.server_id_label}
                    onChange={(e) => setEditing((prev) => prev ? { ...prev, server_id_label: e.target.value } : null)}
                    className={inputClass}
                    placeholder="Ej. Zone ID"
                  />
                </DrawerField>
              )}
              {switchRow(
                'Correo electrónico',
                'El cliente deja su correo.',
                editing.requires_email ?? false,
                () => setEditing((prev) => prev ? { ...prev, requires_email: !(prev.requires_email ?? false) } : null),
              )}
              <p className="full text-xs text-[#647086]">
                {editing.category === 'gift_card'
                  ? editing.requires_email
                    ? 'Se le pedirá el correo antes de comprar la gift card.'
                    : 'Sin datos: se le avisa que la gift card le llega por WhatsApp.'
                  : 'Se aplica a todas las denominaciones del juego. Activa al menos uno.'}
              </p>
            </DrawerSection>

            <DrawerSection icon={Image} title="Apariencia en la tienda">
              <DrawerField label="URL del logo" full>
                <div className="flex min-w-0 items-center gap-2">
                  {(() => {
                    const tileStyle = getServiceStyles(editing.game_name || '', editing.color, editing.secondary_color);
                    return (
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[11px] border font-display text-[11px] font-bold"
                        style={{ background: tileStyle.background, borderColor: tileStyle.border, color: tileStyle.accent }}
                      >
                        {editing.image_url ? (
                          <ServiceLogo src={editing.image_url} alt="" accent={tileStyle.accent} className="max-h-[70%] max-w-[78%] object-contain" />
                        ) : (
                          gameInitials(editing.game_name)
                        )}
                      </span>
                    );
                  })()}
                  <input
                    value={editing.image_url ?? ''}
                    onChange={(e) => setEditing((prev) => prev ? { ...prev, image_url: e.target.value || null } : null)}
                    className={`${inputClass} min-w-0 flex-1`}
                    placeholder="https://..."
                  />
                </div>
                <p className="mt-1 text-xs text-[#647086]">Usa el mismo logo en todas las denominaciones de {editing.game_name || 'este juego'}.</p>
              </DrawerField>

              <div className="full">
                <button
                  type="button"
                  onClick={() => setShowMoreOptions((v) => !v)}
                  aria-expanded={showMoreOptions}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#5aaeff] hover:underline"
                >
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMoreOptions ? 'rotate-180' : ''}`} />
                  {showMoreOptions ? 'Menos opciones' : 'Más opciones'}
                  <span className="font-medium text-[#647086]">(insignia, color, tamaño del logo)</span>
                </button>
              </div>

              {showMoreOptions && (
                <>
                  <DrawerField label="Insignia" full>
                    <input
                      value={editing.badge ?? ''}
                      onChange={(e) => setEditing((prev) => prev ? { ...prev, badge: e.target.value || null } : null)}
                      className={inputClass}
                      placeholder="Ej. Popular"
                    />
                  </DrawerField>
                  <div className="full">
                    <label>Color de la tarjeta</label>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <input
                        type="color"
                        aria-label="Color de la tarjeta"
                        value={editing.color || DEFAULT_COLOR}
                        onChange={(e) => setEditing((prev) => prev ? { ...prev, color: e.target.value } : null)}
                        className="w-14 shrink-0"
                      />
                      {editing.color && editing.secondary_color && (
                        <input
                          type="color"
                          aria-label="Segundo color de la tarjeta"
                          value={editing.secondary_color}
                          onChange={(e) => setEditing((prev) => prev ? { ...prev, secondary_color: e.target.value } : null)}
                          className="w-14 shrink-0"
                        />
                      )}
                      {editing.color && (
                        <button
                          type="button"
                          aria-pressed={Boolean(editing.secondary_color)}
                          onClick={() => setEditing((prev) => prev ? { ...prev, secondary_color: prev.secondary_color ? null : DEFAULT_SECONDARY_COLOR } : null)}
                          className={`h-9 rounded-[10px] border px-2.5 text-[12.5px] font-semibold transition ${
                            editing.secondary_color
                              ? 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]'
                              : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
                          }`}
                        >
                          Degradado
                        </button>
                      )}
                      {editing.color && (
                        <button
                          type="button"
                          onClick={() => setEditing((prev) => prev ? { ...prev, color: null, secondary_color: null } : null)}
                          className="h-9 rounded-[10px] border border-[#283042] px-2.5 text-[12.5px] font-semibold text-[#cbd5e1] transition hover:bg-white/[0.05]"
                        >
                          Automático
                        </button>
                      )}
                    </div>
                    {(() => {
                      // Misma función que usa la tienda, para que la vista previa
                      // sea exactamente la tarjeta que se va a ver.
                      const preview = getServiceStyles(editing.game_name || '', editing.color, editing.secondary_color);
                      return (
                        <div
                          className="mt-2 flex min-w-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5"
                          style={{ background: preview.background, border: `1px solid ${preview.border}` }}
                        >
                          <span className="min-w-0 truncate text-[13px] font-semibold text-white">{editing.game_name || 'Vista previa'}</span>
                          <span className="shrink-0 font-display text-base font-bold" style={priceGlowStyle(preview.accent)}>
                            {formatPrice(Number(editing.price) || 0)}
                          </span>
                        </div>
                      );
                    })()}
                    <p className="mt-1 text-xs text-[#647086]">
                      {editing.color
                        ? 'Se aplica a todas las denominaciones del juego.'
                        : 'Sin color: estilo automático por nombre del juego.'}
                    </p>
                  </div>
                  <DrawerField label={`Tamaño del logo · ${editing.image_scale ?? 100}%`} full>
                    <div className="px-1 pt-1">
                      <Slider
                        value={[editing.image_scale ?? 100]}
                        onValueChange={(value) => {
                          const newScale = value[0];
                          setEditing((prev) => (prev ? { ...prev, image_scale: newScale } : null));
                          if (editing.id) {
                            void updateImageScale(editing.id, newScale);
                          }
                        }}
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
                  </DrawerField>
                </>
              )}
            </DrawerSection>
          </>
        )}
      </AdminDrawer>

      <div className="flex flex-wrap gap-2 mb-4">
        {CATEGORY_TABS.map((tab) => {
          const count = tab.value === 'all' ? grouped.length : tab.value === 'topup' ? topupGamesCount : giftCardGamesCount;
          return (
            <FilterChip key={tab.value} active={categoryFilter === tab.value} onClick={() => setCategoryFilter(tab.value)}>
              {tab.label} ({count})
            </FilterChip>
          );
        })}
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por juego o paquete..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
        />
      </div>

      <div className="space-y-3">
        {loading ? (
          <div className="p-6 text-sm text-muted-foreground">Cargando catálogo...</div>
        ) : filteredGroups.length === 0 ? (
          <div className="p-6 text-sm text-muted-foreground text-center rounded-3xl border border-border bg-secondary/30">
            {search
              ? 'Ningún juego o paquete coincide con la búsqueda.'
              : categoryFilter === 'gift_card'
                ? 'No hay gift cards configuradas aún.'
                : categoryFilter === 'topup'
                  ? 'No hay recargas configuradas aún.'
                  : 'No hay productos de recarga configurados aún.'}
          </div>
        ) : (
          filteredGroups.map(([gameName, items]) => {
            const isExpanded = expandedGames.has(gameName) || Boolean(search.trim());
            const availableCount = items.filter((i) => i.is_available).length;
            const prices = items.map((i) => Number(i.price));
            const priceRange = prices.length > 0
              ? prices.length > 1 && Math.min(...prices) !== Math.max(...prices)
                ? `${formatPrice(Math.min(...prices))} – ${formatPrice(Math.max(...prices))}`
                : formatPrice(prices[0])
              : '—';

            return (
              <div key={gameName} className="rounded-2xl border border-border bg-secondary/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleExpanded(gameName)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 bg-[#0c0c12] hover:bg-[#111117] transition-colors text-left"
                >
                  {items.find((i) => i.image_url)?.image_url ? (
                    <img
                      src={items.find((i) => i.image_url)!.image_url!}
                      alt={gameName}
                      className="w-7 h-7 rounded-lg object-contain bg-black/30 shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                      <Gamepad2 className="w-3.5 h-3.5 text-primary" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="font-display font-semibold text-sm text-white block truncate">{gameName}</span>
                    <span className="text-xs text-slate-400">
                      {items.length} denominaci{items.length === 1 ? 'ón' : 'ones'} · {priceRange} · {availableCount}/{items.length} visibles
                    </span>
                  </div>
                  <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                </button>

                {isExpanded && (
                  <div className="admin-table-card" style={{ borderRadius: 0, border: 'none', borderTop: '0.5px solid var(--admin-border)' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Paquete</th>
                          <th>Datos requeridos</th>
                          <th>Precio</th>
                          <th>Estado</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => {
                          const missingPrice = !hasPriceLoaded(item);
                          return (
                            <tr key={item.id}>
                              <td data-l="Paquete" className="tname">
                                {item.package_name}
                                {item.category === 'gift_card' && (
                                  <span className="status-chip" style={{ marginLeft: 8, background: 'rgba(217,70,239,0.15)', color: '#e879f9', border: '1px solid rgba(217,70,239,0.3)' }}>
                                    🎁 Gift Card
                                  </span>
                                )}
                              </td>
                              <td data-l="Datos requeridos">
                                {[
                                  item.requires_player_id ? item.player_id_label : null,
                                  item.requires_server_id ? item.server_id_label : null,
                                  item.requires_email ? 'Correo' : null,
                                ].filter(Boolean).join(' + ') || 'Sin datos requeridos'}
                              </td>
                              <td data-l="Precio">
                                <span className="tnum">{formatPrice(item.price)}</span>
                                {missingPrice && (
                                  <span className="status-chip warning" style={{ marginLeft: 8 }}>Falta precio</span>
                                )}
                              </td>
                              <td data-l="Estado">
                                <button
                                  type="button"
                                  onClick={() => toggleAvailability(item)}
                                  className={`status-chip ${item.is_available ? 'success' : 'neutral'}`}
                                  style={{ border: 'none', cursor: 'pointer' }}
                                >
                                  {item.is_available ? 'Disponible' : 'Oculto'}
                                </button>
                              </td>
                              <td data-l="">
                                <div className="acts">
                                  <button
                                    type="button"
                                    onClick={() => setEditing(item)}
                                    className="icon-btn"
                                    title="Editar"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(item)}
                                    className="icon-btn danger"
                                    title="Eliminar"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

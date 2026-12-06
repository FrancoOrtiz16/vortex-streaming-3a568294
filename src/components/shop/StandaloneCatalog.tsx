import React, { useState, useEffect, useMemo, useRef } from 'react';
import { setVisibleInterval } from '@/lib/pageVisibility';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import { categoryDisplayName } from '@/lib/categoryDisplayName';
import { resolveServiceCategory } from '@/lib/serviceCategory';
import { fetchProfileRecord, saveProfileWhatsAppPhone, validateWhatsAppDigits, sanitizePhoneDigitsInput, COUNTRY_CODES } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useGamingProducts } from '@/hooks/useGamingProducts';
import { getServicesSnapshot, subscribeToServices } from '@/lib/shop/servicesStore';
import { useMyActiveSubscriptions } from '@/hooks/shop/useMyActiveSubscriptions';
import ProductCard, { ActiveSubscriptionMatch } from './ProductCard';
import GamingTopupGrid from './GamingTopupGrid';
import { AdminPreviewBar } from '../AdminPreviewBar';
import { LayoutGrid, AlertCircle, Search, ChevronDown, Gamepad2, MessageCircle, Tv, Music, PenTool, Layers, Gift, type LucideIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from '@/components/ui/dialog';

/** Campos del aviso de perfil/WhatsApp (mismo estilo que el resto de las ventanas). */
const ONBOARDING_FIELD_CLASS =
  'h-11 rounded-[12px] border border-[#283042] bg-white/[0.03] text-[14px] text-white placeholder:text-[#647086] transition-colors focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15';

/** Pestaña virtual: las recargas gaming viven en gaming_products, no en `services`/`categories`. */
const GAMING_TOPUPS_TAB = '__gaming_topups__';
/** Pestaña virtual: gift cards también viven en gaming_products, filtradas por category = 'gift_card'. */
const GIFT_CARDS_TAB = '__gift_cards_tab__';

interface Category {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  image_scale?: number;
  badge: string | null;
  plan_type: string | null;
  duration_days: number | null;
  plan_badge: string | null;
  screen_count: number | null;
  quality_label: string | null;
  orden_prioridad: number | null;
  is_available: boolean;
  group_name: string | null;
  account_type: string | null;
  tier_name: string | null;
  is_upcoming: boolean;
  requires_email: boolean;
  requires_password: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
  /** Rebaja por tiempo limitado activa (ver servicePricePromotions.ts):
   * precio regular y fin. null = sin rebaja. */
  promo_regular_price: number | null;
  promo_ends_at: string | null;
  /** Apagado a mano en Admin → Stock: ProductCard lo muestra "Agotado". */
  manual_out_of_stock: boolean;
}

interface GroupedItem {
  key: string;
  representative: Product;
  variants: Product[];
}

const mapServiceToProduct = (item: any): Product => ({
  id: item.id || '',
  name: item.name || 'Sin nombre',
  description: item.description || '',
  price: Number(item.price ?? 0),
  category: item.category || 'streaming',
  image_url: item.image_url || '/placeholder.svg',
  image_scale: item.image_scale ?? 100,
  badge: item.badge ?? null,
  plan_type: item.plan_type ?? null,
  duration_days: item.duration_days ?? null,
  plan_badge: item.plan_badge ?? null,
  screen_count: item.screen_count ?? null,
  quality_label: item.quality_label ?? null,
  orden_prioridad: item.sort_order ?? 999,
  is_available: item.is_available ?? false,
  group_name: item.group_name ?? null,
  account_type: item.account_type ?? null,
  tier_name: item.tier_name ?? null,
  is_upcoming: Boolean(item.is_upcoming ?? false),
  requires_email: Boolean(item.requires_email ?? false),
  requires_password: Boolean(item.requires_password ?? false),
  is_renewable: item.is_renewable ?? true,
  color: item.color ?? null,
  secondary_color: item.secondary_color ?? null,
  promo_regular_price: item.promo_regular_price ?? null,
  promo_ends_at: item.promo_ends_at ?? null,
  manual_out_of_stock: Boolean(item.manual_out_of_stock ?? false),
});

const normalizeServiceName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Ícono de cada categoría para los accesos rápidos (por nombre, porque las
 * categorías vienen de la base y no traen ícono propio). */
const categoryIcon = (label: string): LucideIcon => {
  const key = normalizeServiceName(label);
  if (key.includes('gift')) return Gift;
  if (key.includes('gaming') || key.includes('juego') || key.includes('recarga')) return Gamepad2;
  if (key.includes('musica') || key.includes('audio')) return Music;
  if (key.includes('combo')) return Layers;
  if (key.includes('diseno') || key.includes('productiv')) return PenTool;
  if (key.includes('stream')) return Tv;
  return LayoutGrid;
};

const CategoryDivider: React.FC<{ label: string; color: string; count?: number }> = ({ label, color, count }) => {
  return (
    <div className="col-span-full pt-6 pb-3 first:pt-1 flex items-center gap-3">
      <div className="flex items-center gap-3 min-w-0" data-color={color}>
        <h3 className="font-display text-lg sm:text-xl font-semibold tracking-[-0.01em] text-white truncate">{label}</h3>
        {typeof count === 'number' && count > 0 && (
          <span className="shrink-0 rounded-full border border-[#283042] px-[9px] py-[3px] text-xs text-[#647086]">{count}</span>
        )}
      </div>
      <div className="flex-1 h-px bg-white/10" />
    </div>
  );
};

const StandaloneCatalog: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAdmin, user, session } = useAuth();
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const { refreshRate } = useCurrency();
  const { isReseller, getPrice } = useResellerPrice();
  const { products: gamingProducts } = useGamingProducts();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState('');
  const [immediateIds, setImmediateIds] = useState<Set<string> | null>(null);
  const [immediateStockError, setImmediateStockError] = useState(false);
  const immediateOnly = sortOption === 'Entrega inmediata';

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase.rpc('get_immediate_delivery_services');
      if (!active) return;
      setImmediateStockError(Boolean(error));
      setImmediateIds(error ? null : new Set(data.map((row) => row.service_id)));
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [, setTick] = useState(0);
  const [displayName, setDisplayName] = useState('');
  const [phoneCountryCode, setPhoneCountryCode] = useState(COUNTRY_CODES[0].code);
  const [phoneDigits, setPhoneDigits] = useState('');
  const [isSavingOnboarding, setIsSavingOnboarding] = useState(false);
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [shouldAskName, setShouldAskName] = useState(false);
  // Lee las suscripciones activas del store compartido (ver
  // useMyActiveSubscriptions.ts) en vez de pedirlas por su cuenta.
  const myActiveSubscriptions = useMyActiveSubscriptions();
  const activeSubsByServiceName = useMemo(() => {
    const map = new Map<string, ActiveSubscriptionMatch>();
    myActiveSubscriptions.forEach((sub) => {
      if (sub.status !== 'active' && sub.status !== 'confirmed') return;
      const key = normalizeServiceName(sub.service_name || '');
      if (!key || map.has(key)) return;
      map.set(key, {
        id: sub.id,
        service_id: sub.service_id ?? null,
        service_name: sub.service_name,
        next_renewal: sub.next_renewal,
      });
    });
    return map;
  }, [myActiveSubscriptions]);

  // Detectar si estamos en modo previsualización admin
  const isAdminPreview = searchParams.get('preview') === 'admin' && isAdmin;

  const handleReturnToPanel = () => {
    // Volver al panel de administración
    window.history.back();
  };

  const formatRelativeTime = (date: Date | null) => {
    if (!date) return 'Actualizando...';
    const diff = Date.now() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'hace unos segundos';
    if (minutes < 60) return `hace ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `hace ${hours} h`;
    const days = Math.floor(hours / 24);
    return `hace ${days} d`;
  };

  useEffect(() => {
    const interval = setInterval(() => setTick((tick) => tick + 1), 60000);
    return () => clearInterval(interval);
  }, []);

  const isLikelyEmailDerived = (value: string | null | undefined) => {
    if (!value) return false;
    const normalized = value.trim().toLowerCase();
    if (normalized.includes('@')) return true;

    const commonDomains = [
      'com', 'es', 'net', 'org', 'io', 'co', 'cl', 'mx', 'ar', 'uy', 'pe', 've', 'ec', 'bo', 'cr', 'gt', 'sv', 'hn', 'ni', 'pa', 'do', 'pr', 'uk', 'de', 'fr', 'it', 'nl', 'info', 'app', 'dev', 'ai'
    ];

    if (!normalized.includes('.')) return false;
    const suffix = normalized.split('.').pop();
    return suffix ? commonDomains.includes(suffix) : false;
  };

  const fetchCategories = async (): Promise<Category[]> => {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, color, sort_order')
        .order('sort_order', { ascending: true });

      if (error) {
        console.error('[StandaloneCatalog] Fetch categories failed:', error);
        return [];
      }

      return (data as Category[]) || [];
    } catch (err: any) {
      console.error('[StandaloneCatalog] Fetch categories failed:', err);
      return [];
    }
  };

  useEffect(() => {
    let isMounted = true;
    let productsReady = false;
    let categoriesReady = false;

    const maybeFinishInitialLoad = () => {
      if (!isMounted || !productsReady || !categoriesReady) return;
      setLoading(false);
      setCategoriesLoading(false);
    };

    if (!supabaseIsConfigured) {
      setError('Catálogo en modo de respaldo. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
      setProducts(fallbackProducts as unknown as Product[]);
      setLoading(false);
      setCategoriesLoading(false);
      return;
    }

    // Los productos ya no se piden acá directo: se leen del store
    // compartido de `services` (ver servicesStore.ts), la misma fuente que
    // usan useProducts/useServices — antes esta pantalla hacía su propia
    // consulta + su propio canal de Realtime, triplicando la carga sobre
    // la misma tabla en cada visita a la home.
    const applyProductsSnapshot = () => {
      if (!isMounted) return;
      const { rows, error: snapError } = getServicesSnapshot('public');
      if (!rows) {
        if (snapError) {
          setError('No se pudo cargar el catálogo desde Supabase. Mostrando catálogo local de respaldo.');
          setProducts(fallbackProducts as unknown as Product[]);
          setLastUpdated(new Date());
          productsReady = true;
          maybeFinishInitialLoad();
        }
        return;
      }
      const fresh = rows.map(mapServiceToProduct);
      setProducts(fresh);
      setError(null);
      setLastUpdated(new Date());
      productsReady = true;
      maybeFinishInitialLoad();
    };

    const loadCategories = async () => {
      const loaded = await fetchCategories();
      if (!isMounted) return;
      setCategories(loaded);
      categoriesReady = true;
      maybeFinishInitialLoad();
    };

    const unsubscribeProducts = subscribeToServices('public', applyProductsSnapshot);
    // Si el snapshot ya estaba cacheado (otro hook lo pidió antes), no hay
    // notify() que dispare applyProductsSnapshot — nos aseguramos de
    // aplicarlo ya.
    applyProductsSnapshot();
    void loadCategories();

    // Auto-refresco de categorías cada 30s (los productos ya se mantienen
    // al día solos vía el store compartido + su propio canal de Realtime).
    // Se pausa con la pestaña oculta y se refresca al volver.
    const stopCategoryRefresh = setVisibleInterval(() => {
      void loadCategories();
    }, 30000);

    return () => {
      isMounted = false;
      stopCategoryRefresh();
      unsubscribeProducts();
    };
  }, [isAdminPreview]);

  useEffect(() => {
    const initRefreshRate = async () => {
      try {
        await refreshRate();
      } catch (e) {
        console.warn('[StandaloneCatalog] refreshRate failed', e);
      }
    };

    void initRefreshRate();
  }, []);

  // Cargar perfil para validar WhatsApp y detectar cuentas recientes
  useEffect(() => {
    const loadProfile = async () => {
      if (!user?.id) return;
      try {
        // Antes: un select propio (display_name, email) + fetchProfileWhatsAppPhone,
        // que internamente hace su propio select('*') a la misma fila — dos
        // round-trips a `profiles` para el mismo usuario en el mismo efecto.
        const { data } = await fetchProfileRecord(user.id);

        const phone = data?.phone ?? data?.profile_phone ?? null;
        setProfilePhone(phone);
        setDisplayName(data?.display_name || '');
        setPhoneDigits('');

        const shouldPromptName = !data?.display_name || isLikelyEmailDerived(data.display_name);
        setShouldAskName(shouldPromptName);

        // Sin ventana de tiempo: mientras el perfil no tenga WhatsApp cargado,
        // el aviso se muestra siempre que el catálogo se carga.
        if (!phone) {
          setShowWhatsAppModal(true);
        }
      } catch (err) {
        console.warn('[StandaloneCatalog] Error loading profile', err);
      }
    };

    loadProfile();
  }, [user?.id]);


  const catParam = searchParams.get('cat');
  useEffect(() => {
    if (!catParam) return;
    const validNames = categories.map((c) => c.name);
    if (catParam === 'all' || catParam === GAMING_TOPUPS_TAB || catParam === GIFT_CARDS_TAB || validNames.includes(catParam)) {
      setCategory(catParam);
    }
  }, [catParam, categories]);

  const handleSaveOnboarding = async () => {
    const trimmedName = displayName.trim();
    const cleanedDigits = sanitizePhoneDigitsInput(phoneDigits, phoneCountryCode);

    setNameError('');
    setPhoneError('');

    if (shouldAskName && trimmedName.length < 2) {
      setNameError('Tu nombre debe tener al menos 2 caracteres.');
      return;
    }

    const phoneValidationError = validateWhatsAppDigits(cleanedDigits);
    if (phoneValidationError) {
      setPhoneError(phoneValidationError);
      return;
    }

    if (!user?.id || !session?.user?.id) {
      setPhoneError('No se pudo validar tu sesión.');
      return;
    }

    const fullPhone = `${phoneCountryCode}${cleanedDigits}`;

    setIsSavingOnboarding(true);

    try {
      if (shouldAskName) {
        const nombreIngresado = trimmedName;
        const { error: nameErrorResult } = await supabase
          .from('profiles')
          .update({ display_name: nombreIngresado })
          .eq('user_id', session.user.id);

        if (nameErrorResult) throw nameErrorResult;
      }

      const { error: phoneErrorResult } = await saveProfileWhatsAppPhone(user.id, fullPhone);
      if (phoneErrorResult) throw phoneErrorResult;

      setProfilePhone(fullPhone);
      setPhoneDigits(cleanedDigits);
      setShowWhatsAppModal(false);
      setNameError('');
      setPhoneError('');
    } catch (err: any) {
      console.error('[StandaloneCatalog] Error saving onboarding data:', err);
      setPhoneError(err?.message || 'No se pudieron guardar los datos.');
    } finally {
      setIsSavingOnboarding(false);
    }
  };

  const catalogProducts = useMemo(() => products.map((product) => ({
    ...product,
    category: resolveServiceCategory(product.category, categories),
  })), [products, categories]);

  const priceBase = (category === 'all' ? catalogProducts : catalogProducts.filter(p => p.category === category)).filter((p) => {
    const needle = searchTerm.trim().toLowerCase();
    if (!needle) return true;
    return [p.name, p.description, p.badge, p.plan_type].some((field) =>
      String(field ?? '').toLowerCase().includes(needle)
    );
  });

  const filtered = useMemo(() => {
    if (immediateOnly) return priceBase.filter((product) => immediateIds?.has(product.id));
    if (!sortOption) {
      return priceBase;
    }

    if (sortOption === 'Menor precio') {
      const effectivePrices = priceBase.map((p) => getPrice(p.id, p.price));
      if (effectivePrices.length === 0) return [];
      const minPrice = Math.min(...effectivePrices);
      return priceBase.filter((p) => getPrice(p.id, p.price) === minPrice);
    }

    if (sortOption === 'Mayor precio') {
      const effectivePrices = priceBase.map((p) => getPrice(p.id, p.price));
      if (effectivePrices.length === 0) return [];
      const maxPrice = Math.max(...effectivePrices);
      return priceBase.filter((p) => getPrice(p.id, p.price) === maxPrice);
    }

    if (sortOption === 'Destacados') {
      const effectivePrices = priceBase.map((p) => getPrice(p.id, p.price));
      if (effectivePrices.length === 0) return [];
      const minPrice = Math.min(...effectivePrices);
      const maxPrice = Math.max(...effectivePrices);
      return priceBase.filter((p) => {
        const effective = getPrice(p.id, p.price);
        return effective === minPrice || effective === maxPrice;
      });
    }

    return priceBase;
  }, [category, getPrice, immediateIds, immediateOnly, priceBase, products, searchTerm, sortOption]);

  const grouped = useMemo<GroupedItem[]>(() => {
    const map = new Map<string, Product[]>();
    const singles: Product[] = [];

    filtered.forEach(p => {
      if (p.group_name) {
        const key = JSON.stringify([p.category, p.group_name]);
        const existing = map.get(key) || [];
        existing.push(p);
        map.set(key, existing);
      } else {
        singles.push(p);
      }
    });

    const result: GroupedItem[] = Array.from(map.entries()).map(([groupName, variants]) => ({
      key: groupName,
      representative: variants[0],
      variants,
    }));

    singles.forEach(p => {
      result.push({
        key: p.id,
        representative: p,
        variants: [p],
      });
    });

    return result.sort((a, b) => (a.representative.orden_prioridad ?? 999) - (b.representative.orden_prioridad ?? 999));
  }, [filtered]);

  const filters = [
    { label: 'Todo', value: 'all', color: '#64748b' },
    ...categories.map((categoryItem) => ({
      label: categoryDisplayName(categoryItem.name),
      value: categoryItem.name,
      color: categoryItem.color || '#64748b',
    })),
    { label: 'Recargas Gaming', value: GAMING_TOPUPS_TAB, color: '#22c55e' },
    { label: 'Gift Cards', value: GIFT_CARDS_TAB, color: '#d946ef' },
  ];

  const isGamingTopupsTab = category === GAMING_TOPUPS_TAB;
  const isGiftCardsTab = category === GIFT_CARDS_TAB;
  const gamingTopupProducts = useMemo(() => gamingProducts.filter((p) => p.category !== 'gift_card'), [gamingProducts]);
  const giftCardProducts = useMemo(() => gamingProducts.filter((p) => p.category === 'gift_card'), [gamingProducts]);

  // Cantidad de tarjetas por pestaña (misma agrupación por group_name que el
  // catálogo; las recargas se agrupan por juego como en GamingTopupGrid).
  const tabCounts = useMemo(() => {
    const cardsIn = (list: Product[]) => new Set(list.map((p) => p.group_name ? JSON.stringify([p.category, p.group_name]) : p.id)).size;
    const gamesIn = (list: typeof gamingProducts) => new Set(list.map((p) => p.game_name)).size;
    const counts: Record<string, number> = {
      [GAMING_TOPUPS_TAB]: gamesIn(gamingTopupProducts),
      [GIFT_CARDS_TAB]: gamesIn(giftCardProducts),
    };
    categories.forEach((c) => {
      counts[c.name] = cardsIn(catalogProducts.filter((p) => p.category === c.name));
    });
    counts.all = cardsIn(catalogProducts) + counts[GAMING_TOPUPS_TAB] + counts[GIFT_CARDS_TAB];
    return counts;
  }, [catalogProducts, categories, gamingTopupProducts, giftCardProducts]);

  const selectCategory = (value: string) => {
    setCategory(value);
    document.getElementById('catalogo-listado')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Pestañas: al elegir una, se desliza la fila para que quede entera a la
  // vista y, si el cliente ya había bajado por los productos (la fila está
  // fija arriba en celular), vuelve al inicio del listado.
  const tabsRowRef = useRef<HTMLDivElement>(null);
  const pickTab = (value: string, button: HTMLButtonElement) => {
    setCategory(value);
    const row = tabsRowRef.current;
    if (row) {
      const left = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
      // Sin animación: un desplazamiento suave de la fila se corta si a la
      // vez la página vuelve al inicio del listado.
      row.scrollLeft = Math.max(0, left);
    }
    const anchor = document.getElementById('catalogo-listado');
    if (anchor && anchor.getBoundingClientRect().top < 0) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const sortSelect = (className: string) => (
    <label className={`relative shrink-0 ${className}`}>
      <span className="sr-only">Filtrar productos destacados</span>
      <select
        value={sortOption}
        onChange={(event) => {
          const value = event.target.value;
          if (value === 'Entrega inmediata' && (isGamingTopupsTab || isGiftCardsTab)) selectCategory('all');
          setSortOption(value);
        }}
        className="w-full appearance-none rounded-full border border-white/10 bg-white/5 px-5 py-2.5 pr-10 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        aria-label="Filtro de catálogo"
      >
        <option value="">Sin filtro</option>
        <option value="Entrega inmediata">Entrega inmediata</option>
        <option value="Destacados">Destacados</option>
        <option value="Menor precio">Menor precio</option>
        <option value="Mayor precio">Mayor precio</option>
      </select>
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300" />
    </label>
  );

  const ProductCardSkeleton = () => (
    <div className="rounded-2xl p-4 border border-border bg-secondary/50 overflow-hidden">
      <div className="h-40 bg-muted rounded-xl mb-4 animate-pulse" />
      <div className="space-y-2">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-7 w-20 mx-auto" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </div>
    </div>
  );

  if (loading) {
    return (
      <>
        {isAdminPreview && <AdminPreviewBar onReturnToPanel={handleReturnToPanel} />}
        <section id="catalogo" className="py-16 bg-transparent">
          <div className="mx-auto max-w-[1480px] px-4">
            <div className="mb-10 rounded-3xl bg-[#111111] px-8 py-8">
              <Skeleton className="h-12 w-80" />
              <Skeleton className="h-4 w-32 mt-3" />
            </div>
            <div className="mb-8 flex flex-wrap items-center gap-3 pb-2">
              {filters.map((_, i) => (
                <Skeleton key={i} className="h-10 w-24 rounded-2xl" />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-3.5">
              {Array.from({ length: 10 }).map((_, i) => (
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {isAdminPreview && <AdminPreviewBar onReturnToPanel={handleReturnToPanel} />}

      {showWhatsAppModal && (
        <>
          {/* Mismo marco visual que las ventanas de Dialog (hoja inferior en
              celular, ventana centrada en computadora), sin cerrarse al tocar
              afuera: se cierra con "Recordármelo luego". */}
          <div className={cn(DIALOG_OVERLAY_CLASS, 'animate-in fade-in-0')} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vortex-onboarding-title"
            aria-describedby="vortex-onboarding-desc"
            className={cn(
              DIALOG_CONTENT_CLASS,
              'animate-in fade-in-0 slide-in-from-bottom sm:max-w-md sm:slide-in-from-bottom-4 sm:zoom-in-[0.97]',
            )}
          >
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-300">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h2 id="vortex-onboarding-title" className="font-display text-[19px] font-bold leading-tight tracking-tight text-white">
                  {shouldAskName ? 'Completa tu perfil' : 'Te falta añadir tu WhatsApp'}
                </h2>
                <p id="vortex-onboarding-desc" className="text-[13.5px] leading-relaxed text-[#98a1b3]">
                  {shouldAskName
                    ? 'Necesitamos tu nombre y tu número para continuar.'
                    : 'Para procesar tus compras y darte soporte por WhatsApp necesitamos tu número.'}
                </p>
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              {shouldAskName && (
                <div>
                  <label htmlFor="vortex-onboarding-name" className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">Tu nombre</label>
                  <input
                    id="vortex-onboarding-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="¿Cómo te llamamos?"
                    className={`${ONBOARDING_FIELD_CLASS} w-full px-3.5`}
                  />
                  {nameError && <p className="mt-1.5 text-xs text-red-400">{nameError}</p>}
                </div>
              )}
              <div>
                <label htmlFor="vortex-onboarding-phone" className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">Número de WhatsApp</label>
                <div className="flex min-w-0 gap-2">
                  <select
                    value={phoneCountryCode}
                    onChange={(e) => {
                      const newCode = e.target.value;
                      setPhoneCountryCode(newCode);
                      setPhoneDigits((prev) => sanitizePhoneDigitsInput(prev, newCode));
                    }}
                    aria-label="Prefijo del país"
                    className={`${ONBOARDING_FIELD_CLASS} w-[104px] shrink-0 px-2.5 [&>option]:bg-[#0f131b]`}
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="vortex-onboarding-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={phoneDigits}
                    onChange={(e) => setPhoneDigits(sanitizePhoneDigitsInput(e.target.value, phoneCountryCode))}
                    placeholder="4121234567"
                    className={`${ONBOARDING_FIELD_CLASS} min-w-0 flex-1 px-3.5 tabular-nums`}
                  />
                </div>
                {phoneError && <p className="mt-1.5 text-xs text-red-400">{phoneError}</p>}
              </div>
            </div>
            <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowWhatsAppModal(false)}
                className="inline-flex h-11 w-full items-center justify-center rounded-[12px] border border-[#283042] bg-white/[0.03] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-white/[0.07] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] sm:flex-1"
              >
                Recordármelo luego
              </button>
              <button
                type="button"
                onClick={handleSaveOnboarding}
                disabled={isSavingOnboarding}
                className="inline-flex h-11 w-full items-center justify-center rounded-[12px] bg-[#2563eb] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#1d4ed8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#2563eb] sm:flex-1"
              >
                {isSavingOnboarding ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </>
      )}

      <section id="catalogo" className="py-10 sm:py-14 bg-transparent">
        <div className="mx-auto max-w-[1480px] px-4">
          {/* Accesos rápidos por categoría: llevan directo a esa pestaña.
              Solo en computadora: en celular repetían las pestañas de abajo
              y empujaban los productos casi una pantalla. */}
          <div className="mb-10 hidden gap-3 lg:grid lg:grid-cols-6">
            {filters.filter((f) => f.value !== 'all').map((f) => {
              const Icon = categoryIcon(f.label);
              return (
                <button
                  key={`tile-${f.value}`}
                  type="button"
                  onClick={() => selectCategory(f.value)}
                  className="flex min-w-0 flex-col items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left transition-colors hover:border-blue-500 hover:bg-white/[0.06]"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/[0.06]" style={{ color: f.color }}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="w-full truncate text-sm font-semibold text-white">{f.label}</span>
                  <span className="text-xs text-slate-500">
                    {tabCounts[f.value] ?? 0} {(tabCounts[f.value] ?? 0) === 1 ? 'producto' : 'productos'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              {/* En celular el espaciado ancho partía "CATÁLOGO EN TIEMPO REAL"
                  letra por letra en varias líneas, y la fecha completa se cortaba
                  a mitad: ahora cada pieza queda entera y la fecha solo aparece
                  desde tablet (el "hace X" ya dice lo mismo). */}
              <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                <span className="whitespace-nowrap font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Catálogo en tiempo real</span>
                <span className="inline-flex h-1.5 w-1.5 rounded-full bg-blue-500" />
                <span className="whitespace-nowrap">
                  {lastUpdated ? `Actualizado ${formatRelativeTime(lastUpdated)}` : 'Actualizando...'}
                  {lastUpdated && (
                    <span className="hidden sm:inline">
                      {` — ${lastUpdated.toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' })}`}
                    </span>
                  )}
                </span>
              </div>
              <h2 className="font-display text-3xl font-bold leading-tight text-white sm:text-4xl">
                Plataformas, música, gaming y combos
              </h2>
            </div>
            <p className="max-w-md text-sm text-slate-400">
              {isGamingTopupsTab
                ? gamingTopupProducts.length
                : isGiftCardsTab
                  ? giftCardProducts.length
                  : filtered.length + (category === 'all' && !immediateOnly ? gamingProducts.length : 0)} productos disponibles · stock verificado hoy. Precios en USD y su equivalente en Bs.
            </p>
          </div>

          {/* Barra de herramientas: búsqueda, pestañas con contador y orden.
              Computadora: todo en una fila. Celular y tablet: búsqueda y orden
              en una fila, y debajo las pestañas, que se deslizan de lado y
              quedan fijas bajo la cabecera mientras se recorren los productos
              (por eso la barra usa `contents`: las pestañas tienen que ser
              hijas directas del contenedor del catálogo para quedar fijas). */}
          <div id="catalogo-listado" className="scroll-mt-28" aria-hidden="true" />
          <div className="contents lg:mb-8 lg:flex lg:flex-row lg:items-center lg:gap-3 lg:border-b lg:border-white/10 lg:pb-3">
            <div className="mb-2 flex gap-2 lg:contents">
              <label className="relative block min-w-0 flex-1 lg:w-64 lg:flex-none lg:shrink-0">
                <span className="sr-only">Buscar servicio</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar servicio..."
                  className="w-full rounded-full border border-white/10 bg-white/5 py-2.5 pl-11 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </label>
              {sortSelect('w-[42%] max-w-[180px] lg:hidden')}
            </div>

            <div className="sticky top-[95px] z-30 -mx-4 mb-4 border-b border-white/10 bg-[rgba(4,6,11,0.94)] py-2 backdrop-blur-md min-[481px]:top-[103px] lg:static lg:mx-0 lg:mb-0 lg:min-w-0 lg:flex-1 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
              <div
                ref={tabsRowRef}
                className="flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:px-0 [&::-webkit-scrollbar]:hidden"
              >
                {filters.map(f => {
                  const active = category === f.value;
                  const activeBackground = f.value === 'all' ? '#2563eb' : f.color;
                  return (
                    <button
                      key={f.value}
                      type="button"
                      onClick={(e) => pickTab(f.value, e.currentTarget)}
                      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-all whitespace-nowrap ${
                        active
                          ? 'text-white shadow-[0_0_20px_rgba(59,130,246,0.22)]'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                      style={active ? { backgroundColor: activeBackground, borderColor: activeBackground } : undefined}
                    >
                      {f.label}
                      <span className={`text-[11px] font-semibold ${active ? 'text-white/80' : 'text-slate-500'}`}>{tabCounts[f.value] ?? 0}</span>
                    </button>
                  );
                })}
              </div>
              {/* Desvanecido: indica que hay más categorías deslizando. */}
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#04060b] to-transparent lg:hidden" />
            </div>

            {sortSelect('hidden lg:inline-flex lg:min-w-[10rem]')}
          </div>

          {isGamingTopupsTab ? (
            <GamingTopupGrid category="topup" />
          ) : isGiftCardsTab ? (
            <GamingTopupGrid category="gift_card" />
          ) : (
            <>
              {error && grouped.length > 0 && (
                <div className="rounded-3xl border border-amber-500/30 bg-amber-500/5 p-8 text-center mb-6">
                  <AlertCircle className="mx-auto h-8 w-8 text-amber-400 mb-4" />
                  <h3 className="font-display font-semibold text-lg text-amber-300 mb-2">{error}</h3>
                </div>
              )}

              {grouped.length === 0 && !(category === 'all' && !immediateOnly && gamingProducts.length > 0) ? (
                <div className="rounded-3xl border border-slate-700/30 bg-slate-800/10 p-8 text-center">
                  <h3 className="font-display font-semibold text-lg text-slate-300 mb-2">
                    {immediateOnly
                      ? immediateStockError
                        ? 'No pudimos consultar la entrega inmediata'
                        : immediateIds === null
                          ? 'Consultando el inventario…'
                          : 'No hay productos con entrega inmediata'
                      : 'No hay productos disponibles'}
                  </h3>
                  <p className="text-sm text-slate-400">
                    {immediateOnly
                      ? immediateStockError
                        ? 'Puedes consultar el catálogo completo mientras volvemos a consultar el inventario.'
                        : immediateIds === null
                          ? 'Estamos verificando los cupos vigentes.'
                          : 'Consulta los demás planes en el catálogo completo.'
                      : 'Vuelve pronto para más contenido'}
                  </p>
                  {immediateOnly && (immediateStockError || immediateIds !== null) && (
                    <button type="button" className="mt-4 text-sm font-medium text-sky-300 underline underline-offset-4"
                      onClick={() => setSortOption('')}>Ver catálogo completo</button>
                  )}
                </div>
              ) : (
                <>
                {grouped.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-3.5">
                  {category === 'all' ? (
                // When showing all categories, group by category and add dividers
                (() => {
                  const groupedByCategory = new Map<string, typeof grouped>();
                  const categoryOrder = categories.map(i => i.name);
                  
                  grouped.forEach(item => {
                    const cat = item.representative.category;
                    if (!groupedByCategory.has(cat)) {
                      groupedByCategory.set(cat, []);
                    }
                    groupedByCategory.get(cat)!.push(item);
                  });

                  return categoryOrder.flatMap(categoryName => {
                    const items = groupedByCategory.get(categoryName) || [];
                    if (items.length === 0) return [];
                    const cat = categories.find((c) => c.name === categoryName);
                    return [
                      <CategoryDivider key={`divider-${categoryName}`} label={categoryDisplayName(cat?.name ?? categoryName)} color={cat?.color ?? '#64748b'} count={items.length} />,
                      ...items.map((item, i) => {
                        // El precio de reseller lo aplica ProductCard con su
                        // propia instancia de useResellerPrice() (necesario
                        // para ProductGrid.tsx, que también lo usa y NO
                        // pre-aplica el precio) — aplicarlo también acá lo
                        // aplicaba dos veces: un descuento por porcentaje
                        // (no precio fijo) quedaba compuesto (20% → ~36%).
                        const toHookProduct = (p: Product) => ({
                          ...p,
                          image: p.image_url,
                        });
                        return (
                          <ProductCard
                            key={`${item.representative.id}-${item.key}`}
                            product={toHookProduct(item.representative) as any}
                            variants={item.variants.map(toHookProduct) as any}
                            index={i}
                            activeSubsByServiceName={activeSubsByServiceName}
                            immediateServiceIds={immediateIds ?? undefined}
                          />
                        );
                      }),
                    ];
                  });
                })()
              ) : (
                // When showing a specific category, no dividers
                grouped.map((item, i) => {
                  // Igual que en la vista "todas": ProductCard aplica el
                  // precio de reseller; pre-aplicarlo acá lo aplicaba dos
                  // veces (y ocultaba el distintivo de rebaja).
                  const toHookProduct = (p: Product) => ({
                    ...p,
                    image: p.image_url,
                  });
                  return (
                    <ProductCard
                      key={`${item.representative.id}-${item.key}`}
                      product={toHookProduct(item.representative) as any}
                      variants={item.variants.map(toHookProduct) as any}
                      index={i}
                      activeSubsByServiceName={activeSubsByServiceName}
                      immediateServiceIds={immediateIds ?? undefined}
                    />
                  );
                    })
                  )}
                </div>
                )}

                {category === 'all' && !immediateOnly && gamingTopupProducts.length > 0 && (
                  <>
                    <CategoryDivider label="Recargas Gaming" color="#22c55e" count={new Set(gamingTopupProducts.map((p) => p.game_name)).size} />
                    <GamingTopupGrid category="topup" />
                  </>
                )}

                {category === 'all' && !immediateOnly && giftCardProducts.length > 0 && (
                  <>
                    <CategoryDivider label="Gift Cards" color="#d946ef" count={new Set(giftCardProducts.map((p) => p.game_name)).size} />
                    <GamingTopupGrid category="gift_card" />
                  </>
                )}
                </>
              )}
            </>
          )}
        </div>
      </section>

    </>
  );
};

export default StandaloneCatalog;


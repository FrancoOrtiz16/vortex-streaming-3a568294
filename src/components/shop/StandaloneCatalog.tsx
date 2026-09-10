import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import { fetchProfileWhatsAppPhone, saveProfileWhatsAppPhone, COUNTRY_CODES, isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useGamingProducts } from '@/hooks/useGamingProducts';
import { getUserSubscriptions } from '@/integrations/supabase/subscriptions-helpers';
import ProductCard, { ActiveSubscriptionMatch } from './ProductCard';
import GamingTopupGrid from './GamingTopupGrid';
import { AdminPreviewBar } from '../AdminPreviewBar';
import { LayoutGrid, AlertCircle, Search, ChevronDown, Gamepad2, MessageCircle } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { TestimonialsSection } from '@/components/shop/TestimonialsSection';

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
  orden_prioridad: number | null;
  is_available: boolean;
  group_name: string | null;
  account_type: string | null;
  tier_name: string | null;
  is_upcoming: boolean;
  requires_email: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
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
  orden_prioridad: item.sort_order ?? 999,
  is_available: item.is_available ?? false,
  group_name: item.group_name ?? null,
  account_type: item.account_type ?? null,
  tier_name: item.tier_name ?? null,
  is_upcoming: Boolean(item.is_upcoming ?? false),
  requires_email: Boolean(item.requires_email ?? false),
  is_renewable: item.is_renewable ?? true,
  color: item.color ?? null,
  secondary_color: item.secondary_color ?? null,
});

const normalizeServiceName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const CategoryDivider: React.FC<{ label: string; color: string }> = ({ label, color }) => {
  return (
    <div className="col-span-full py-4 flex items-center gap-3">
      <div className="flex items-center gap-2">
        <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
        <span className="text-xs font-semibold uppercase tracking-widest text-white/35">{label}</span>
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
  const [activeSubsByServiceName, setActiveSubsByServiceName] = useState<Map<string, ActiveSubscriptionMatch>>(new Map());

  useEffect(() => {
    let isMounted = true;

    if (!user?.id) {
      setActiveSubsByServiceName(new Map());
      return;
    }

    (async () => {
      const { data, error } = await getUserSubscriptions(user.id);
      if (!isMounted || error || !data) return;

      const map = new Map<string, ActiveSubscriptionMatch>();
      (data as Array<{ id: string; service_id: string | null; service_name: string; status: string; next_renewal?: string }>).forEach((sub) => {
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
      setActiveSubsByServiceName(map);
    })();

    return () => { isMounted = false; };
  }, [user?.id]);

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

  const fetchProducts = async (): Promise<Product[]> => {
    try {
      console.debug('[StandaloneCatalog] Fetching catalog from Supabase products');
      const withRenewable = await supabase
        .from('services')
        .select('id, name, price, image_url, description, category, badge, plan_type, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_upcoming, requires_email, is_renewable, color, secondary_color')
        .eq('is_available', true)
        .eq('is_upcoming', false)
        .order('sort_order', { ascending: true });

      let data: Array<Record<string, unknown>> | null = withRenewable.data;
      let supabaseError = withRenewable.error;

      // `is_renewable` puede no existir todavía si la migración no se corrió
      // a mano en el editor SQL — se reintenta sin ella para no romper el catálogo.
      if (supabaseError && isSchemaCacheMissingColumnError(supabaseError)) {
        const fallback = await supabase
          .from('services')
          .select('id, name, price, image_url, description, category, badge, plan_type, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_upcoming, requires_email, color, secondary_color')
          .eq('is_available', true)
          .eq('is_upcoming', false)
          .order('sort_order', { ascending: true });
        data = fallback.data;
        supabaseError = fallback.error;
      }

      if (supabaseError) throw supabaseError;

      return (data ?? []).map(mapServiceToProduct);
    } catch (err: any) {
      console.error('[StandaloneCatalog] Fetch error:', err);
      throw new Error(err?.message || 'Error al cargar catálogo');
    }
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
    let isLoadingCatalog = false;

    // silent=true se usa en el auto-refresco cada 30s: solo actualiza los
    // datos en el fondo, sin mostrar el skeleton de carga ni tocar `error`,
    // para no resetear filtros, tarjetas expandidas o el scroll del usuario.
    const loadCatalog = async (opts: { silent?: boolean } = {}) => {
      const silent = opts.silent ?? false;
      if (!isMounted) return;
      // Si el auto-refresco de 30s se dispara mientras la carga anterior
      // sigue esperando respuesta (ej. la base está lenta), se salta este
      // ciclo en vez de apilar otro fetch encima.
      if (isLoadingCatalog) return;
      isLoadingCatalog = true;
      if (!silent) {
        setLoading(true);
        setError(null);
      }

      if (!supabaseIsConfigured) {
        if (!silent) {
          setError('Catálogo en modo de respaldo. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
          setProducts(fallbackProducts as unknown as Product[]);
          setLoading(false);
          setCategoriesLoading(false);
        }
        isLoadingCatalog = false;
        return;
      }

      try {
        const [fresh, loadedCategories] = await Promise.all([fetchProducts(), fetchCategories()]);
        if (!isMounted) return;
        setProducts(fresh);
        setCategories(loadedCategories);
        setLastUpdated(new Date());
      } catch (err: any) {
        if (!isMounted) return;
        if (silent) {
          console.warn('[StandaloneCatalog] Auto-refresco silencioso falló, se mantiene el catálogo actual:', err);
        } else {
          setError('No se pudo cargar el catálogo desde Supabase. Mostrando catálogo local de respaldo.');
          setProducts(fallbackProducts as unknown as Product[]);
          setLastUpdated(new Date());
        }
      } finally {
        isLoadingCatalog = false;
        if (isMounted && !silent) {
          setLoading(false);
          setCategoriesLoading(false);
        }
      }
    };

    loadCatalog();

    // Auto-refresco cada 30s sin recargar la página ni mostrar el skeleton.
    const refreshInterval = setInterval(() => {
      void loadCatalog({ silent: true });
    }, 30000);

    const channel = supabase
      .channel('standalone-catalog-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, (payload) => {
        setLastUpdated(new Date());
        if (payload.eventType === 'INSERT') {
          const newProduct = mapServiceToProduct(payload.new);
          if (newProduct.is_available && !newProduct.is_upcoming) {
            setProducts(prev => [...prev, newProduct]);
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = mapServiceToProduct(payload.new);
          setProducts(prev => {
            if (!updated.is_available || updated.is_upcoming) {
              return prev.filter(p => p.id !== updated.id);
            }
            const exists = prev.find(p => p.id === updated.id);
            if (exists) return prev.map(p => p.id === updated.id ? updated : p);
            return [...prev, updated];
          });
        } else if (payload.eventType === 'DELETE') {
          setProducts(prev => prev.filter(p => p.id !== (payload.old as any).id));
        }
      })
      .subscribe();

    return () => {
      isMounted = false;
      clearInterval(refreshInterval);
      supabase.removeChannel(channel);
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
        const { data } = await supabase
          .from('profiles')
          .select('display_name, email')
          .eq('user_id', user.id)
          .limit(1)
          .single();

        const phone = await fetchProfileWhatsAppPhone(user.id);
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
    const cleanedDigits = phoneDigits.replace(/\D/g, '');

    setNameError('');
    setPhoneError('');

    if (shouldAskName && trimmedName.length < 2) {
      setNameError('Tu nombre debe tener al menos 2 caracteres.');
      return;
    }

    if (!cleanedDigits) {
      setPhoneError('Ingresa tu número de WhatsApp.');
      return;
    }

    if (cleanedDigits.length < 7) {
      setPhoneError('Ingresa un número válido.');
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

  const priceBase = (category === 'all' ? products : products.filter(p => p.category === category)).filter((p) => {
    const needle = searchTerm.trim().toLowerCase();
    if (!needle) return true;
    return [p.name, p.description, p.badge, p.plan_type].some((field) =>
      String(field ?? '').toLowerCase().includes(needle)
    );
  });

  const filtered = useMemo(() => {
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
  }, [category, getPrice, priceBase, products, searchTerm, sortOption]);

  const grouped = useMemo<GroupedItem[]>(() => {
    const map = new Map<string, Product[]>();
    const singles: Product[] = [];

    filtered.forEach(p => {
      if (p.group_name) {
        const existing = map.get(p.group_name) || [];
        existing.push(p);
        map.set(p.group_name, existing);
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
      label: categoryItem.name,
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
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5 md:gap-3">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
          <div className="max-w-md w-full glass neon-border rounded-2xl p-6 sm:p-7 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-neon/10 border border-neon/30">
              <MessageCircle className="w-5 h-5 text-neon" />
            </div>
            <h3 className="font-display text-lg font-bold mb-2">
              {shouldAskName ? 'Completa tu perfil' : (
                <>Te falta añadir tu <span className="neon-text">WhatsApp</span></>
              )}
            </h3>
            <p className="text-sm text-muted-foreground mb-5">
              {shouldAskName
                ? 'Necesitamos tu nombre y tu número para continuar.'
                : 'Para procesar tus compras y darte soporte por WhatsApp necesitamos tu número.'}
            </p>
            <div className="space-y-3 text-left">
              {shouldAskName && (
                <div>
                  <label htmlFor="vortex-onboarding-name" className="text-xs text-muted-foreground mb-1.5 block">Tu nombre</label>
                  <input
                    id="vortex-onboarding-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="¿Cómo te llamamos?"
                    className="w-full px-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
                  />
                  {nameError && <p className="mt-1 text-xs text-red-400">{nameError}</p>}
                </div>
              )}
              <div>
                <label htmlFor="vortex-onboarding-phone" className="text-xs text-muted-foreground mb-1.5 block">Número de WhatsApp</label>
                <div className="flex gap-2">
                  <select
                    value={phoneCountryCode}
                    onChange={(e) => setPhoneCountryCode(e.target.value)}
                    aria-label="Prefijo del país"
                    className="w-[104px] shrink-0 px-2 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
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
                    onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, ''))}
                    placeholder="4121234567"
                    className="w-full px-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
                  />
                </div>
                {phoneError && <p className="mt-1 text-xs text-red-400">{phoneError}</p>}
              </div>
            </div>
            <div className="flex gap-3 justify-center mt-5">
              <button
                onClick={handleSaveOnboarding}
                disabled={isSavingOnboarding}
                className="px-5 py-2.5 rounded-xl bg-neon text-white font-semibold shadow-[var(--glow-neon-border)] hover:brightness-110 transition disabled:opacity-50 disabled:hover:brightness-100"
              >
                {isSavingOnboarding ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                onClick={() => setShowWhatsAppModal(false)}
                className="px-5 py-2.5 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/70 transition"
              >
                Recordármelo luego
              </button>
            </div>
          </div>
        </div>
      )}

      <section id="catalogo" className="py-16 bg-transparent">
        <div className="mx-auto max-w-[1480px] px-4">
          <div className="mb-10 rounded-[32px] border border-white/10 bg-gradient-to-br from-slate-950 via-[#090a11] to-[#11131d] px-6 py-6 shadow-[0_35px_65px_-28px_rgba(0,0,0,0.45)] sm:px-8 sm:py-8">
            <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
              <div className="max-w-5xl">
                <div className="flex flex-wrap items-center gap-3 text-sm text-slate-400 mb-3">
                  <span className="uppercase tracking-[0.36em]">Catálogo en tiempo real</span>
                  <span className="inline-flex h-2 w-2 rounded-full bg-blue-500" />
                  <span>
                    {lastUpdated
                      ? `Actualizado ${formatRelativeTime(lastUpdated)} — ${lastUpdated.toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' })}`
                      : 'Actualizando...'}
                  </span>
                </div>
                <h2 className="font-display text-3xl font-bold text-white sm:text-5xl lg:text-6xl leading-tight">
                  Streaming, música <span className="text-[#5db8ff] drop-shadow-[0_0_18px_rgba(93,184,255,0.45)]">Y Combos</span>
                </h2>

                <p className="mt-4 text-sm text-slate-300">
                  {isGamingTopupsTab
                    ? gamingTopupProducts.length
                    : isGiftCardsTab
                      ? giftCardProducts.length
                      : filtered.length + (category === 'all' ? gamingProducts.length : 0)} productos disponibles · stock verificado hoy
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="relative block">
                  <span className="sr-only">Buscar servicio</span>
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar servicio..."
                    className="w-full rounded-full border border-white/10 bg-white/5 py-3 pl-11 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </label>

                <label className="relative inline-flex w-full sm:w-auto sm:min-w-[10rem]">
                  <span className="sr-only">Filtrar productos destacados</span>
                  <select
                    value={sortOption}
                    onChange={(e) => setSortOption(e.target.value)}
                    className="w-full rounded-full border border-white/10 bg-white/5 px-5 py-3 pr-10 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 appearance-none"
                    aria-label="Filtro de catálogo por precio"
                  >
                    <option value="">Sin filtro</option>
                    <option value="Destacados">Destacados</option>
                    <option value="Menor precio">Menor precio</option>
                    <option value="Mayor precio">Mayor precio</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300" />
                </label>
              </div>
            </div>
          </div>

          <div className="mb-8 flex flex-wrap items-center gap-3 pb-2">
            {filters.map(f => {
              const active = category === f.value;
              const activeBackground = f.value === 'all' ? '#2563eb' : f.color;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setCategory(f.value)}
                  className={`rounded-2xl px-4 py-3 text-sm font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'text-white shadow-[0_0_20px_rgba(59,130,246,0.22)]'
                      : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                  style={active ? { backgroundColor: activeBackground, borderColor: activeBackground } : undefined}
                >
                  {f.label}
                </button>
              );
            })}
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

              {grouped.length === 0 && !(category === 'all' && gamingProducts.length > 0) ? (
                <div className="rounded-3xl border border-slate-700/30 bg-slate-800/10 p-8 text-center">
                  <h3 className="font-display font-semibold text-lg text-slate-300 mb-2">No hay productos disponibles</h3>
                  <p className="text-sm text-slate-400">Vuelve pronto para más contenido</p>
                </div>
              ) : (
                <>
                {grouped.length > 0 && (
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5 md:gap-3">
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
                      <CategoryDivider key={`divider-${categoryName}`} label={cat?.name ?? categoryName} color={cat?.color ?? '#64748b'} />,
                      ...items.map((item, i) => {
                        const toHookProduct = (p: Product) => ({ 
                          ...p, 
                          image: p.image_url,
                          price: getPrice(p.id, p.price)
                        });
                        return (
                          <ProductCard
                            key={`${item.representative.id}-${item.key}`}
                            product={toHookProduct(item.representative) as any}
                            variants={item.variants.map(toHookProduct) as any}
                            index={i}
                            activeSubsByServiceName={activeSubsByServiceName}
                          />
                        );
                      }),
                    ];
                  });
                })()
              ) : (
                // When showing a specific category, no dividers
                grouped.map((item, i) => {
                  const toHookProduct = (p: Product) => ({ 
                    ...p, 
                    image: p.image_url,
                    price: getPrice(p.id, p.price)
                  });
                  return (
                    <ProductCard
                      key={`${item.representative.id}-${item.key}`}
                      product={toHookProduct(item.representative) as any}
                      variants={item.variants.map(toHookProduct) as any}
                      index={i}
                      activeSubsByServiceName={activeSubsByServiceName}
                    />
                  );
                    })
                  )}
                </div>
                )}

                {category === 'all' && gamingTopupProducts.length > 0 && (
                  <>
                    <CategoryDivider label="Recargas Gaming" color="#22c55e" />
                    <GamingTopupGrid category="topup" />
                  </>
                )}

                {category === 'all' && giftCardProducts.length > 0 && (
                  <>
                    <CategoryDivider label="Gift Cards" color="#d946ef" />
                    <GamingTopupGrid category="gift_card" />
                  </>
                )}
                </>
              )}
            </>
          )}
        </div>
      </section>

      <TestimonialsSection />
    </>
  );
};

export default StandaloneCatalog;


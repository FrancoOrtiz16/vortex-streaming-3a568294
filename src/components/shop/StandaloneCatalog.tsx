import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import { fetchProfileWhatsAppPhone, saveProfileWhatsAppPhone } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import ProductCard from './ProductCard';
import { AdminPreviewBar } from '../AdminPreviewBar';
import { AlertCircle, Clock, Search } from 'lucide-react';
import { resolveSkinKey } from '@/lib/storeTheme';
import { Skeleton } from '@/components/ui/skeleton';
import { TestimonialsSection } from '@/components/shop/TestimonialsSection';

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
});

const CategoryDivider: React.FC<{ label: string; color: string }> = ({ label, color }) => {
  return (
    <div className="flex items-center gap-3" style={{ margin: '34px 0 16px' }}>
      <div className="flex items-center gap-2">
        <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.28em]" style={{ color }}>
          {label}
        </span>
      </div>
      <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,.06)' }} />
    </div>
  );
};

const GRID_CLASS =
  'grid grid-cols-2 gap-[10px] md:gap-[14px] md:[grid-template-columns:repeat(auto-fill,minmax(232px,1fr))]';

const CatalogEmptyState = () => (
  <div
    className="text-center"
    style={{
      padding: '56px 24px',
      borderRadius: '20px',
      border: '1px dashed hsl(220 15% 20%)',
      background: 'rgba(255,255,255,.015)',
    }}
  >
    <h3 className="font-display font-bold text-[17px] text-white">No hay productos disponibles</h3>
    <p className="mt-2 text-[13px]" style={{ color: 'rgba(255,255,255,.45)' }}>
      Vuelve pronto para más contenido
    </p>
  </div>
);

const StandaloneCatalog: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAdmin, user, session } = useAuth();
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const { refreshRate } = useCurrency();
  const { isReseller, getPrice } = useResellerPrice();
  
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | 'all'>('all');
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [profileCreatedAt, setProfileCreatedAt] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [isSavingOnboarding, setIsSavingOnboarding] = useState(false);
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [shouldAskName, setShouldAskName] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsText, setTermsText] = useState('');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [loadedAt] = useState<number>(() => Date.now());
  const [minutesAgo, setMinutesAgo] = useState(0);

  useEffect(() => {
    const tick = () => setMinutesAgo(Math.floor((Date.now() - loadedAt) / 60000));
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, [loadedAt]);

  // Detectar si estamos en modo previsualización admin
  const isAdminPreview = searchParams.get('preview') === 'admin' && isAdmin;

  const handleReturnToPanel = () => {
    // Volver al panel de administración
    window.history.back();
  };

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
      const { data, error: supabaseError } = await supabase
        .from('services')
        .select('id, name, price, image_url, description, category, badge, plan_type, sort_order, is_available, group_name, image_scale, account_type, tier_name')
        .eq('is_available', true)
        .order('sort_order', { ascending: true });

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

    const loadCatalog = async () => {
      if (!isMounted) return;
      setLoading(true);
      setError(null);

      if (!supabaseIsConfigured) {
        setError('Catálogo en modo de respaldo. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
        setProducts(fallbackProducts as unknown as Product[]);
        setLoading(false);
        setCategoriesLoading(false);
        return;
      }

      try {
        const [fresh, loadedCategories] = await Promise.all([fetchProducts(), fetchCategories()]);
        if (!isMounted) return;
        setProducts(fresh);
        setCategories(loadedCategories);
      } catch (err: any) {
        if (!isMounted) return;
        setError('No se pudo cargar el catálogo desde Supabase. Mostrando catálogo local de respaldo.');
        setProducts(fallbackProducts as unknown as Product[]);
      } finally {
        if (!isMounted) return;
        setLoading(false);
        setCategoriesLoading(false);
      }
    };

    loadCatalog();

    const channel = supabase
      .channel('standalone-catalog-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const newProduct = mapServiceToProduct(payload.new);
          if (newProduct.is_available) {
            setProducts(prev => [...prev, newProduct]);
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = mapServiceToProduct(payload.new);
          setProducts(prev => {
            if (!updated.is_available) {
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
          .select('created_at, display_name, email')
          .eq('user_id', user.id)
          .limit(1)
          .single();

        const phone = await fetchProfileWhatsAppPhone(user.id);
        setProfilePhone(phone);
        setProfileCreatedAt(data?.created_at || null);
        setDisplayName(data?.display_name || '');
        setPhoneInput(phone || '');

        const shouldPromptName = !data?.display_name || isLikelyEmailDerived(data.display_name);
        setShouldAskName(shouldPromptName);

        if (!phone && data?.created_at) {
          const created = new Date(data.created_at).getTime();
          const now = Date.now();
          const tenMinutes = 10 * 60 * 1000;
          if (now - created <= tenMinutes) {
            setShowWhatsAppModal(true);
          }
        }
      } catch (err) {
        console.warn('[StandaloneCatalog] Error loading profile', err);
      }
    };

    loadProfile();
  }, [user?.id]);

  useEffect(() => {
    if (!termsOpen) return;
    const fetchTerms = async () => {
      try {
        const { data } = await supabase
          .from('app_settings' as any)
          .select('value')
          .eq('key', 'terms_and_conditions')
          .maybeSingle();
        setTermsText((data as any)?.value ?? '');
      } catch {
        setTermsText('');
      }
    };
    fetchTerms();
  }, [termsOpen]);

  const catParam = searchParams.get('cat');
  useEffect(() => {
    if (!catParam) return;
    const validNames = categories.map((c) => c.name);
    if (catParam === 'all' || validNames.includes(catParam)) {
      setCategory(catParam);
    }
  }, [catParam, categories]);

  const handleSaveOnboarding = async () => {
    const trimmedName = displayName.trim();
    const trimmedPhone = phoneInput.trim();

    setNameError('');
    setPhoneError('');

    if (shouldAskName && trimmedName.length < 2) {
      setNameError('Tu nombre debe tener al menos 2 caracteres.');
      return;
    }

    if (!trimmedPhone) {
      setPhoneError('Ingresa tu número de WhatsApp.');
      return;
    }

    if (!user?.id || !session?.user?.id) {
      setPhoneError('No se pudo validar tu sesión.');
      return;
    }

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

      const { error: phoneErrorResult } = await saveProfileWhatsAppPhone(user.id, trimmedPhone);
      if (phoneErrorResult) throw phoneErrorResult;

      setProfilePhone(trimmedPhone);
      setPhoneInput(trimmedPhone);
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

  const filtered = category === 'all' ? products : products.filter(p => p.category === category);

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
  ];

  const toHookProduct = (p: Product) => ({
    ...p,
    image: p.image_url,
    price: getPrice(p.id, p.price),
    skin: resolveSkinKey(p.group_name || p.name),
  });

  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term
      ? grouped.filter((item) => {
          const rep = item.representative;
          return (
            (rep.group_name || rep.name).toLowerCase().includes(term) ||
            rep.name.toLowerCase().includes(term)
          );
        })
      : [...grouped];

    if (sortMode === 'price-asc') {
      list.sort((a, b) => getPrice(a.representative.id, a.representative.price) - getPrice(b.representative.id, b.representative.price));
    } else if (sortMode === 'price-desc') {
      list.sort((a, b) => getPrice(b.representative.id, b.representative.price) - getPrice(a.representative.id, a.representative.price));
    }

    return list;
  }, [grouped, search, sortMode, getPrice]);

  const useBands = category === 'all' && sortMode === 'featured' && search.trim() === '';

  const bands = useMemo(() => {
    if (!useBands) return [];

    const byCategory = new Map<string, GroupedItem[]>();
    visibleItems.forEach((item) => {
      const key = item.representative.category;
      const list = byCategory.get(key) || [];
      list.push(item);
      byCategory.set(key, list);
    });

    const order = categories.length ? categories.map((c) => c.name) : Array.from(byCategory.keys());
    const result: Array<{ label: string; color: string; items: GroupedItem[] }> = [];
    const leftovers: GroupedItem[] = [];

    order.forEach((categoryName) => {
      const items = byCategory.get(categoryName) || [];
      if (items.length === 0) return;
      // Una categoría solo tiene banda propia con 3 o más productos:
      // así evitamos filas de una sola tarjeta.
      if (items.length >= 3) {
        const cat = categories.find((c) => c.name === categoryName);
        result.push({ label: cat?.name ?? categoryName, color: cat?.color || '#64748b', items });
      } else {
        leftovers.push(...items);
      }
    });

    if (leftovers.length > 0) {
      result.push({ label: 'Música, diseño y combos', color: '#8b5cf6', items: leftovers });
    }

    return result;
  }, [useBands, visibleItems, categories]);

  const ProductCardSkeleton = () => (
    <div className="rounded-[20px] p-4 border border-white/10 bg-white/5 overflow-hidden">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div className="max-w-md w-full glass rounded-2xl p-6 text-center">
            <h3 className="font-display text-lg font-bold mb-2">
              {shouldAskName ? 'Completa tu perfil' : 'Te falta añadir un número de WhatsApp'}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              {shouldAskName
                ? 'Necesitamos tu nombre y tu número para continuar.'
                : 'Para procesar compras y recibir soporte necesitamos tu número de WhatsApp.'}
            </p>
            <div className="space-y-3 text-left">
              {shouldAskName && (
                <div>
                  <label className="text-xs text-muted-foreground mb-1.5 block">Tu nombre</label>
                  <input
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
                <label className="text-xs text-muted-foreground mb-1.5 block">Número de WhatsApp</label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+58 412 1234567"
                  className="w-full px-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
                />
                {phoneError && <p className="mt-1 text-xs text-red-400">{phoneError}</p>}
              </div>
            </div>
            <div className="flex gap-3 justify-center mt-5">
              <button
                onClick={handleSaveOnboarding}
                disabled={isSavingOnboarding}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
              >
                {isSavingOnboarding ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                onClick={() => setShowWhatsAppModal(false)}
                className="px-4 py-2 rounded-xl bg-secondary text-secondary-foreground"
              >
                Recordármelo luego
              </button>
            </div>
          </div>
        </div>
      )}

      <section id="catalogo" className="bg-transparent" style={{ paddingBottom: '56px' }}>
        <div className="mx-auto w-full max-w-[1480px] px-4 md:px-7">
          <div className="flex flex-wrap items-end justify-between gap-4 pt-14 pb-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,.45)' }}>
                Catálogo en tiempo real
              </p>
              <h2 className="mt-3 font-display text-[1.9rem] md:text-[2.2rem] font-bold text-white leading-[1.15] tracking-[-0.02em]">
                Streaming, música y <span className="neon-text">combos</span>
              </h2>
              <p className="mt-2 text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>
                {visibleItems.length} productos disponibles · stock verificado hoy
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11.5px]" style={{ color: 'rgba(255,255,255,.45)' }}>
              <Clock className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Actualizado hace {minutesAgo} min</span>
            </div>
          </div>

          <div
            className="catalog-toolbar sticky z-40 flex flex-wrap items-center justify-between gap-3"
            style={{
              top: 'var(--vx-header-h, 68px)',
              padding: '14px 0',
              borderBottom: '1px solid rgba(255,255,255,.06)',
              background: 'linear-gradient(rgba(6,7,12,.96), rgba(6,7,12,.86))',
              backdropFilter: 'blur(12px)',
            }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {filters.map((f) => {
                const active = category === f.value;
                return (
                  <button
                    key={f.value}
                    onClick={() => setCategory(f.value)}
                    aria-pressed={active}
                    className="rounded-[999px] px-3.5 py-2 text-[12.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(210_100%_55%)]"
                    style={
                      active
                        ? { background: 'rgba(255,255,255,.06)', border: `1px solid ${f.color}`, color: '#fff' }
                        : { background: 'rgba(255,255,255,.03)', border: '1px solid rgba(255,255,255,.06)', color: 'hsl(220 10% 55%)' }
                    }
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5" strokeWidth={2} style={{ color: 'rgba(255,255,255,.45)' }} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar servicio…"
                  aria-label="Buscar servicio"
                  className="h-9 w-[160px] md:w-[200px] rounded-[10px] pl-9 pr-3 text-[12.5px] text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(210_100%_55%)]"
                  style={{ background: 'rgba(255,255,255,.03)', border: '1px solid hsl(220 15% 20%)' }}
                />
              </label>
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                aria-label="Ordenar catálogo"
                className="h-9 rounded-[10px] px-3 text-[12.5px] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(210_100%_55%)]"
                style={{ background: 'rgba(255,255,255,.03)', border: '1px solid hsl(220 15% 20%)' }}
              >
                <option value="featured">Destacados</option>
                <option value="price-asc">Menor precio</option>
                <option value="price-desc">Mayor precio</option>
              </select>
            </div>
          </div>

          {error && grouped.length > 0 && (
            <div className="mt-6 rounded-[16px] border border-amber-500/30 bg-amber-500/5 p-6 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-amber-400 mb-3" strokeWidth={2} />
              <h3 className="font-display font-semibold text-[15px] text-amber-300">{error}</h3>
            </div>
          )}

          {visibleItems.length === 0 ? (
            <div className="mt-8">
              <CatalogEmptyState />
            </div>
          ) : useBands ? (
            bands.map((band) => (
              <div key={band.label}>
                <CategoryDivider label={band.label} color={band.color} />
                <div className={GRID_CLASS}>
                  {band.items.map((item, i) => (
                    <ProductCard
                      key={`${item.representative.id}-${item.key}`}
                      product={toHookProduct(item.representative) as any}
                      variants={item.variants.map(toHookProduct) as any}
                      index={i}
                    />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className={`${GRID_CLASS} mt-6`}>
              {visibleItems.map((item, i) => (
                <ProductCard
                  key={`${item.representative.id}-${item.key}`}
                  product={toHookProduct(item.representative) as any}
                  variants={item.variants.map(toHookProduct) as any}
                  index={i}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      <TestimonialsSection />

      <footer className="w-full py-6 flex justify-center">
        <button
          type="button"
          onClick={() => setTermsOpen(true)}
          className="text-[11px] uppercase tracking-[0.28em] text-white/45 hover:text-white transition-colors duration-150 underline underline-offset-2"
        >
          Términos y Condiciones
        </button>
      </footer>

      {termsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg glass rounded-2xl p-6 flex flex-col max-h-[80vh]">
            <h2 className="font-display font-bold text-lg mb-4 shrink-0">
              Términos y Condiciones
            </h2>
            <div className="flex-1 overflow-y-auto text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
              {termsText || 'Términos y condiciones no disponibles aún.'}
            </div>
            <button
              type="button"
              onClick={() => setTermsOpen(false)}
              className="mt-4 w-full py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity shrink-0"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default StandaloneCatalog;


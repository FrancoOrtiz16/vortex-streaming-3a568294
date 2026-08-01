import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import { fetchProfileWhatsAppPhone, saveProfileWhatsAppPhone } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import ProductCard from './ProductCard';
import { AdminPreviewBar } from '../AdminPreviewBar';
import { AlertCircle, Clock, Search } from 'lucide-react';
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

type SortMode = 'destacados' | 'menor' | 'mayor';

const MIN_ITEMS_FOR_OWN_BAND = 2;
const MERGED_BAND_COLOR = '#8b5cf6';

const isComboCategory = (name?: string | null) => /combo/i.test(name ?? '');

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

const CategoryDivider: React.FC<{ label: string; color: string }> = ({ label, color }) => (
  <div className="vx-grid-full flex items-center gap-3">
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      <span className="text-[10px] font-semibold uppercase tracking-[0.28em] text-white/35">{label}</span>
    </div>
    <div className="h-px flex-1 bg-white/10" />
  </div>
);

const StandaloneCatalog: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { isAdmin, user, session } = useAuth();
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const { refreshRate } = useCurrency();
  const { getPrice } = useResellerPrice();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('destacados');
  const [displayName, setDisplayName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [isSavingOnboarding, setIsSavingOnboarding] = useState(false);
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [shouldAskName, setShouldAskName] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsText, setTermsText] = useState('');

  const isAdminPreview = searchParams.get('preview') === 'admin' && isAdmin;

  const handleReturnToPanel = () => window.history.back();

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
      }
    };

    loadCatalog();

    const channel = supabase
      .channel('standalone-catalog-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const newProduct = mapServiceToProduct(payload.new);
          if (newProduct.is_available) setProducts(prev => [...prev, newProduct]);
        } else if (payload.eventType === 'UPDATE') {
          const updated = mapServiceToProduct(payload.new);
          setProducts(prev => {
            if (!updated.is_available) return prev.filter(p => p.id !== updated.id);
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
    void (async () => {
      try {
        await refreshRate();
      } catch (e) {
        console.warn('[StandaloneCatalog] refreshRate failed', e);
      }
    })();
  }, []);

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
        setDisplayName(data?.display_name || '');
        setPhoneInput(phone || '');
        setShouldAskName(!data?.display_name || isLikelyEmailDerived(data.display_name));

        if (!phone && data?.created_at) {
          const created = new Date(data.created_at).getTime();
          if (Date.now() - created <= 10 * 60 * 1000) setShowWhatsAppModal(true);
        }
      } catch (err) {
        console.warn('[StandaloneCatalog] Error loading profile', err);
      }
    };

    loadProfile();
  }, [user?.id]);

  useEffect(() => {
    if (!termsOpen) return;
    void (async () => {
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
    })();
  }, [termsOpen]);

  const catParam = searchParams.get('cat');
  useEffect(() => {
    if (!catParam) return;
    const validNames = categories.filter(c => !isComboCategory(c.name)).map(c => c.name);
    if (catParam === 'all' || validNames.includes(catParam)) setCategory(catParam);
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
        const { error: nameErrorResult } = await supabase
          .from('profiles')
          .update({ display_name: trimmedName })
          .eq('user_id', session.user.id);
        if ( nameErrorResult) throw nameErrorResult;
      }

      const { error: phoneErrorResult } = await saveProfileWhatsAppPhone(user.id, trimmedPhone);
      if (phoneErrorResult) throw phoneErrorResult;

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

  const catalogProducts = useMemo(
    () => products.filter(p => !isComboCategory(p.category)),
    [products]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    const byCategory = category === 'all'
      ? catalogProducts
      : catalogProducts.filter(p => p.category === category);
    if (!normalizedQuery) return byCategory;
    return byCategory.filter(p =>
      `${p.name} ${p.description} ${p.group_name ?? ''}`.toLowerCase().includes(normalizedQuery)
    );
  }, [catalogProducts, category, normalizedQuery]);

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

    singles.forEach(p => result.push({ key: p.id, representative: p, variants: [p] }));

    const priceOf = (item: GroupedItem) => Math.min(...item.variants.map(v => getPrice(v.id, v.price)));

    if (sort === 'menor') return [...result].sort((a, b) => priceOf(a) - priceOf(b));
    if (sort === 'mayor') return [...result].sort((a, b) => priceOf(b) - priceOf(a));

    return result.sort(
      (a, b) => (a.representative.orden_prioridad ?? 999) - (b.representative.orden_prioridad ?? 999)
    );
  }, [filtered, sort, getPrice]);

  const filters = [
    { label: 'Todo', value: 'all', color: 'hsl(210 100% 55%)' },
    ...categories
      .filter(c => !isComboCategory(c.name))
      .map(c => ({ label: c.name, value: c.name, color: c.color || '#64748b' })),
  ];

  const toHookProduct = (p: Product) => ({ ...p, image: p.image_url, price: getPrice(p.id, p.price) });

  const useBands = category === 'all' && sort === 'destacados' && !normalizedQuery && categories.length > 0;

  const bands = useMemo(() => {
    if (!useBands) return [];

    const byCategory = new Map<string, GroupedItem[]>();
    grouped.forEach(item => {
      const key = item.representative.category;
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key)!.push(item);
    });

    const own: { label: string; color: string; items: GroupedItem[] }[] = [];
    const merged: GroupedItem[] = [];
    const mergedNames: string[] = [];

    const take = (name: string, color: string) => {
      const items = byCategory.get(name) || [];
      if (items.length === 0) return;
      if (items.length >= MIN_ITEMS_FOR_OWN_BAND) {
        own.push({ label: name, color, items });
      } else {
        merged.push(...items);
        mergedNames.push(name);
      }
      byCategory.delete(name);
    };

    categories.filter(c => !isComboCategory(c.name)).forEach(c => take(c.name, c.color || '#64748b'));
    Array.from(byCategory.keys()).forEach(name => take(name, '#64748b'));

    if (merged.length > 0) {
      const label = mergedNames.length === 1 ? mergedNames[0] : 'Más servicios';
      own.push({ label, color: MERGED_BAND_COLOR, items: merged });
    }

    return own;
  }, [useBands, grouped, categories]);

  const renderCards = (items: GroupedItem[]) =>
    items.map((item, i) => (
      <ProductCard
        key={`${item.representative.id}-${item.key}`}
        product={toHookProduct(item.representative) as any}
        variants={item.variants.map(toHookProduct) as any}
        index={i}
      />
    ));

  const ProductCardSkeleton = () => (
    <div className="overflow-hidden rounded-[16px] border border-white/10 bg-white/5 p-4">
      <div className="mb-4 h-10 animate-pulse rounded-xl bg-white/10" />
      <div className="space-y-2">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-9 w-full rounded-xl" />
      </div>
    </div>
  );

  if (loading) {
    return (
      <>
        {isAdminPreview && <AdminPreviewBar onReturnToPanel={handleReturnToPanel} />}
        <section id="catalogo" className="vx-wrap vx-sec">
          <Skeleton className="h-11 w-72" />
          <Skeleton className="mt-3 h-4 w-56" />
          <div className="mb-6 mt-7 flex flex-wrap items-center gap-2">
            {[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-9 w-24 rounded-full" />)}
          </div>
          <div className="vx-grid">
            {Array.from({ length: 10 }).map((_, i) => <ProductCardSkeleton key={i} />)}
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {isAdminPreview && <AdminPreviewBar onReturnToPanel={handleReturnToPanel} />}

      {showWhatsAppModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="glass w-full max-w-md rounded-[20px] p-6 text-center">
            <h3 className="mb-2 font-display text-lg font-bold">
              {shouldAskName ? 'Completa tu perfil' : 'Te falta añadir un número de WhatsApp'}
            </h3>
            <p className="mb-4 text-sm" style={{ color: 'hsl(220 10% 55%)' }}>
              {shouldAskName
                ? 'Necesitamos tu nombre y tu número para continuar.'
                : 'Para procesar compras y recibir soporte necesitamos tu número de WhatsApp.'}
            </p>
            <div className="space-y-3 text-left">
              {shouldAskName && (
                <div>
                  <label className="mb-1.5 block text-xs" style={{ color: 'var(--text-subtle)' }}>Tu nombre</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="¿Cómo te llamamos?"
                    className="vx-focus w-full rounded-[12px] px-4 py-2.5 text-sm text-white transition-colors"
                    style={{ background: 'var(--surface-3)', border: '1px solid var(--hairline)' }}
                  />
                  {nameError && <p className="mt-1 text-xs text-red-400">{nameError}</p>}
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-xs" style={{ color: 'var(--text-subtle)' }}>Número de WhatsApp</label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+584121234567"
                  className="vx-focus w-full rounded-[12px] px-4 py-2.5 text-sm text-white transition-colors"
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--hairline)' }}
                />
                <p className="mt-1 text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Ingresa el número en formato internacional. Ejemplo: +584121234567
                </p>
                {phoneError && <p className="mt-1 text-xs text-red-400">{phoneError}</p>}
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                onClick={handleSaveOnboarding}
                disabled={isSavingOnboarding}
                className="vx-focus gradient-neon rounded-[12px] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {isSavingOnboarding ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                onClick={() => setShowWhatsAppModal(false)}
                className="vx-focus rounded-[12px] px-4 py-2.5 text-sm font-semibold text-white/80"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--hairline)' }}
              >
                Recordármelo luego
              </button>
            </div>
          </div>
        </div>
      )}

      <section id="catalogo" className="vx-wrap vx-sec">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <span className="vx-eyebrow">Catálogo en tiempo real</span>
            <h2 className="mt-2.5 font-display text-[1.7rem] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-[2rem] lg:text-[2.3rem]">
              Streaming, música y <span className="neon-text">combos</span>
            </h2>
            <p className="mt-2 text-[13.5px]" style={{ color: 'hsl(220 10% 55%)' }}>
              {catalogProducts.length} {catalogProducts.length === 1 ? 'producto disponible' : 'productos disponibles'} · stock verificado hoy
            </p>
          </div>
          <span className="hidden items-center gap-2 text-[12px] lg:flex" style={{ color: 'var(--text-subtle)' }}>
            <Clock size={13} />
            Actualizado en tiempo real
          </span>
        </div>

        <div className="catalog-toolbar -mx-4 mb-6 flex flex-wrap items-center gap-2.5 px-4 py-3.5 md:-mx-7 md:px-7">
          <div className="-mx-1 flex w-full gap-2 overflow-x-auto px-1 pb-0.5 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0">
            {filters.map(f => {
              const active = category === f.value;
              return (
                <button
                  key={f.value}
                  onClick={() => setCategory(f.value)}
                  aria-pressed={active}
                  className="flex-shrink-0 rounded-full px-3.5 py-2 text-[12.5px] font-semibold transition-colors duration-150"
                  style={
                    active
                      ? { backgroundColor: f.color, color: '#ffffff', border: '1px solid transparent' }
                      : { background: 'var(--surface-3)', border: '1px solid var(--hairline)', color: 'rgba(255,255,255,0.7)' }
                  }
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-[200px] sm:flex-none">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar servicio…"
                aria-label="Buscar servicio"
                className="h-9 w-full rounded-[10px] pl-8 pr-3 text-[12.5px] text-white placeholder:text-white/40"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--hairline)' }}
              />
            </label>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              aria-label="Ordenar catálogo"
              className="h-9 flex-shrink-0 rounded-[10px] px-3 text-[12.5px] text-white"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--hairline)' }}
            >
              <option value="destacados">Destacados</option>
              <option value="menor">Menor precio</option>
              <option value="mayor">Mayor precio</option>
            </select>
          </div>
        </div>

        {error && grouped.length > 0 && (
          <div className="mb-5 rounded-[16px] border border-amber-500/30 bg-amber-500/5 p-5 text-center">
            <AlertCircle className="mx-auto mb-2.5 h-7 w-7 text-amber-400" />
            <h3 className="font-display text-[15px] font-semibold text-amber-300">{error}</h3>
          </div>
        )}

        {grouped.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-white/15 bg-white/[0.015] px-6 py-14 text-center">
            <h3 className="mb-1.5 font-display text-[18px] font-bold text-white">No hay productos disponibles</h3>
            <p className="text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>
              {normalizedQuery ? 'Prueba con otro término de búsqueda.' : 'Vuelve pronto para más contenido'}
            </p>
          </div>
        ) : useBands ? (
          <div className="flex flex-col gap-7">
            {bands.map(band => (
              <div key={band.label} className="vx-grid">
                <CategoryDivider label={band.label} color={band.color} />
                {renderCards(band.items)}
              </div>
            ))}
          </div>
        ) : (
          <div className="vx-grid">{renderCards(grouped)}</div>
        )}
      </section>

      <TestimonialsSection />

      <div className="flex w-full justify-center pb-2 pt-4">
        <button
          type="button"
          onClick={() => setTermsOpen(true)}
          className="vx-focus text-[11px] uppercase tracking-[0.28em] text-white/45 underline underline-offset-2 transition-colors duration-150 hover:text-white"
        >
          Términos y Condiciones
        </button>
      </div>

      {termsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="glass flex max-h-[80vh] w-full max-w-lg flex-col rounded-[20px] p-6">
            <h2 className="mb-4 shrink-0 font-display text-lg font-bold">Términos y Condiciones</h2>
            <div className="flex-1 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'hsl(220 10% 55%)' }}>
              {termsText || 'Términos y condiciones no disponibles aún.'}
            </div>
            <button
              type="button"
              onClick={() => setTermsOpen(false)}
              className="vx-focus gradient-neon mt-4 w-full shrink-0 rounded-[12px] py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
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

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';

type CurrencyCode = 'USD' | 'VES';

interface CurrencyContextValue {
  currency: CurrencyCode;
  rate: number;
  purchaseRate: number;
  loadingRate: boolean;
  setCurrency: (currency: CurrencyCode) => void;
  refreshRate: () => Promise<void>;
  convertToVES: (usd: number) => number;
  formatMoney: (value: number, currency?: CurrencyCode) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | undefined>(undefined);

const CURRENCY_STORAGE_KEY = 'vortex_currency_v1';
// Fallback inicial si aún no hay valor cargado de la BD
const FALLBACK_RATE = 95;

const parseCurrency = (value: string | null): CurrencyCode => {
  return value === 'VES' ? 'VES' : 'USD';
};

const formatMoneyValue = (value: number, currency: CurrencyCode = 'USD') => {
  if (currency === 'VES') {
    return `${value.toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} Bs.`;
  }

  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState<CurrencyCode>(() => {
    if (typeof window === 'undefined') return 'USD';
    return parseCurrency(window.localStorage.getItem(CURRENCY_STORAGE_KEY));
  });
  const [rate, setRate] = useState<number>(FALLBACK_RATE);
  const [loadingRate, setLoadingRate] = useState<boolean>(true);
  const [promotion, setPromotion] = useState<{ rate: number; endsAt: string } | null>(null);

  const refreshPromotion = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_ves_checkout_rates');
    if (error) return;
    const row = data?.[0];
    setPromotion(row?.promotion_ends_at && row.purchase_rate
      ? { rate: row.purchase_rate, endsAt: row.promotion_ends_at } : null);
  }, []);

  useEffect(() => {
    if (!promotion) return;
    const remaining = Date.parse(promotion.endsAt) - Date.now();
    const timer = window.setTimeout(() => {
      if (Date.parse(promotion.endsAt) <= Date.now()) setPromotion(null);
      else void refreshPromotion();
    }, Math.min(Math.max(0, remaining), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [promotion, refreshPromotion]);

  useEffect(() => {
    let cancelled = false;

    // Limpia cualquier tasa antigua almacenada sin expiración
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('vortex_usd_ves_rate_v1');
      } catch {
        // ignore
      }
    }

    const applyRate = (raw: unknown) => {
      const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        setRate(parsed);
      }
    };

    (async () => {
      try {
        const { data } = await supabase
          .from('app_settings')
          .select('value')
          .eq('key', 'usd_ves_rate')
          .maybeSingle();
        if (!cancelled && data) applyRate((data as any).value);
      } catch (err) {
        console.warn('[Currency] Error cargando tasa', err);
      } finally {
        if (!cancelled) setLoadingRate(false);
      }
    })();
    void refreshPromotion();

    const channel = supabase
      .channel('app_settings_rate')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.usd_ves_rate' },
        (payload: any) => {
          const newVal = payload?.new?.value;
          if (newVal !== undefined) applyRate(newVal);
          void refreshPromotion();
        },
      )
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.usd_ves_rate_promotion',
      }, () => void refreshPromotion())
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [refreshPromotion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
  }, [currency]);

  const refreshRate = useCallback(async () => {
    void refreshPromotion();
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'usd_ves_rate')
        .maybeSingle();
      const rawValue = (data as any)?.value;
      const parsed = typeof rawValue === 'number' ? rawValue : parseFloat(String(rawValue ?? ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        setRate(parsed);
      }
    } catch (err) {
      console.warn('[Currency] Error refrescando tasa', err);
    }
  }, [refreshPromotion]);

  const value = useMemo(
    () => ({
      currency,
      rate,
      purchaseRate: promotion && Date.parse(promotion.endsAt) > Date.now() ? Math.min(rate, promotion.rate) : rate,
      loadingRate,
      setCurrency: setCurrencyState,
      refreshRate,
      convertToVES: (usd: number) => usd * rate,
      formatMoney: formatMoneyValue,
    }),
    [currency, rate, promotion, loadingRate, refreshRate],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error('useCurrency must be used within CurrencyProvider');
  }
  return context;
}

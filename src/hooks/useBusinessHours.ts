import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getVETTimeMinutes } from '@/lib/trafficLightUtils';

const DEFAULT_OPEN = '08:00';
const DEFAULT_CLOSE = '20:00';

export function parseTimeToMinutes(value: string | null | undefined, fallback: number): number {
  if (!value) return fallback;
  const [h, m] = value.split(':');
  const hour = Number(h);
  const minute = Number(m);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return fallback;
  return Math.max(0, Math.min(23, hour)) * 60 + Math.max(0, Math.min(59, minute));
}

export function formatTimeLabel(value: string): string {
  const minutes = parseTimeToMinutes(value, 0);
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/**
 * Determina si el negocio está abierto. El cierre exacto ya cuenta como cerrado.
 * Soporta horarios que cruzan medianoche (ej. 20:00 → 02:00).
 */
export function isWithinBusinessHours(openMinutes: number, closeMinutes: number, nowMinutes: number): boolean {
  if (openMinutes === closeMinutes) return true; // 24 horas
  if (openMinutes < closeMinutes) {
    return nowMinutes >= openMinutes && nowMinutes < closeMinutes;
  }
  return nowMinutes >= openMinutes || nowMinutes < closeMinutes;
}

interface BusinessHoursState {
  enabled: boolean;
  open: string;
  close: string;
  loading: boolean;
}

export function useBusinessHours() {
  const [state, setState] = useState<BusinessHoursState>({
    enabled: false,
    open: DEFAULT_OPEN,
    close: DEFAULT_CLOSE,
    loading: true,
  });
  const [nowMinutes, setNowMinutes] = useState(() => getVETTimeMinutes());

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .in('key', ['business_hours_enabled', 'business_hours_open', 'business_hours_close']);

      if (!active) return;
      const rows = (data as any[] | null) || [];
      const get = (key: string) => rows.find(r => r.key === key)?.value as string | undefined;
      setState({
        enabled: String(get('business_hours_enabled') ?? 'false').toLowerCase() === 'true',
        open: get('business_hours_open') || DEFAULT_OPEN,
        close: get('business_hours_close') || DEFAULT_CLOSE,
        loading: false,
      });
    };

    load();

    const channel = supabase
      .channel('business-hours-settings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        payload => {
          const key = (payload.new as any)?.key;
          if (key && String(key).startsWith('business_hours_')) load();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMinutes(getVETTimeMinutes()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  return useMemo(() => {
    const openMinutes = parseTimeToMinutes(state.open, parseTimeToMinutes(DEFAULT_OPEN, 480));
    const closeMinutes = parseTimeToMinutes(state.close, parseTimeToMinutes(DEFAULT_CLOSE, 1200));
    const isOpen = isWithinBusinessHours(openMinutes, closeMinutes, nowMinutes);
    return {
      loading: state.loading,
      enabled: state.enabled,
      openLabel: formatTimeLabel(state.open),
      closeLabel: formatTimeLabel(state.close),
      isOpen,
      isClosed: state.enabled && !state.loading && !isOpen,
    };
  }, [state, nowMinutes]);
}

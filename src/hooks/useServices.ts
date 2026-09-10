import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

export interface Service {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  badge: string | null;
  plan_type: string;
  duration_days: number | null;
  is_available: boolean;
  sort_order: number;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
}

interface UseServicesOptions {
  includeUnavailable?: boolean;
}

export function useServices(options: UseServicesOptions = {}) {
  const { includeUnavailable = false } = options;
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchServices = async () => {
      const loadTimeout = setTimeout(() => {
        if (loading) setLoading(false);
      }, 3000);

      try {
        const query = supabase
          .from('services')
          .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, is_renewable, color, secondary_color')
          .order('sort_order');

        if (!includeUnavailable) {
          query.eq('is_available', true).eq('is_upcoming', false);
        }

        const withRenewable = await query;
        let data: Array<Record<string, unknown>> | null = withRenewable.data;
        let error = withRenewable.error;

        // `is_renewable` puede no existir todavía si la migración no se
        // corrió a mano en el editor SQL — se reintenta sin ella.
        if (error && isSchemaCacheMissingColumnError(error)) {
          const fallbackQuery = supabase
            .from('services')
            .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, color, secondary_color')
            .order('sort_order');
          if (!includeUnavailable) {
            fallbackQuery.eq('is_available', true).eq('is_upcoming', false);
          }
          const fallback = await fallbackQuery;
          data = (fallback.data ?? []).map((row) => ({ ...row, is_renewable: true }));
          error = fallback.error;
        }

        if (!isMounted) return;
        if (error) {
          console.error('[useServices] Silent error catch:', error);
          setServices([]);
        } else {
          setServices((data as unknown as Service[]) || []);
        }
      } catch (err) {
        console.error('[useServices] Fetch crash prevented:', err);
      } finally {
        if (isMounted) setLoading(false);
        clearTimeout(loadTimeout);
      }
    };

    fetchServices();

    const channel = supabase
      .channel('services-hook-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        () => {
          // Debounce: una ráfaga de cambios seguidos no debe apilar un fetch
          // nuevo por cada evento.
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            if (isMounted) fetchServices();
          }, 500);
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  return { services, loading };
}

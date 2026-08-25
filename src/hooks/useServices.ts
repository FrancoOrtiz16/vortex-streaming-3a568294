import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface Service {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  badge: string | null;
  plan_type: string;
  is_available: boolean;
  sort_order: number;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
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
    const fetchServices = async () => {
      const loadTimeout = setTimeout(() => {
        if (loading) setLoading(false);
      }, 3000);

      try {
        const query = supabase
          .from('services')
          .select('id, name, description, price, category, image_url, badge, plan_type, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, color, secondary_color')
          .order('sort_order');

        if (!includeUnavailable) {
          query.eq('is_available', true).eq('is_upcoming', false);
        }

        const { data, error } = await query;

        if (error) {
          console.error('[useServices] Silent error catch:', error);
          setServices([]);
        } else {
          setServices((data as unknown as Service[]) || []);
        }
      } catch (err) {
        console.error('[useServices] Fetch crash prevented:', err);
      } finally {
        setLoading(false);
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
          fetchServices();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return { services, loading };
}

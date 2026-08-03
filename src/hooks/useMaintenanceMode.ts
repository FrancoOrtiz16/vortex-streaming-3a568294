import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Lee la bandera global de mantenimiento desde la base de datos
 * mediante la función segura `is_maintenance_mode()`.
 */
export function useMaintenanceMode() {
  const [maintenance, setMaintenance] = useState(false);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    try {
      const { data, error } = await (supabase as any).rpc('is_maintenance_mode');
      if (error) throw error;
      setMaintenance(data === true);
    } catch {
      // Ante fallo de red no bloqueamos el sitio
      setMaintenance(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();

    const channel = supabase
      .channel('maintenance-mode-flag')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.maintenance_mode' },
        () => { void check(); },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [check]);

  return { maintenance, checking, recheck: check };
}
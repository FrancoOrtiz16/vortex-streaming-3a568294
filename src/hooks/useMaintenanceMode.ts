import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { setMaintenanceActive } from '@/lib/maintenanceStore';

// MaintenanceGuard no renderiza nada mientras `checking` es true. Si el RPC
// se queda colgado (red, backend caído, etc.) sin resolver ni rechazar nunca,
// toda la app queda en pantalla negra para siempre. Este timeout garantiza
// que el sitio siga funcionando aunque la consulta nunca vuelva.
const MAINTENANCE_CHECK_TIMEOUT_MS = 4000;

/**
 * Lee la bandera global de mantenimiento desde la base de datos
 * mediante la función segura `is_maintenance_mode()`.
 */
export function useMaintenanceMode() {
  const [maintenance, setMaintenance] = useState(false);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.warn('[MaintenanceMode] Timeout consultando is_maintenance_mode(); se asume sin mantenimiento');
      setMaintenance(false);
      setChecking(false);
    }, MAINTENANCE_CHECK_TIMEOUT_MS);

    try {
      const { data, error } = await (supabase as any).rpc('is_maintenance_mode');
      if (error) throw error;
      if (settled) return;
      setMaintenance(data === true);
      setMaintenanceActive(data === true);
    } catch {
      // Ante fallo de red no bloqueamos el sitio
      if (!settled) setMaintenance(false);
    } finally {
      if (!settled) {
        settled = true;
        setChecking(false);
      }
      clearTimeout(timeout);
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
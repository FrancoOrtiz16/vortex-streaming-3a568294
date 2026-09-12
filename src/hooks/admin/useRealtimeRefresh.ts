import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Fuente única para "refrescar esta sección cuando cambie la base".
 *
 * Antes cada sección del panel admin resolvía esto por su cuenta (o
 * directamente no lo resolvía y sólo cargaba una vez al montar), así que
 * unas pantallas se actualizaban solas y otras se quedaban con datos
 * viejos hasta recargar. Este hook centraliza el patrón: un canal por
 * sección, todas las tablas que le interesan, y un debounce para que una
 * ráfaga de cambios (ej. aprobar un pago que toca 3 tablas) dispare un
 * solo refetch.
 *
 * Importante: la tabla tiene que estar en la publicación
 * `supabase_realtime` (ver migración 20260912_realtime_admin_tables.sql),
 * si no el canal se conecta pero nunca recibe eventos.
 */
export function useRealtimeRefresh(
  channelName: string,
  tables: string[],
  onChange: () => void,
  options?: { enabled?: boolean; debounceMs?: number },
) {
  const enabled = options?.enabled ?? true;
  const debounceMs = options?.debounceMs ?? 400;
  const callbackRef = useRef(onChange);
  callbackRef.current = onChange;

  const tablesKey = tables.join(',');

  useEffect(() => {
    if (!enabled || !tablesKey) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        callbackRef.current();
      }, debounceMs);
    };

    let channel = supabase.channel(`${channelName}-${Math.random().toString(36).slice(2, 8)}`);
    tablesKey.split(',').forEach((table) => {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
    });
    channel.subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [channelName, tablesKey, enabled, debounceMs]);
}

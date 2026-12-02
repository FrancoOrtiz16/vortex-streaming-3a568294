import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { useServices, type Service } from '@/hooks/useServices';
import { useProviderStockMap } from '@/hooks/useProviderStockMap';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { refetchServices } from '@/lib/shop/servicesStore';
import { FilterChip } from './FilterChip';

type StockFilter = 'all' | 'on' | 'off' | 'no_quota';

/**
 * Admin → Stock → "Productos de la tienda": cada producto del catálogo con
 * su interruptor "En stock". Apagado (services.manual_out_of_stock) = se ve
 * "Agotado" en la tienda y no se puede comprar, sin importar el cupo de las
 * cuentas de proveedor (ver 20261108020000_manual_out_of_stock.sql). Un
 * combo que incluye un producto apagado también queda agotado.
 */
export function StoreProductsStockPanel() {
  const { services, loading } = useServices({ includeUnavailable: true });
  // Mismo cupo que usa la tienda (get_public_stock, por nombre de servicio).
  const stockMap = useProviderStockMap();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [readyIds, setReadyIds] = useState<Set<string> | null>(null);
  const refreshReadiness = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_immediate_delivery_services');
    const ready = error ? null : new Set(data.map((row) => row.service_id));
    setReadyIds(ready);
    return ready;
  }, []);

  useEffect(() => {
    void refreshReadiness();
    const timer = window.setInterval(() => void refreshReadiness(), 30000);
    window.addEventListener('focus', refreshReadiness);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshReadiness);
    };
  }, [refreshReadiness]);


  const quotaOf = (service: Service): number | null => {
    const key = service.name.trim().toLowerCase();
    return stockMap.has(key) ? stockMap.get(key) ?? 0 : null;
  };

  const counts = useMemo(() => ({
    all: services.length,
    on: services.filter((s) => !s.manual_out_of_stock).length,
    off: services.filter((s) => s.manual_out_of_stock).length,
    no_quota: services.filter((s) => !s.manual_out_of_stock && (quotaOf(s) ?? 1) <= 0).length,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [services, stockMap]);

  // Agrupados por familia (group_name, la misma que agrupa las tarjetas de
  // la tienda) o, si no tiene, por categoría; ordenados alfabéticamente.
  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = services.filter((s) => {
      if (filter === 'on' && s.manual_out_of_stock) return false;
      if (filter === 'off' && !s.manual_out_of_stock) return false;
      if (filter === 'no_quota' && (s.manual_out_of_stock || (quotaOf(s) ?? 1) > 0)) return false;
      if (!term) return true;
      return [s.name, s.group_name, s.plan_type, s.account_type, s.tier_name, s.category]
        .some((value) => (value ?? '').toLowerCase().includes(term));
    });
    const byGroup = new Map<string, Service[]>();
    matches.forEach((s) => {
      const key = s.group_name?.trim() || (s.category === 'Combos' ? 'Combos' : s.name);
      byGroup.set(key, [...(byGroup.get(key) ?? []), s]);
    });
    return Array.from(byGroup.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, rows]) => ({
        name,
        rows: rows.sort((a, b) => a.name.localeCompare(b.name) || (a.sort_order ?? 0) - (b.sort_order ?? 0)),
      }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, stockMap, search, filter]);

  const handleToggle = async (service: Service, inStock: boolean) => {
    setSavingId(service.id);
    const { error } = await supabase
      .from('services')
      .update({ manual_out_of_stock: !inStock } as never)
      .eq('id', service.id);
    setSavingId(null);
    if (error) {
      toast.error(isSchemaCacheMissingColumnError(error)
        ? 'Falta correr la migración 20261108020000_manual_out_of_stock.sql en el SQL Editor de Supabase.'
        : `No se pudo guardar: ${error.message}`);
      return;
    }
    toast.success(inStock ? `${service.name}: en stock` : `${service.name}: agotado (también los combos que lo incluyen)`);
    void refetchServices('full');
    void refreshReadiness();
  };

  async function setAutomaticDelivery(service: Service, enabled: boolean) {
    setSavingId(service.id);
    try {
      const { error } = await supabase.from('services')
        .update({ automatic_delivery: enabled }).eq('id', service.id)
        .select('automatic_delivery').single();
      if (error) throw error;
      const [, ready] = await Promise.all([refetchServices('full'), refreshReadiness()]);
      if (!enabled) toast.success('Entrega manual seleccionada');
      else if (ready?.has(service.id)) toast.success('Entrega inmediata disponible');
      else toast.info('Entrega automática activada. Verifica los cupos y las condiciones del plan.');

    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudo guardar el modo de entrega');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {!loading && services.length > 0 && !services.some((service) => service.automatic_delivery) && (
        <p className="admin-card p-3 text-sm text-muted-foreground">
          Activa la entrega automática en los planes que venderás con perfiles de proveedor. El catálogo los muestra como inmediatos cuando tienen cupo vigente.
        </p>
      )}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>Todos ({counts.all})</FilterChip>
          <FilterChip active={filter === 'on'} onClick={() => setFilter('on')}>En stock ({counts.on})</FilterChip>
          <FilterChip active={filter === 'off'} onClick={() => setFilter('off')}>Apagados ({counts.off})</FilterChip>
          <FilterChip active={filter === 'no_quota'} onClick={() => setFilter('no_quota')}>Sin cupo ({counts.no_quota})</FilterChip>
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto, plan o tipo…"
            className="inl pl-8"
            aria-label="Buscar producto"
          />
        </div>
      </div>

      {loading ? (
        <div className="admin-card p-6 text-center text-sm text-muted-foreground">Cargando...</div>
      ) : groups.length === 0 ? (
        <div className="admin-card p-6 text-center text-sm text-muted-foreground">No hay productos que coincidan.</div>
      ) : (
        groups.map((group) => (
          <div key={group.name} className="admin-table-card">
            <div className="card-header">
              <span className="font-semibold text-sm">{group.name}</span>
              <span className="text-xs text-muted-foreground tnum">
                {group.rows.filter((s) => !s.manual_out_of_stock).length}/{group.rows.length} en stock
              </span>
            </div>
            <ul className="divide-y divide-[var(--admin-border)]">
              {group.rows.map((service) => {
                const quota = quotaOf(service);
                const inStock = !service.manual_out_of_stock;
                const detail = [service.plan_type, service.account_type, service.tier_name].filter(Boolean).join(' · ');
                return (
                  <li key={service.id} className={`flex items-center gap-3 px-4 py-3 ${inStock ? '' : 'opacity-70'}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium truncate">{service.name}</span>
                        {!service.is_available && <span className="status-chip neutral">Oculto en tienda</span>}
                        {service.is_upcoming && <span className="status-chip info">Próximamente</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground truncate">
                        {detail || service.category}
                        {quota !== null && (
                          <span className={quota > 0 ? '' : 'text-[#f87171]'}> · cupo de cuentas: {quota > 0 ? `${quota} libre${quota === 1 ? '' : 's'}` : 'sin cupo'}</span>
                        )}
                      </div>
                    </div>
                    {service.automatic_delivery !== undefined && (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          Entrega automática
                          {service.automatic_delivery && readyIds && (
                            <span className="block">{readyIds.has(service.id) ? 'Disponible ahora' : 'Sin disponibilidad inmediata'}</span>
                          )}
                        </span>
                        <Switch checked={service.automatic_delivery} disabled={savingId === service.id}
                          onCheckedChange={(checked) => void setAutomaticDelivery(service, checked)}
                          aria-label={`Entrega automática de ${service.name}`} />
                      </label>
                    )}
                    <span className={`status-chip shrink-0 ${inStock ? 'success' : 'danger'}`}>
                      {inStock ? 'En stock' : 'Agotado'}
                    </span>
                    <Switch
                      checked={inStock}
                      disabled={savingId === service.id}
                      onCheckedChange={(checked) => void handleToggle(service, checked)}
                      aria-label={`${service.name}: ${inStock ? 'apagar (marcar agotado)' : 'encender (marcar en stock)'}`}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}

      <p className="text-[11px] text-muted-foreground">
        Apagado = se ve "Agotado" en la tienda y no se puede comprar, aunque haya cupo en las cuentas. Las renovaciones
        de clientes que ya lo tienen siguen funcionando. "Sin cupo" son productos encendidos cuyas cuentas de proveedor
        no tienen perfiles libres (la tienda ya los muestra agotados).
      </p>
    </div>
  );
}

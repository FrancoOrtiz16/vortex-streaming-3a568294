import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Gamepad2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { FilterChip } from './FilterChip';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

type GamingProviderCost = Tables<'gaming_provider_costs'>;
type GamingProduct = Tables<'gaming_products'>;
type GamingTopupOrder = Tables<'gaming_topup_orders'>;

const formatUsd = (value: number) => `$${value.toFixed(2)}`;

const emptyCost: Omit<GamingProviderCost, 'id' | 'created_at' | 'updated_at' | 'owner_id' | 'linked_order_id'> = {
  gaming_product_id: '',
  cost_per_unit: 0,
  is_active: true,
  notes: null,
};

export function GamingProviderCostsSection() {
  const [costs, setCosts] = useState<GamingProviderCost[]>([]);
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [orders, setOrders] = useState<GamingTopupOrder[]>([]);
  const [editing, setEditing] = useState<GamingProviderCost | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'purchase' | 'generic'>('all');
  const originalCostRef = useRef<Record<string, number>>({});

  const fetchData = async () => {
    const [
      { data: costsData, error: costsError },
      { data: productsData, error: productsError },
      { data: ordersData, error: ordersError },
    ] = await Promise.all([
      supabase.from('gaming_provider_costs').select('*').order('created_at', { ascending: false }),
      supabase.from('gaming_products').select('*').order('game_name', { ascending: true }),
      supabase
        .from('gaming_topup_orders')
        .select('id, order_code, product_name, unit_price, custom_price, quantity, status, gaming_product_id'),
    ]);

    if (costsError) {
      toast.error('Error cargando costos de proveedor gaming');
      setCosts([]);
      return;
    }

    let finalCosts = (costsData as GamingProviderCost[]) || [];
    const finalOrders = ordersError ? [] : ((ordersData as GamingTopupOrder[]) || []);

    if (!productsError) {
      setProducts((productsData as GamingProduct[]) || []);
    }

    // Compras ya aprobadas/entregadas que todavía no tienen ningún costo
    // ligado — por ejemplo, pedidos de antes de que esto se generara
    // automáticamente al aprobar (ver approveGamingOrder). Se crean acá
    // mismo para que nunca falte cargarles el costo real.
    const costedOrderIds = new Set(finalCosts.map((c) => c.linked_order_id).filter(Boolean));
    const missingCostOrders = finalOrders.filter(
      (o) => (o.status === 'processing' || o.status === 'delivered') && o.gaming_product_id && !costedOrderIds.has(o.id)
    );

    if (missingCostOrders.length > 0) {
      const { data: backfilled, error: backfillError } = await supabase
        .from('gaming_provider_costs')
        .insert(
          missingCostOrders.map((o) => ({
            gaming_product_id: o.gaming_product_id as string,
            linked_order_id: o.id,
            cost_per_unit: 0,
            is_active: true,
          }))
        )
        .select('*');

      if (backfillError) {
        console.error('[GamingProviderCostsSection] Error sincronizando compras sin costo:', backfillError);
      } else if (backfilled) {
        finalCosts = [...(backfilled as GamingProviderCost[]), ...finalCosts];
      }
    }

    setCosts(finalCosts);
    setOrders(finalOrders);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchData();
      setLoading(false);
    };
    void load();
  }, []);

  useRealtimeRefresh('admin-gaming-provider-costs', ['gaming_provider_costs', 'gaming_topup_orders', 'gaming_products'], () => {
    void fetchData();
  });

  const productById = useMemo(() => {
    const map = new Map<string, GamingProduct>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const orderById = useMemo(() => {
    const map = new Map<string, GamingTopupOrder>();
    orders.forEach((o) => map.set(o.id, o));
    return map;
  }, [orders]);

  const filteredCosts = useMemo(() => {
    if (sourceFilter === 'all') return costs;
    return costs.filter((c) =>
      sourceFilter === 'purchase' ? Boolean(c.linked_order_id) : !c.linked_order_id
    );
  }, [costs, sourceFilter]);

  const purchaseCostsCount = useMemo(() => costs.filter((c) => c.linked_order_id).length, [costs]);
  const genericCostsCount = costs.length - purchaseCostsCount;

  const totalProfit = useMemo(() => {
    return costs.reduce((sum, cost) => {
      const order = cost.linked_order_id ? orderById.get(cost.linked_order_id) : undefined;
      if (!order) return sum;
      const salePrice = (order.custom_price ?? order.unit_price) * order.quantity;
      // cost_per_unit es el costo de UNA unidad (mismo campo que se usa para
      // costos genéricos) — para un pedido con quantity>1 hay que
      // multiplicarlo, si no la ganancia queda inflada por el costo de las
      // unidades extra nunca restado. La vista de reseller (ResellerGamingOrders.tsx)
      // ya lo hace así para el mismo concepto.
      return sum + (salePrice - Number(cost.cost_per_unit) * order.quantity);
    }, 0);
  }, [costs, orderById]);

  const startCreate = () => {
    setEditing({ ...emptyCost, gaming_product_id: products[0]?.id ?? '' } as GamingProviderCost);
  };

  const handleCancel = () => setEditing(null);

  const handleSave = async (record?: GamingProviderCost) => {
    const target = record ?? editing;
    if (!target) return;
    if (!target.gaming_product_id) {
      toast.error('Selecciona un producto');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        gaming_product_id: target.gaming_product_id,
        cost_per_unit: target.cost_per_unit ?? 0,
        is_active: target.is_active ?? true,
        notes: target.notes,
      };

      if (target.id) {
        const { error } = await supabase.from('gaming_provider_costs').update(payload).eq('id', target.id);
        if (error) throw error;
        toast.success('Costo actualizado');
      } else {
        const { error } = await supabase.from('gaming_provider_costs').insert(payload);
        if (error) throw error;
        toast.success('Costo creado');
      }

      await fetchData();
      if (!record) setEditing(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al guardar costo';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cost: GamingProviderCost) => {
    const confirmed = window.confirm('¿Eliminar este costo de proveedor?');
    if (!confirmed) return;

    const { error } = await supabase.from('gaming_provider_costs').delete().eq('id', cost.id);
    if (error) {
      toast.error('No se pudo eliminar');
      return;
    }
    toast.success('Costo eliminado');
    await fetchData();
  };

  const handleInlineCostChange = (costId: string, value: string) => {
    const parsed = parseFloat(value);
    setCosts((prev) =>
      prev.map((c) => (c.id === costId ? { ...c, cost_per_unit: Number.isNaN(parsed) ? 0 : parsed } : c)),
    );
  };

  const handleInlineCostFocus = (cost: GamingProviderCost) => {
    originalCostRef.current[cost.id] = Number(cost.cost_per_unit);
  };

  const handleInlineCostBlur = async (cost: GamingProviderCost) => {
    const original = originalCostRef.current[cost.id];
    delete originalCostRef.current[cost.id];
    if (original === undefined || original === Number(cost.cost_per_unit)) return;
    await handleSave(cost);
  };

  const totalMonthlyCost = costs.filter((c) => c.is_active).reduce((sum, c) => sum + Number(c.cost_per_unit), 0);

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Costos Proveedor Gaming</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Lo que te cuesta cada unidad al comprarla en la plataforma del proveedor mayorista.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          disabled={products.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Nuevo costo
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Costo total activo" value={formatUsd(totalMonthlyCost)} color="var(--admin-red)" />
        <MetricTile label="Ganancia de compras registradas" value={formatUsd(totalProfit)} color={totalProfit >= 0 ? 'var(--admin-green)' : 'var(--admin-red)'} />
        <MetricTile label="Compras pendientes de costear" value={costs.filter((c) => c.linked_order_id && Number(c.cost_per_unit) === 0).length} hint={costs.filter((c) => c.linked_order_id && Number(c.cost_per_unit) === 0).length > 0 ? 'Cárgales el costo real' : undefined} critical={costs.some((c) => c.linked_order_id && Number(c.cost_per_unit) === 0)} />
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <FilterChip active={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
          Todo ({costs.length})
        </FilterChip>
        <FilterChip active={sourceFilter === 'purchase'} onClick={() => setSourceFilter('purchase')}>
          Por compra ({purchaseCostsCount})
        </FilterChip>
        <FilterChip active={sourceFilter === 'generic'} onClick={() => setSourceFilter('generic')}>
          Genéricos ({genericCostsCount})
        </FilterChip>
      </div>

      <AdminDrawer
        open={!!editing}
        onOpenChange={(next) => { if (!next) handleCancel(); }}
        title={editing?.id ? 'Editar costo' : 'Nuevo costo'}
        footer={
          <>
            <button type="button" onClick={() => handleSave()} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={handleCancel} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <DrawerSection icon={Gamepad2} title="Datos del costo">
            <DrawerField label="Producto" full>
              <select
                value={editing.gaming_product_id}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, gaming_product_id: e.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.game_name} - {p.package_name}</option>
                ))}
              </select>
            </DrawerField>
            <DrawerField label="Costo por unidad (USD)">
              <input
                type="number"
                step="0.01"
                value={editing.cost_per_unit}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, cost_per_unit: parseFloat(e.target.value) || 0 } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Activo">
              <label className="flex items-center gap-2 text-sm h-[38px]">
                <input
                  type="checkbox"
                  checked={editing.is_active ?? true}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, is_active: e.target.checked } : null)}
                  className="rounded border-border"
                />
                <span className="text-xs text-muted-foreground">Costo activo</span>
              </label>
            </DrawerField>
            <DrawerField label="Notas (opcional)" full>
              <input
                value={editing.notes ?? ''}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, notes: e.target.value || null } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Ej. Proveedor: MidasBuy"
              />
            </DrawerField>
          </DrawerSection>
        )}
      </AdminDrawer>

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Pedido</th>
              <th>Precio venta</th>
              <th>Costo</th>
              <th>Ganancia</th>
              <th>Activo</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Cargando...
                </td>
              </tr>
            ) : filteredCosts.length === 0 ? (
              <tr>
                <td colSpan={7} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  {sourceFilter === 'purchase'
                    ? 'Todavía no se aprobó ninguna compra gaming.'
                    : sourceFilter === 'generic'
                      ? 'No hay costos genéricos configurados aún.'
                      : 'No hay costos configurados aún.'}
                </td>
              </tr>
            ) : (
              filteredCosts.map((cost) => {
                const product = productById.get(cost.gaming_product_id);
                const order = cost.linked_order_id ? orderById.get(cost.linked_order_id) : undefined;
                const salePrice = order ? (order.custom_price ?? order.unit_price) * order.quantity : null;
                const profit = salePrice !== null && order
                  ? salePrice - Number(cost.cost_per_unit) * order.quantity
                  : product
                    ? Number(product.price) - Number(cost.cost_per_unit)
                    : null;
                const profitColor =
                  profit === null || profit === 0
                    ? 'rgba(255,255,255,0.6)'
                    : profit > 0
                    ? 'var(--admin-green)'
                    : 'var(--admin-red)';
                return (
                  <tr key={cost.id}>
                    <td data-l="Producto" className="tname">
                      {product ? `${product.game_name} - ${product.package_name}` : 'Producto eliminado'}
                      {product?.category === 'gift_card' && (
                        <span className="status-chip" style={{ marginLeft: 8, background: 'rgba(217,70,239,0.15)', color: '#e879f9', border: '1px solid rgba(217,70,239,0.3)' }}>
                          🎁 Gift Card
                        </span>
                      )}
                      {cost.notes && <div className="text-xs text-slate-400 font-normal">{cost.notes}</div>}
                    </td>
                    <td data-l="Pedido">
                      {order?.order_code ?? (cost.linked_order_id ? 'Pedido eliminado' : <span className="text-slate-500">Genérico</span>)}
                    </td>
                    <td data-l="Precio venta" className="tnum">
                      {salePrice !== null ? formatUsd(salePrice) : '—'}
                    </td>
                    <td data-l="Costo">
                      <input
                        type="number"
                        step="0.01"
                        value={cost.cost_per_unit}
                        onFocus={() => handleInlineCostFocus(cost)}
                        onChange={(e) => handleInlineCostChange(cost.id, e.target.value)}
                        onBlur={() => handleInlineCostBlur(cost)}
                        className="inl tnum"
                      />
                    </td>
                    <td data-l="Ganancia" className="tnum" style={{ color: profitColor }}>
                      {profit !== null ? formatUsd(profit) : '—'}
                    </td>
                    <td data-l="Activo">
                      <span className={`status-chip ${cost.is_active ? 'success' : 'neutral'}`}>
                        {cost.is_active ? 'Sí' : 'No'}
                      </span>
                    </td>
                    <td data-l="">
                      <div className="acts">
                        <button
                          type="button"
                          onClick={() => setEditing(cost)}
                          className="icon-btn"
                          title="Editar costo"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(cost)}
                          className="icon-btn danger"
                          title="Eliminar costo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

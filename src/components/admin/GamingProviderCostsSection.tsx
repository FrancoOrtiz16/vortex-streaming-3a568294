import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Save, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';

type GamingProviderCost = Tables<'gaming_provider_costs'>;
type GamingProduct = Tables<'gaming_products'>;

const emptyCost: Omit<GamingProviderCost, 'id' | 'created_at' | 'updated_at' | 'owner_id' | 'linked_order_id'> = {
  gaming_product_id: '',
  cost_per_unit: 0,
  is_active: true,
  notes: null,
};

export function GamingProviderCostsSection() {
  const [costs, setCosts] = useState<GamingProviderCost[]>([]);
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [editing, setEditing] = useState<GamingProviderCost | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const originalCostRef = useRef<Record<string, number>>({});

  const fetchData = async () => {
    const [{ data: costsData, error: costsError }, { data: productsData, error: productsError }] = await Promise.all([
      supabase.from('gaming_provider_costs').select('*').order('created_at', { ascending: false }),
      supabase.from('gaming_products').select('*').order('game_name', { ascending: true }),
    ]);

    if (costsError) {
      toast.error('Error cargando costos de proveedor gaming');
      setCosts([]);
    } else {
      setCosts((costsData as GamingProviderCost[]) || []);
    }

    if (!productsError) {
      setProducts((productsData as GamingProduct[]) || []);
    }
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchData();
      setLoading(false);
    };
    void load();
  }, []);

  const productById = useMemo(() => {
    const map = new Map<string, GamingProduct>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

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
        <MetricTile label="Costo unitario activo" value={`$${totalMonthlyCost.toFixed(2)}`} color="var(--admin-red)" />
      </div>

      {editing && (
        <div className="glass rounded-3xl p-5 mb-6">
          <div className="flex items-start justify-between gap-4 mb-4">
            <h3 className="font-display font-semibold text-sm">{editing.id ? 'Editar costo' : 'Nuevo costo'}</h3>
            <button type="button" onClick={handleCancel} className="p-2 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-2 text-sm md:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">Producto</span>
              <select
                value={editing.gaming_product_id}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, gaming_product_id: e.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.game_name} - {p.package_name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Costo por unidad (USD)</span>
              <input
                type="number"
                step="0.01"
                value={editing.cost_per_unit}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, cost_per_unit: parseFloat(e.target.value) || 0 } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </label>
            <label className="space-y-2 text-sm md:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">Notas (opcional)</span>
              <input
                value={editing.notes ?? ''}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, notes: e.target.value || null } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Ej. Proveedor: MidasBuy"
              />
            </label>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input
                type="checkbox"
                checked={editing.is_active ?? true}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, is_active: e.target.checked } : null)}
                className="rounded border-border"
              />
              <span className="text-xs font-medium text-muted-foreground">Activo</span>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              Guardar
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-secondary text-sm text-muted-foreground hover:bg-secondary/80 transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Costo</th>
              <th>Ganancia/unidad</th>
              <th>Activo</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Cargando...
                </td>
              </tr>
            ) : costs.length === 0 ? (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  No hay costos configurados aún.
                </td>
              </tr>
            ) : (
              costs.map((cost) => {
                const product = productById.get(cost.gaming_product_id);
                const profit = product ? Number(product.price) - Number(cost.cost_per_unit) : null;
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
                      {cost.notes && <div className="text-xs text-slate-400 font-normal">{cost.notes}</div>}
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
                    <td data-l="Ganancia/unidad" className="tnum" style={{ color: profitColor }}>
                      {profit !== null ? `$${profit.toFixed(2)}` : '—'}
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

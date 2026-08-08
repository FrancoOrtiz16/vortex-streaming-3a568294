import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Save, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';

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

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.gaming_product_id) {
      toast.error('Selecciona un producto');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        gaming_product_id: editing.gaming_product_id,
        cost_per_unit: editing.cost_per_unit ?? 0,
        is_active: editing.is_active ?? true,
        notes: editing.notes,
      };

      if (editing.id) {
        const { error } = await supabase.from('gaming_provider_costs').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast.success('Costo actualizado');
      } else {
        const { error } = await supabase.from('gaming_provider_costs').insert(payload);
        if (error) throw error;
        toast.success('Costo creado');
      }

      await fetchData();
      setEditing(null);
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

      <div className="glass rounded-2xl p-4 mb-6">
        <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Costo unitario total activo</p>
        <p className="font-display font-bold text-2xl text-white">${totalMonthlyCost.toFixed(2)}</p>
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
              onClick={handleSave}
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

      <div className="rounded-3xl border border-border bg-secondary/60 overflow-hidden">
        <div className="grid grid-cols-12 gap-4 px-4 py-4 text-xs uppercase tracking-[0.24em] text-slate-400 bg-[#0c0c12]">
          <span className="col-span-5">Producto</span>
          <span className="col-span-2">Costo</span>
          <span className="col-span-2">Ganancia/unidad</span>
          <span className="col-span-1">Activo</span>
          <span className="col-span-2 text-right">Acciones</span>
        </div>
        <div className="divide-y divide-border">
          {loading ? (
            <div className="p-6 text-sm text-muted-foreground">Cargando...</div>
          ) : costs.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">No hay costos configurados aún.</div>
          ) : (
            costs.map((cost) => {
              const product = productById.get(cost.gaming_product_id);
              const profit = product ? Number(product.price) - Number(cost.cost_per_unit) : null;
              return (
                <div key={cost.id} className="grid grid-cols-12 gap-4 px-4 py-4 items-center text-sm text-white">
                  <div className="col-span-5">
                    <div className="font-semibold">{product ? `${product.game_name} - ${product.package_name}` : 'Producto eliminado'}</div>
                    {cost.notes && <div className="text-xs text-slate-400">{cost.notes}</div>}
                  </div>
                  <div className="col-span-2">${Number(cost.cost_per_unit).toFixed(2)}</div>
                  <div className={`col-span-2 ${profit !== null && profit < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                    {profit !== null ? `$${profit.toFixed(2)}` : '—'}
                  </div>
                  <div className="col-span-1">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cost.is_active ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-500/20 text-slate-400'}`}>
                      {cost.is_active ? 'Sí' : 'No'}
                    </span>
                  </div>
                  <div className="col-span-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(cost)}
                      className="inline-flex items-center justify-center rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:border-primary hover:text-primary transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(cost)}
                      className="inline-flex items-center justify-center rounded-xl border border-border px-3 py-2 text-xs font-semibold text-destructive hover:border-destructive hover:bg-destructive/5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

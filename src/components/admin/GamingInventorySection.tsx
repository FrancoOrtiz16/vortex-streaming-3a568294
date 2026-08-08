import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Save, X, Gamepad2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';

type GamingProduct = Tables<'gaming_products'>;

const emptyProduct: Omit<GamingProduct, 'id' | 'created_at' | 'updated_at' | 'owner_id'> = {
  game_name: '',
  package_name: '',
  denomination_amount: null,
  price: 0,
  requires_player_id: true,
  player_id_label: 'Player ID',
  requires_server_id: false,
  server_id_label: 'ID de Servidor',
  requires_email: false,
  image_url: null,
  badge: null,
  sort_order: 0,
  is_available: true,
  is_featured: false,
};

export function GamingInventorySection() {
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [editing, setEditing] = useState<GamingProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchProducts = async () => {
    const { data, error } = await supabase
      .from('gaming_products')
      .select('*')
      .order('game_name', { ascending: true })
      .order('sort_order', { ascending: true });

    if (error) {
      toast.error('Error cargando catálogo gaming');
      setProducts([]);
      return;
    }

    setProducts((data as GamingProduct[]) || []);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchProducts();
      setLoading(false);
    };
    void load();
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, GamingProduct[]>();
    products.forEach((p) => {
      const list = map.get(p.game_name) || [];
      list.push(p);
      map.set(p.game_name, list);
    });
    return Array.from(map.entries());
  }, [products]);

  const startCreate = () => {
    setEditing({ ...emptyProduct } as GamingProduct);
  };

  const handleCancel = () => setEditing(null);

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.game_name.trim() || !editing.package_name.trim()) {
      toast.error('Juego y paquete son obligatorios');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        game_name: editing.game_name.trim(),
        package_name: editing.package_name.trim(),
        denomination_amount: editing.denomination_amount,
        price: editing.price ?? 0,
        requires_player_id: editing.requires_player_id ?? true,
        player_id_label: editing.player_id_label?.trim() || 'Player ID',
        requires_server_id: editing.requires_server_id ?? false,
        server_id_label: editing.server_id_label?.trim() || 'ID de Servidor',
        requires_email: editing.requires_email ?? false,
        image_url: editing.image_url,
        badge: editing.badge,
        sort_order: editing.sort_order ?? 0,
        is_available: editing.is_available ?? true,
        is_featured: editing.is_featured ?? false,
      };

      if (editing.id) {
        const { error } = await supabase.from('gaming_products').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast.success('Producto actualizado');
      } else {
        const { error } = await supabase.from('gaming_products').insert(payload);
        if (error) throw error;
        toast.success('Producto creado');
      }

      await fetchProducts();
      setEditing(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al guardar producto';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (product: GamingProduct) => {
    const confirmed = window.confirm(`¿Eliminar "${product.game_name} - ${product.package_name}"? Esta acción no se puede deshacer.`);
    if (!confirmed) return;

    const { error } = await supabase.from('gaming_products').delete().eq('id', product.id);
    if (error) {
      toast.error('No se pudo eliminar (puede estar en uso en costos o pedidos)');
      return;
    }

    toast.success('Producto eliminado');
    await fetchProducts();
  };

  const toggleAvailability = async (product: GamingProduct) => {
    const { error } = await supabase
      .from('gaming_products')
      .update({ is_available: !product.is_available })
      .eq('id', product.id);
    if (error) {
      toast.error('No se pudo actualizar disponibilidad');
      return;
    }
    await fetchProducts();
  };

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Catálogo Gaming</h2>
          <p className="text-sm text-muted-foreground mt-1">Administra los juegos y denominaciones de recarga disponibles en la tienda.</p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Nueva denominación
        </button>
      </div>

      {editing && (
        <div className="glass rounded-3xl p-5 mb-6">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-4">
            <div>
              <h3 className="font-display font-semibold text-sm">
                {editing.id ? 'Editar denominación' : 'Nueva denominación'}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">Define el juego, paquete, precio y qué dato pedirle al cliente.</p>
            </div>
            <button type="button" onClick={handleCancel} className="p-2 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Juego</span>
              <input
                value={editing.game_name}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, game_name: e.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Ej. Free Fire"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Paquete</span>
              <input
                value={editing.package_name}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, package_name: e.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Ej. 100 Diamantes"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Precio (USD)</span>
              <input
                type="number"
                step="0.01"
                value={editing.price}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, price: parseFloat(e.target.value) || 0 } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">URL del logo del juego</span>
              <input
                value={editing.image_url ?? ''}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, image_url: e.target.value || null } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="https://..."
              />
              <span className="text-[11px] text-muted-foreground block">
                Usa el mismo logo en todas las denominaciones de {editing.game_name || 'este juego'} para que se vea igual en la tienda.
              </span>
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Etiqueta del ID a pedir</span>
              <input
                value={editing.player_id_label}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, player_id_label: e.target.value } : null)}
                disabled={!editing.requires_player_id}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors disabled:opacity-40"
                placeholder="Ej. Player ID (UID)"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Etiqueta del ID de servidor/zona</span>
              <input
                value={editing.server_id_label}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, server_id_label: e.target.value } : null)}
                disabled={!editing.requires_server_id}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors disabled:opacity-40"
                placeholder="Ej. Zone ID"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Insignia (opcional)</span>
              <input
                value={editing.badge ?? ''}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, badge: e.target.value || null } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Ej. Popular"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Orden</span>
              <input
                type="number"
                value={editing.sort_order ?? 0}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, sort_order: Number(e.target.value) } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </label>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input
                type="checkbox"
                checked={editing.requires_player_id ?? true}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, requires_player_id: e.target.checked } : null)}
                className="rounded border-border"
              />
              <span className="text-xs font-medium text-muted-foreground">Requiere Player ID / UID</span>
            </label>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input
                type="checkbox"
                checked={editing.requires_server_id ?? false}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, requires_server_id: e.target.checked } : null)}
                className="rounded border-border"
              />
              <span className="text-xs font-medium text-muted-foreground">Requiere ID de servidor/zona</span>
            </label>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input
                type="checkbox"
                checked={editing.requires_email ?? false}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, requires_email: e.target.checked } : null)}
                className="rounded border-border"
              />
              <span className="text-xs font-medium text-muted-foreground">Requiere correo electrónico</span>
            </label>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input
                type="checkbox"
                checked={editing.is_available ?? true}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, is_available: e.target.checked } : null)}
                className="rounded border-border"
              />
              <span className="text-xs font-medium text-muted-foreground">Disponible en la tienda</span>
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

      <div className="space-y-4">
        {loading ? (
          <div className="p-6 text-sm text-muted-foreground">Cargando catálogo...</div>
        ) : grouped.length === 0 ? (
          <div className="p-6 text-sm text-muted-foreground">No hay productos de recarga configurados aún.</div>
        ) : (
          grouped.map(([gameName, items]) => (
            <div key={gameName} className="rounded-3xl border border-border bg-secondary/60 overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 bg-[#0c0c12]">
                {items.find((i) => i.image_url)?.image_url ? (
                  <img
                    src={items.find((i) => i.image_url)!.image_url!}
                    alt={gameName}
                    className="w-6 h-6 rounded object-contain bg-black/30"
                  />
                ) : (
                  <Gamepad2 className="w-4 h-4 text-primary" />
                )}
                <span className="font-display font-semibold text-sm text-white">{gameName}</span>
              </div>
              <div className="divide-y divide-border">
                {items.map((item) => (
                  <div key={item.id} className="grid grid-cols-12 gap-4 px-4 py-3 items-center text-sm text-white">
                    <div className="col-span-4 md:col-span-5">
                      <div className="font-semibold">{item.package_name}</div>
                      <div className="text-xs text-slate-400">
                        {[
                          item.requires_player_id ? item.player_id_label : null,
                          item.requires_server_id ? item.server_id_label : null,
                          item.requires_email ? 'Correo' : null,
                        ].filter(Boolean).join(' + ') || 'Sin datos requeridos'}
                      </div>
                    </div>
                    <div className="col-span-3 md:col-span-2 text-sm text-slate-300">${Number(item.price).toFixed(2)}</div>
                    <div className="col-span-2 hidden md:block">
                      <button
                        type="button"
                        onClick={() => toggleAvailability(item)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide ${item.is_available ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-500/20 text-slate-400'}`}
                      >
                        {item.is_available ? 'Disponible' : 'Oculto'}
                      </button>
                    </div>
                    <div className="col-span-5 md:col-span-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        className="inline-flex items-center justify-center rounded-xl border border-border px-3 py-2 text-xs font-semibold hover:border-primary hover:text-primary transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="inline-flex items-center justify-center rounded-xl border border-border px-3 py-2 text-xs font-semibold text-destructive hover:border-destructive hover:bg-destructive/5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

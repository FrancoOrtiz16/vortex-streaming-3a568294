import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Save, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';

type Category = Tables<'categories'>;

const emptyCategory: Omit<Category, 'id' | 'created_at'> = {
  name: '',
  color: '#64748b',
  sort_order: 0,
};

export function CategoriesSection() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<{ category: string }[]>([]);
  const [editing, setEditing] = useState<Category | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchCategories = async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('id, name, color, sort_order')
      .order('sort_order', { ascending: true });

    if (error) {
      toast.error('Error cargando categorías');
      setCategories([]);
      return;
    }

    setCategories((data as Category[]) || []);
  };

  const fetchServiceCategories = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('category');

    if (error) {
      console.warn('[CategoriesSection] Error loading service categories', error);
      setServices([]);
      return;
    }

    setServices((data as { category: string }[]) || []);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await Promise.all([fetchCategories(), fetchServiceCategories()]);
      setLoading(false);
    };

    void load();
  }, []);

  const categoryUsage = useMemo(() => {
    const counts = new Map<string, number>();
    services.forEach((service) => {
      if (!service.category) return;
      counts.set(service.category, (counts.get(service.category) ?? 0) + 1);
    });
    return counts;
  }, [services]);

  const startCreate = () => {
    setEditing({ ...emptyCategory } as Category);
  };

  const handleCancel = () => {
    setEditing(null);
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast.error('El nombre es obligatorio');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: editing.name.trim(),
        color: editing.color || '#64748b',
        sort_order: editing.sort_order ?? 0,
      };

      if (editing.id) {
        const { error } = await supabase.from('categories').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast.success('Categoría actualizada');
      } else {
        const { error } = await supabase.from('categories').insert(payload);
        if (error) throw error;
        toast.success('Categoría creada');
      }

      await fetchCategories();
      await fetchServiceCategories();
      setEditing(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al guardar categoría';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (category: Category) => {
    const usageCount = categoryUsage.get(category.id) ?? 0;
    if (usageCount > 0) {
      toast.error('No se puede eliminar una categoría que está en uso');
      return;
    }

    const confirmed = window.confirm(`¿Eliminar la categoría "${category.name}"? Esta acción no se puede deshacer.`);
    if (!confirmed) return;

    const { error } = await supabase.from('categories').delete().eq('id', category.id);
    if (error) {
      toast.error('Error al eliminar categoría');
      return;
    }

    toast.success('Categoría eliminada');
    await fetchCategories();
  };

  const handleUpdateSortOrder = async (category: Category, newValue: number) => {
    const nextValue = Number.isFinite(newValue) ? newValue : 0;
    if (nextValue === (category.sort_order ?? 0)) return;

    const { error } = await supabase.from('categories').update({ sort_order: nextValue }).eq('id', category.id);
    if (error) {
      toast.error('Error al actualizar el orden');
      return;
    }

    toast.success('Orden actualizado');
    await fetchCategories();
  };

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    [categories],
  );

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Categorías</h2>
          <p className="text-sm text-muted-foreground mt-1">Administra las categorías disponibles para servicios y catálogo.</p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Nueva categoría
        </button>
      </div>

      {editing && (
        <div className="glass rounded-3xl p-5 mb-6">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-4">
            <div>
              <h3 className="font-display font-semibold text-sm">
                {editing.id ? 'Editar categoría' : 'Nueva categoría'}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">Define el nombre, color y orden de la categoría.</p>
            </div>
            <button type="button" onClick={handleCancel} className="p-2 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Nombre</span>
              <input
                value={editing.name}
                onChange={(event) => setEditing((prev) => prev ? { ...prev, name: event.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Por ejemplo: Streaming"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Color</span>
              <input
                type="color"
                value={editing.color}
                onChange={(event) => setEditing((prev) => prev ? { ...prev, color: event.target.value } : null)}
                className="w-full h-12 rounded-xl border border-border bg-secondary p-0"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Orden</span>
              <input
                type="number"
                value={editing.sort_order ?? 0}
                onChange={(event) => setEditing((prev) => prev ? { ...prev, sort_order: Number(event.target.value) } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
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
              Guardar categoría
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
              <th>Nombre</th>
              <th>Color</th>
              <th>Orden</th>
              <th>En uso</th>
              <th className="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="text-center text-muted-foreground py-6">Cargando categorías...</td>
              </tr>
            ) : sortedCategories.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center text-muted-foreground py-6">No hay categorías definidas aún.</td>
              </tr>
            ) : (
              sortedCategories.map((category) => {
                const usageCount = categoryUsage.get(category.id) ?? 0;
                return (
                  <tr key={category.id}>
                    <td data-l="Nombre" className="tname">
                      <div>{category.name}</div>
                      <div className="text-xs text-slate-400 font-normal">ID: {category.id}</div>
                    </td>
                    <td data-l="Color">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-4 w-4 rounded-full shrink-0" style={{ backgroundColor: category.color }} />
                        <span className="text-xs">{category.color}</span>
                      </div>
                    </td>
                    <td data-l="Orden">
                      <input
                        key={category.id}
                        type="number"
                        className="inl"
                        defaultValue={category.sort_order ?? 0}
                        onBlur={(event) => handleUpdateSortOrder(category, Number(event.target.value))}
                      />
                    </td>
                    <td data-l="En uso">{usageCount > 0 ? `${usageCount} servicio${usageCount === 1 ? '' : 's'}` : '0 servicios'}</td>
                    <td data-l="">
                      <div className="acts">
                        <button
                          type="button"
                          onClick={() => setEditing(category)}
                          className="icon-btn"
                          title="Editar categoría"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={usageCount > 0}
                          onClick={() => handleDelete(category)}
                          className="icon-btn danger disabled:cursor-not-allowed disabled:opacity-40"
                          title="Eliminar categoría"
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

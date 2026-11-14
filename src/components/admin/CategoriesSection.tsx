import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Tag } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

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

  useRealtimeRefresh('admin-categories', ['categories', 'services'], () => {
    void fetchCategories();
    void fetchServiceCategories();
  });

  const categoryUsage = useMemo(() => {
    const counts = new Map<string, number>();
    services.forEach((service) => {
      if (!service.category) return;
      // services.category no siempre guarda el UUID de la categoría —
      // algunos servicios (legado, o el default 'streaming' de un servicio
      // nuevo antes de elegir categoría) lo guardan como nombre/slug (ej.
      // 'Combos', ver InventorySection.tsx). Contar solo por category.id
      // hacía que esos servicios no aparecieran en el uso de ninguna
      // categoría real, dejando borrar una categoría que sí estaba en uso.
      const match = categories.find(
        (c) => c.id === service.category || c.name.toLowerCase() === service.category.toLowerCase(),
      );
      const key = match ? match.id : service.category;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return counts;
  }, [services, categories]);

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

      <AdminDrawer
        open={!!editing}
        onOpenChange={(next) => { if (!next) handleCancel(); }}
        title={editing?.id ? (
          <div className="flex items-center gap-3">
            <span
              className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[13px] border border-[#283042] font-display text-[15px] font-bold text-white"
              style={{ backgroundColor: editing.color || '#64748b' }}
            >
              {(editing.name.trim()[0] ?? '?').toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="truncate">{editing.name || 'Sin nombre'}</div>
              <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">Categoría</p>
            </div>
          </div>
        ) : 'Nueva categoría'}
        context={editing?.id ? (() => {
          const usageCount = categoryUsage.get(editing.id) ?? 0;
          const chipClass = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
          return (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={`${chipClass} font-semibold ${usageCount > 0 ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-400' : 'border-[#283042] text-[#98a1b3]'}`}>
                {usageCount} servicio{usageCount === 1 ? '' : 's'}
              </span>
              <span className={`${chipClass} border-[#283042] text-[#cbd5e1]`}>Orden {editing.sort_order ?? 0}</span>
              <span className={`${chipClass} border-[#283042] font-mono text-[11.5px] text-[#cbd5e1]`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: editing.color }} />
                {editing.color}
              </span>
            </div>
          );
        })() : 'Ponle nombre y color.'}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar categoría'}
            </button>
            <button type="button" onClick={handleCancel} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <DrawerSection icon={Tag} title="Categoría">
            <DrawerField label="Nombre" full>
              <input
                value={editing.name}
                onChange={(event) => setEditing((prev) => prev ? { ...prev, name: event.target.value } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                placeholder="Por ejemplo: Streaming"
              />
            </DrawerField>
            <DrawerField label="Color">
              <div className="flex min-w-0 items-center gap-2">
                <input
                  type="color"
                  aria-label="Color de la categoría"
                  value={editing.color}
                  onChange={(event) => setEditing((prev) => prev ? { ...prev, color: event.target.value } : null)}
                  className="w-14 shrink-0"
                />
                <span className="min-w-0 truncate font-mono text-xs text-[#98a1b3]">{editing.color}</span>
              </div>
            </DrawerField>
            <DrawerField label="Orden">
              <input
                type="number"
                value={editing.sort_order ?? 0}
                onChange={(event) => setEditing((prev) => prev ? { ...prev, sort_order: Number(event.target.value) } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <p className="full -mt-1 text-xs text-[#647086]">Menor número = aparece primero.</p>
          </DrawerSection>
        )}
      </AdminDrawer>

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

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Plus, Pencil, Trash2, Save, X, Loader2, Eye, EyeOff, Search } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { supabase } from '@/integrations/supabase/client';
import { Service } from '@/hooks/useServices';
import { toast } from 'sonner';
import { Slider } from '@/components/ui/slider';
import { PLAN_DURATION_OPTIONS } from '@/lib/durationVariants';
import { planTypeToDays } from '@/lib/durationManager';
import ComboServiceManager from '@/components/admin/ComboServiceManager';

type Category = {
  id: string;
  name: string;
  color: string;
  sort_order: number;
};

type EditableService = Omit<Service, 'id'> & { id?: string; account_type: string | null; tier_name: string | null };

const emptyService: EditableService = {
  name: '',
  description: '',
  price: 0,
  category: 'streaming',
  image_url: '',
  badge: null,
  plan_type: '1 Mes',
  is_available: true,
  sort_order: 0,
  group_name: null,
  image_scale: 100,
  account_type: null,
  tier_name: null,
  is_featured: false,
  is_upcoming: false,
};

export function InventorySection() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [editing, setEditing] = useState<EditableService | null>(null);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 8;

  const fetchCategories = async () => {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, color, sort_order')
        .order('sort_order', { ascending: true });

      if (error) {
        console.error('[InventorySection] Error loading categories:', error);
        setCategories([]);
      } else {
        setCategories((data as Category[]) || []);
      }
    } catch (err) {
      console.error('[InventorySection] Fetch categories failed:', err);
      setCategories([]);
    } finally {
      setCategoriesLoading(false);
    }
  };

  const fetchServices = async () => {
    const { data } = await supabase
      .from('services')
      .select('id, name, description, price, category, image_url, badge, plan_type, is_available, sort_order, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming')
      .order('sort_order');
    setServices((data as Service[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    fetchCategories();
    fetchServices();
  }, []);

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      if (editing.id) {
        const { error } = await supabase
          .from('services')
          .update({
            name: editing.name,
            description: editing.description,
            price: editing.price,
            category: editing.category,
            image_url: editing.image_url,
            badge: editing.badge,
            plan_type: editing.plan_type,
            is_available: editing.is_available,
            sort_order: editing.sort_order,
            group_name: editing.group_name || null,
            image_scale: editing.image_scale ?? 100,
            duration_days: planTypeToDays(editing.plan_type),
            account_type: editing.account_type || null,
            tier_name: editing.tier_name || null,
            is_featured: editing.is_featured ?? false,
            is_upcoming: editing.is_upcoming ?? false,
          })
          .eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('services').insert({
          name: editing.name,
          description: editing.description,
          price: editing.price,
          category: editing.category,
          image_url: editing.image_url,
          badge: editing.badge,
          plan_type: editing.plan_type,
          is_available: editing.is_available,
          sort_order: editing.sort_order,
          group_name: editing.group_name || null,
          image_scale: editing.image_scale ?? 100,
          duration_days: planTypeToDays(editing.plan_type),
          account_type: editing.account_type || null,
          tier_name: editing.tier_name || null,
          is_featured: editing.is_featured ?? false,
          is_upcoming: editing.is_upcoming ?? false,
        });
        if (error) throw error;
      }
      toast.success('Servicio guardado');
      setEditing(null);
      fetchServices();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('services').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar');
    } else {
      toast.success('Servicio eliminado');
      fetchServices();
    }
  };

  const toggleAvailability = async (s: Service) => {
    await supabase.from('services').update({ is_available: !s.is_available }).eq('id', s.id);
    fetchServices();
  };

  const getServiceLogo = (service: Service) => {
    const name = service.name.toLowerCase();
    if (name.includes('netflix')) return { label: 'N', color: '#e50914' };
    if (name.includes('disney')) return { label: 'D+', color: '#0063e5' };
    if (name.includes('max')) return { label: 'M', color: '#002be2' };
    if (name.includes('spotify')) return { label: 'S', color: '#1db954' };
    if (name.includes('hbo')) return { label: 'H', color: '#5822b4' };
    if (service.category === 'gaming_subscription') {
      const initials = service.name
        .split(' ')
        .map((part) => part[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase();
      return { label: initials || 'G', color: '#ff6600' };
    }
    return { label: service.name.slice(0, 1).toUpperCase(), color: '#334155' };
  };

  const filteredServices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return services;
    return services.filter((service) =>
      service.name.toLowerCase().includes(query) ||
      service.category.toLowerCase().includes(query)
    );
  }, [searchQuery, services]);

  const totalPages = Math.max(1, Math.ceil(filteredServices.length / ITEMS_PER_PAGE));

  const isComboCategory = useMemo(() => {
    if (!editing) return false;
    if (editing.category === 'Combos') return true;
    const categoryItem = categories.find((categoryItem) =>
      categoryItem.id === editing.category || categoryItem.name === editing.category,
    );
    return categoryItem?.name === 'Combos';
  }, [categories, editing]);

  const renderEditPanel = () => (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      className="glass rounded-xl p-5 mb-6"
    >
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display font-semibold text-sm">
          {editing?.id ? 'Editar Servicio' : 'Nuevo Servicio'}
        </h3>
        <button type="button" onClick={() => setEditing(null)} className="p-1 rounded-lg hover:bg-secondary transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Nombre</label>
          <input
            value={editing?.name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, name: e.target.value } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Precio</label>
          <input
            type="number"
            step="0.01"
            value={editing?.price ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, price: parseFloat(e.target.value) || 0 } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Categoría</label>
          <select
            value={editing?.category ?? categories[0]?.id ?? 'streaming'}
            onChange={e => setEditing(prev => prev ? { ...prev, category: e.target.value } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          >
            {categories.map((categoryItem) => (
              <option key={categoryItem.id} value={categoryItem.id}>
                {categoryItem.name}
              </option>
            ))}
          </select>
          {categoriesLoading && (
            <p className="text-[10px] text-muted-foreground mt-1">Cargando categorías...</p>
          )}
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Tipo de Plan</label>
          <select
            value={editing?.plan_type || '1 Mes'}
            onChange={e => setEditing(prev => prev ? { ...prev, plan_type: e.target.value } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          >
            {PLAN_DURATION_OPTIONS.map(option => (
              <option key={option.days} value={option.label}>{option.label}</option>
            ))}
          </select>
          <p className="text-[10px] text-muted-foreground mt-1">Esta duración se usa para calcular la vigencia del servicio; el precio sigue siendo manual.</p>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">URL de Imagen</label>
          <input
            value={editing?.image_url ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, image_url: e.target.value } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="https://..."
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Badge (opcional)</label>
          <input
            value={editing?.badge ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, badge: e.target.value || null } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="Popular, Nuevo, Oferta..."
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Grupo (variantes)</label>
          <input
            value={editing?.group_name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, group_name: e.target.value || null } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="Ej: Netflix (deja vacío si no agrupa)"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Productos con el mismo grupo se muestran como variantes</p>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Tipo de cuenta (opcional)</label>
          <input
            value={editing?.account_type ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, account_type: e.target.value || null } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="Ej: 1 pantalla, Cuenta completa, Perfil extra"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Solo si este servicio debe verse como tarjeta plegable con varios tipos de cuenta.</p>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Nivel de plan (opcional)</label>
          <input
            value={editing?.tier_name ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, tier_name: e.target.value || null } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="Ej: Básico, Estándar, Premium"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Solo si el precio de este tipo de cuenta varía por nivel en vez de por duración.</p>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Escala de Imagen (%)</label>
          <div className="px-3">
            <Slider
              value={[editing?.image_scale ?? 100]}
              onValueChange={(value) => {
                const newScale = value[0];
                setEditing(prev => prev ? { ...prev, image_scale: newScale } : null);
                if (editing?.id) {
                  updateImageScale(editing.id, newScale);
                }
              }}
              min={50}
              max={150}
              step={5}
              className="w-full"
            />
            <div className="flex justify-between text-xs text-muted-foreground mt-1">
              <span>50%</span>
              <span className="font-medium">{editing?.image_scale ?? 100}%</span>
              <span>150%</span>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">Ajusta el tamaño de la imagen en la tienda</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <textarea
            value={editing?.description ?? ''}
            onChange={e => setEditing(prev => prev ? { ...prev, description: e.target.value } : null)}
            rows={2}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Orden de Prioridad</label>
          <input
            type="number"
            step="0.1"
            value={editing?.sort_order ?? 0}
            onChange={e => setEditing(prev => prev ? { ...prev, sort_order: parseFloat(e.target.value) || 0 } : null)}
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
            placeholder="0.1 = después del 0, antes del 1"
          />
          <p className="text-[10px] text-muted-foreground mt-1">Menor número = aparece primero en el catálogo. Acepta decimales (ej. 0.1) para insertar entre dos posiciones existentes.</p>
        </div>
      </div>

      <div className="flex items-center gap-4 mb-4">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={editing?.is_available ?? false}
            onChange={e => setEditing(prev => prev ? { ...prev, is_available: e.target.checked } : null)}
            className="rounded"
          />
          <span className="text-muted-foreground">Disponible</span>
        </label>
      </div>

      {isComboCategory && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing(prev => prev ? { ...prev, is_featured: !prev.is_featured, is_upcoming: false } : null)}
            className="inline-flex items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
          >
            {editing?.is_featured ? 'Quitar de destacados' : 'Colocar en destacados'}
          </button>
          <button
            type="button"
            onClick={() => setEditing(prev => prev ? { ...prev, is_upcoming: !prev.is_upcoming, is_featured: false } : null)}
            className="inline-flex items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
          >
            {editing?.is_upcoming ? 'Quitar como próximo' : 'Próximamente'}
          </button>
        </div>
      )}

      {isComboCategory && (
        <ComboServiceManager
          comboServiceId={editing?.id}
          isCombo={isComboCategory}
          services={services}
        />
      )}

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
        className="flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-neon text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
      >
        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
        Guardar
      </button>
    </motion.div>
  );

  const currentPage = Math.min(page, totalPages);
  const paginatedServices = filteredServices.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  useEffect(() => {
    setPage((prevPage) => Math.min(prevPage, totalPages));
  }, [totalPages]);

  const updateImageScale = async (id: string, scale: number) => {
    const { error } = await supabase
      .from('services')
      .update({ image_scale: scale })
      .eq('id', id);
    if (error) {
      toast.error('Error al actualizar escala');
    } else {
      toast.success('Escala actualizada');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="relative">
      {editing && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-background/95 p-4 md:static md:bg-transparent md:p-0 md:overflow-visible">
          {renderEditPanel()}
        </div>
      )}

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Inventario ({services.length})</h2>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ ...emptyService })}
          className="inline-flex w-full max-w-[220px] items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors md:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Nuevo servicio</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_auto] mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar servicio o tipo..."
            className="w-full pl-10 pr-4 py-3 rounded-xl bg-secondary/80 border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground justify-end">
          <span className="hidden sm:inline">Mostrando:</span>
          <span className="font-semibold text-foreground">{filteredServices.length}</span>
          <span>resultados</span>
        </div>
      </div>

      <div className="md:hidden">
        <Accordion type="multiple" className="space-y-2">
          {paginatedServices.map((service) => {
            const logo = getServiceLogo(service);
            return (
              <AccordionItem key={service.id} value={service.id}>
                <AccordionTrigger className="w-full rounded-xl border border-border bg-secondary/80 px-3 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-[5px] text-sm font-semibold text-white"
                        style={{ backgroundColor: logo.color }}
                      >
                        {logo.label}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate text-foreground">{service.name}</div>
                        <div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{service.category}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold text-[#1a6fff]">${service.price.toFixed(2)}</div>
                      <div className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground">Ver</div>
                    </div>
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-3 rounded-2xl border border-border bg-background p-3">
                    <div className="grid gap-3">
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Duración</div>
                        <div className="mt-1 text-sm text-foreground">{service.plan_type}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Estado</div>
                        <div className="mt-1 text-sm text-foreground">{service.is_available ? 'Disponible' : 'No disponible'}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => toggleAvailability(service)} className={`inline-flex items-center justify-center rounded-lg border px-3 py-2 text-sm transition-colors ${
                        service.is_available
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-red-400/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                      }`} title={service.is_available ? 'Ocultar servicio' : 'Mostrar servicio'}>
                        {service.is_available ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                      <button type="button" onClick={() => setEditing(service)} className="inline-flex items-center justify-center rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-foreground hover:bg-secondary/90 transition-colors" title="Editar">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete(service.id)} className="inline-flex items-center justify-center rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-destructive hover:bg-secondary/90 transition-colors" title="Eliminar">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
        {paginatedServices.length === 0 && (
          <div className="px-4 py-8 text-center text-muted-foreground">No se encontraron servicios.</div>
        )}
      </div>

      <div className="hidden md:block overflow-x-auto rounded-3xl border border-border bg-background shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-secondary/50 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            <tr>
              <th className="px-4 py-3"> </th>
              <th className="px-4 py-3">Servicio</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="hidden md:table-cell px-4 py-3">Duración</th>
              <th className="px-4 py-3 text-right">Precio</th>
              <th className="px-4 py-3 text-center">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {paginatedServices.map((service) => {
              const logo = getServiceLogo(service);
              return (
                <tr key={service.id} className={service.is_available ? '' : 'opacity-60'}>
                  <td className="px-4 py-4 align-middle">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-[5px] text-sm font-semibold text-white"
                      style={{ backgroundColor: logo.color }}
                    >
                      {logo.label}
                    </div>
                  </td>
                  <td className="px-4 py-4 align-middle min-w-[200px]">
                    <div className="font-medium text-foreground">{service.name}</div>
                  </td>
                  <td className="px-4 py-4 align-middle">
                    <span className="inline-flex rounded-full border border-border bg-secondary/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {service.category}
                    </span>
                  </td>
                  <td className="hidden md:table-cell px-4 py-4 align-middle text-sm text-muted-foreground">{service.plan_type}</td>
                  <td className="px-4 py-4 align-middle text-right font-semibold text-[#1a6fff]">${service.price.toFixed(2)}</td>
                  <td className="px-4 py-4 align-middle">
                    <div className="flex items-center justify-center gap-2">
                      <button type="button" onClick={() => toggleAvailability(service)} className={`p-2 rounded-lg transition-colors ${
                        service.is_available
                          ? 'text-emerald-400 hover:bg-emerald-500/10'
                          : 'text-red-400 hover:bg-red-500/10'
                      }`} title={service.is_available ? 'Ocultar servicio' : 'Mostrar servicio'}>
                        {service.is_available ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                      <button type="button" onClick={() => setEditing(service)} className="p-2 rounded-lg hover:bg-secondary transition-colors text-foreground" title="Editar">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete(service.id)} className="p-2 rounded-lg hover:bg-secondary transition-colors text-destructive" title="Eliminar">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {paginatedServices.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-sm text-muted-foreground">
                  No se encontraron servicios.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-muted-foreground">
          Página {currentPage} de {totalPages}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={currentPage === 1}
            className="rounded-xl border border-border bg-secondary/80 px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50 hover:bg-secondary transition-colors"
          >
            Anterior
          </button>
          <button
            type="button"
            onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
            disabled={currentPage === totalPages}
            className="rounded-xl border border-border bg-secondary/80 px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50 hover:bg-secondary transition-colors"
          >
            Siguiente
          </button>
        </div>
      </div>
    </div>
  );
}

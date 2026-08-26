import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, ChevronDown, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Service } from '@/hooks/useServices';

type ComboItem = {
  id: string;
  combo_service_id: string;
  included_service_id: string;
  sort_order: number;
};

type ComboServiceManagerProps = {
  comboServiceId?: string;
  isCombo: boolean;
  services: Service[];
};

const ComboServiceManager = ({ comboServiceId, isCombo, services }: ComboServiceManagerProps) => {
  const [comboItems, setComboItems] = useState<ComboItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const comboItemsWithService = useMemo(() => {
    return comboItems
      .map((item) => {
        const service = services.find((serviceRow) => serviceRow.id === item.included_service_id);
        return {
          ...item,
          serviceName: service?.name || 'Servicio no disponible',
          planType: service?.plan_type,
          price: service?.price,
          requiresEmail: Boolean(service?.requires_email),
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [comboItems, services]);

  const availableServices = useMemo(() => {
    if (!comboServiceId) return [];
    const addedIds = new Set(comboItems.map((item) => item.included_service_id));
    return services
      .filter((service) => service.id !== comboServiceId && !addedIds.has(service.id))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  }, [comboServiceId, comboItems, services]);

  useEffect(() => {
    const loadItems = async () => {
      if (!isCombo) {
        setComboItems([]);
        setLoading(false);
        return;
      }
      if (!comboServiceId) {
        setComboItems([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      const { data, error } = await supabase
        .from('combo_items')
        .select('id, combo_service_id, included_service_id, sort_order')
        .eq('combo_service_id', comboServiceId)
        .order('sort_order', { ascending: true });

      if (error) {
        toast.error('No se pudo cargar los servicios del combo');
        setComboItems([]);
      } else {
        setComboItems((data as ComboItem[] | null) || []);
      }
      setLoading(false);
    };

    loadItems();
  }, [comboServiceId, isCombo]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };

    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleAddService = async (serviceId: string) => {
    if (!comboServiceId) return;
    setActionLoading(true);
    const nextOrder = comboItems.length > 0 ? Math.max(...comboItems.map((item) => item.sort_order)) + 1 : 1;

    const { error } = await supabase.from('combo_items').insert({
      combo_service_id: comboServiceId,
      included_service_id: serviceId,
      sort_order: nextOrder,
    });

    if (error) {
      toast.error('No se pudo agregar el servicio al combo');
    } else {
      toast.success('Servicio agregado al combo');
      setDropdownOpen(false);
      const { data } = await supabase
        .from('combo_items')
        .select('id, combo_service_id, included_service_id, sort_order')
        .eq('combo_service_id', comboServiceId)
        .order('sort_order', { ascending: true });
      setComboItems((data as ComboItem[] | null) || []);
    }
    setActionLoading(false);
  };

  const handleRemove = async (comboItemId: string) => {
    setActionLoading(true);
    const { error } = await supabase.from('combo_items').delete().eq('id', comboItemId);
    if (error) {
      toast.error('No se pudo eliminar el servicio del combo');
    } else {
      toast.success('Servicio eliminado del combo');
      setComboItems((prev) => prev.filter((item) => item.id !== comboItemId));
    }
    setActionLoading(false);
  };

  return (
    <div className="glass rounded-xl p-5 mb-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-display font-semibold text-sm">Servicios incluidos en el combo</h3>
          <p className="text-[11px] text-muted-foreground mt-1">
            El precio del combo se define manualmente en el campo Precio. No se calcula automáticamente desde los servicios incluidos.
          </p>
        </div>
      </div>

      {!comboServiceId ? (
        <div className="rounded-2xl border border-border bg-secondary/70 p-4 text-sm text-muted-foreground">
          Guarda el servicio primero para poder agregar los servicios que forman parte del combo.
        </div>
      ) : (
        <>
          <div className="mb-4">
            <div className="relative inline-flex flex-col" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setDropdownOpen((open) => !open)}
                className="inline-flex items-center justify-between gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar servicio
                <ChevronDown className={`w-4 h-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {dropdownOpen && (
                <div className="absolute left-0 z-10 mt-2 w-[280px] rounded-2xl border border-border bg-background shadow-xl overflow-hidden">
                  {availableServices.length === 0 ? (
                    <div className="px-4 py-3 text-sm text-muted-foreground">
                      No hay servicios disponibles para agregar.
                    </div>
                  ) : (
                    availableServices.map((service) => (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => handleAddService(service.id)}
                        className="w-full flex items-center justify-between gap-2 text-left px-4 py-3 text-sm hover:bg-secondary transition-colors"
                      >
                        <span>
                          {service.name}
                          {service.plan_type && (
                            <span className="text-muted-foreground"> · {service.plan_type} · ${service.price.toFixed(2)}</span>
                          )}
                        </span>
                        {service.requires_email && (
                          <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-500 shrink-0">
                            Requiere correo
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Cargando servicios del combo...
            </div>
          ) : comboItemsWithService.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay servicios vinculados a este combo.</p>
          ) : (
            <div className="space-y-3">
              {comboItemsWithService.map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-2xl border border-border bg-secondary p-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">
                        {item.serviceName}
                        {item.planType && (
                          <span className="text-muted-foreground font-normal"> · {item.planType} · ${item.price?.toFixed(2)}</span>
                        )}
                      </p>
                      {item.requiresEmail && (
                        <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                          Requiere correo del cliente
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">Orden: {item.sort_order}</p>
                  </div>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleRemove(item.id)}
                    className="inline-flex items-center gap-2 rounded-xl border border-destructive/20 px-3 py-2 text-xs text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ComboServiceManager;

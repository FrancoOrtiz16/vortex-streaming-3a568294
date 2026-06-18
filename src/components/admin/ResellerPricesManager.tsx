import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useServices, Service } from '@/hooks/useServices';
import { toast } from 'sonner';

type ResellerUser = {
  user_id: string;
  display_name?: string | null;
  email?: string | null;
};

interface ResellerPricesManagerProps {
  resellerUser: ResellerUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ResellerPriceRow {
  id: string;
  service_id: string;
  custom_price: number | null;
  discount_percent: number | null;
}

interface PriceRowState {
  id: string | null;
  custom_price: string;
  discount_percent: string;
  saving: boolean;
}

const EMPTY_ROW_STATE = {
  id: null,
  custom_price: '',
  discount_percent: '',
  saving: false,
};

const parseNumber = (value: string) => {
  const parsed = Number(value);
  if (Number.isFinite(parsed)) {
    return parsed;
  }
  return null;
};

const formatCurrency = (value: number) => {
  return `$${value.toFixed(2)}`;
};

export default function ResellerPricesManager({ resellerUser, open, onOpenChange }: ResellerPricesManagerProps) {
  const { services, loading: servicesLoading } = useServices();
  const [priceRows, setPriceRows] = useState<Record<string, PriceRowState>>({});
  const [loadingPrices, setLoadingPrices] = useState(false);

  useEffect(() => {
    if (!open || !resellerUser?.user_id) {
      return;
    }

    let isMounted = true;
    const fetchPrices = async () => {
      setLoadingPrices(true);
      const { data, error } = await supabase
        .from('reseller_prices')
        .select('id,service_id,custom_price,discount_percent')
        .eq('reseller_user_id', resellerUser.user_id);

      if (!isMounted) return;
      if (error) {
        toast.error('Error cargando precios especiales');
        setPriceRows({});
      } else {
        const rows = (data as ResellerPriceRow[] | null) || [];
        const nextRows: Record<string, PriceRowState> = {};
        rows.forEach((row) => {
          nextRows[row.service_id] = {
            id: row.id,
            custom_price: row.custom_price !== null ? String(row.custom_price) : '',
            discount_percent: row.discount_percent !== null ? String(row.discount_percent) : '',
            saving: false,
          };
        });
        setPriceRows(nextRows);
      }
      setLoadingPrices(false);
    };

    void fetchPrices();
    return () => {
      isMounted = false;
    };
  }, [open, resellerUser?.user_id]);

  const serviceRows = useMemo(
    () =>
      services.map((service) => {
        const row = priceRows[service.id] ?? EMPTY_ROW_STATE;
        const customPrice = parseNumber(row.custom_price);
        const discountPercent = parseNumber(row.discount_percent);
        const effectivePrice = customPrice !== null
          ? customPrice
          : discountPercent !== null
          ? service.price * (1 - discountPercent / 100)
          : service.price;

        return {
          service,
          row,
          customPrice,
          discountPercent,
          effectivePrice,
        };
      }),
    [services, priceRows],
  );

  const handleFieldChange = (serviceId: string, field: keyof Omit<PriceRowState, 'saving'>, value: string) => {
    setPriceRows((prev) => ({
      ...prev,
      [serviceId]: {
        ...(prev[serviceId] ?? EMPTY_ROW_STATE),
        [field]: value,
      },
    }));
  };

  const handleSave = async (serviceId: string) => {
    if (!resellerUser?.user_id) {
      return;
    }

    const row = priceRows[serviceId] ?? EMPTY_ROW_STATE;
    const customPrice = parseNumber(row.custom_price);
    const discountPercent = parseNumber(row.discount_percent);

    setPriceRows((prev) => ({
      ...prev,
      [serviceId]: {
        ...(prev[serviceId] ?? EMPTY_ROW_STATE),
        saving: true,
      },
    }));

    try {
      if (!row.id) {
        if (customPrice === null && discountPercent === null) {
          toast.success('Sin cambios para guardar');
          return;
        }

        const payload = {
          reseller_user_id: resellerUser.user_id,
          service_id: serviceId,
          custom_price: customPrice,
          discount_percent: discountPercent,
        };

        const { data, error } = await supabase
          .from('reseller_prices')
          .insert([payload])
          .select('id')
          .single();

        if (error || !data) {
          throw new Error(error?.message || 'No se pudo guardar la fila');
        }

        setPriceRows((prev) => ({
          ...prev,
          [serviceId]: {
            ...(prev[serviceId] ?? EMPTY_ROW_STATE),
            id: data.id,
            saving: false,
          },
        }));
      } else {
        const { error } = await supabase
          .from('reseller_prices')
          .update({ custom_price: customPrice, discount_percent: discountPercent })
          .eq('id', row.id);

        if (error) {
          throw new Error(error.message);
        }

        setPriceRows((prev) => ({
          ...prev,
          [serviceId]: {
            ...(prev[serviceId] ?? EMPTY_ROW_STATE),
            saving: false,
          },
        }));
      }

      toast.success('Precio guardado');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido guardando precio');
      setPriceRows((prev) => ({
        ...prev,
        [serviceId]: {
          ...(prev[serviceId] ?? EMPTY_ROW_STATE),
          saving: false,
        },
      }));
    }
  };

  if (!resellerUser) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass border border-border sm:rounded-2xl w-[95vw] md:max-w-4xl max-h-[80vh] overflow-y-auto p-4 md:p-6">
        <DialogHeader className="sticky top-0 z-10 bg-gradient-to-b from-[#0a0a0f] to-[#0a0a0f]/80 -m-4 md:-m-6 px-4 md:px-6 pt-4 md:pt-6 pb-4">
          <DialogTitle className="font-display text-base md:text-lg text-white">
            Precios especiales — {resellerUser.display_name || resellerUser.email || resellerUser.user_id}
          </DialogTitle>
          <DialogDescription className="text-xs md:text-sm text-muted-foreground">
            Ajusta precios especiales por servicio para este reseller.
          </DialogDescription>
        </DialogHeader>

        {/* Mobile Card Layout - visible only on mobile */}
        <div className="md:hidden mt-4 space-y-3">
          {(servicesLoading || loadingPrices) && (
            <div className="px-4 py-8 text-center text-muted-foreground text-sm">
              Cargando precios...
            </div>
          )}
          {!servicesLoading && !loadingPrices && serviceRows.length === 0 && (
            <div className="px-4 py-8 text-center text-muted-foreground text-sm">
              No hay servicios activos disponibles.
            </div>
          )}
          {!servicesLoading && !loadingPrices && serviceRows.map(({ service, row, effectivePrice }) => (
            <div key={service.id} className="rounded-xl border border-white/10 bg-[#07070f]/80 p-3 space-y-3">
              <div>
                <h3 className="font-semibold text-foreground text-sm">{service.name}</h3>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Precio regular</label>
                <div className="text-sm text-muted-foreground">{formatCurrency(service.price)}</div>
              </div>
              <div>
                <label htmlFor={`custom-${service.id}`} className="text-xs text-muted-foreground block mb-1">Precio personalizado</label>
                <input
                  id={`custom-${service.id}`}
                  type="number"
                  step="0.01"
                  min="0"
                  value={row.custom_price}
                  onChange={(e) => handleFieldChange(service.id, 'custom_price', e.target.value)}
                  placeholder="Ej. 12.99"
                  className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor={`discount-${service.id}`} className="text-xs text-muted-foreground block mb-1">Descuento %</label>
                <input
                  id={`discount-${service.id}`}
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={row.discount_percent}
                  onChange={(e) => handleFieldChange(service.id, 'discount_percent', e.target.value)}
                  placeholder="Ej. 15"
                  className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Precio efectivo</label>
                <div className="text-sm font-semibold text-foreground">{formatCurrency(effectivePrice)}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleSave(service.id)}
                disabled={row.saving}
                className="w-full admin-btn rounded-lg bg-primary text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 text-sm py-2"
              >
                {row.saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          ))}
        </div>

        {/* Desktop Table Layout - visible only on desktop */}
        <div className="hidden md:block mt-6 overflow-x-auto rounded-3xl border border-white/10 bg-[#07070f]/80 p-1">
          <table className="w-full min-w-[700px] table-auto text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.16em] text-muted-foreground">
                <th className="px-4 py-3">Servicio</th>
                <th className="px-4 py-3">Precio regular</th>
                <th className="px-4 py-3">Precio personalizado</th>
                <th className="px-4 py-3">Descuento %</th>
                <th className="px-4 py-3">Precio efectivo</th>
                <th className="px-4 py-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {(servicesLoading || loadingPrices) && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Cargando precios...
                  </td>
                </tr>
              )}
              {!servicesLoading && !loadingPrices && serviceRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    No hay servicios activos disponibles.
                  </td>
                </tr>
              )}
              {!servicesLoading && !loadingPrices && serviceRows.map(({ service, row, effectivePrice }) => (
                <tr key={service.id} className="border-t border-white/10">
                  <td className="px-4 py-3 align-top text-foreground">
                    {service.name}
                  </td>
                  <td className="px-4 py-3 align-top text-muted-foreground">{formatCurrency(service.price)}</td>
                  <td className="px-4 py-3 align-top">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.custom_price}
                      onChange={(e) => handleFieldChange(service.id, 'custom_price', e.target.value)}
                      placeholder="Ej. 12.99"
                      className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={row.discount_percent}
                      onChange={(e) => handleFieldChange(service.id, 'discount_percent', e.target.value)}
                      placeholder="Ej. 15"
                      className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-4 py-3 align-top text-foreground font-semibold">{formatCurrency(effectivePrice)}</td>
                  <td className="px-4 py-3 align-top text-right">
                    <button
                      type="button"
                      onClick={() => void handleSave(service.id)}
                      disabled={row.saving}
                      className="admin-btn w-full rounded-xl bg-primary text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {row.saving ? 'Guardando...' : 'Guardar'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="admin-btn bg-white/5 text-white hover:bg-white/10 text-sm"
          >
            Cerrar
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

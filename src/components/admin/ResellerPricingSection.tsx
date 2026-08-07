import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useServices } from '@/hooks/useServices';
import { toast } from 'sonner';

interface DefaultRow {
  id: string | null;
  custom_price: string;
  discount_percent: string;
}

const EMPTY_ROW: DefaultRow = {
  id: null,
  custom_price: '',
  discount_percent: '',
};

const parseNumber = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatCurrency = (value: number) => `$${value.toFixed(2)}`;

export function ResellerPricingSection() {
  const { services, loading: servicesLoading } = useServices();
  const [rows, setRows] = useState<Record<string, DefaultRow>>({});
  const [loadingDefaults, setLoadingDefaults] = useState(true);
  const [resellerCount, setResellerCount] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setLoadingDefaults(true);

      const [defaultsRes, resellersRes] = await Promise.all([
        supabase.from('reseller_price_defaults').select('id,service_id,custom_price,discount_percent'),
        supabase.from('user_roles').select('user_id').eq('role', 'reseller' as any),
      ]);

      if (!isMounted) return;

      if (defaultsRes.error) {
        toast.error('Error cargando precios de revendedores');
      } else {
        const nextRows: Record<string, DefaultRow> = {};
        (defaultsRes.data ?? []).forEach((row: any) => {
          nextRows[row.service_id] = {
            id: row.id,
            custom_price: row.custom_price !== null ? String(row.custom_price) : '',
            discount_percent: row.discount_percent !== null ? String(row.discount_percent) : '',
          };
        });
        setRows(nextRows);
      }

      if (!resellersRes.error) {
        setResellerCount((resellersRes.data ?? []).length);
      }

      setLoadingDefaults(false);
    };

    void load();
    return () => {
      isMounted = false;
    };
  }, []);

  const serviceRows = useMemo(
    () =>
      services.map((service) => {
        const row = rows[service.id] ?? EMPTY_ROW;
        const customPrice = parseNumber(row.custom_price);
        const discountPercent = parseNumber(row.discount_percent);
        const effectivePrice =
          customPrice !== null
            ? customPrice
            : discountPercent !== null
            ? service.price * (1 - discountPercent / 100)
            : service.price;

        return { service, row, effectivePrice };
      }),
    [services, rows],
  );

  const handleFieldChange = (serviceId: string, field: 'custom_price' | 'discount_percent', value: string) => {
    setRows((prev) => ({
      ...prev,
      [serviceId]: {
        ...(prev[serviceId] ?? EMPTY_ROW),
        [field]: value,
      },
    }));
  };

  const handleSaveAll = async () => {
    if (services.length === 0) return;

    setSavingAll(true);
    try {
      const defaultsPayload = services.map((service) => {
        const row = rows[service.id] ?? EMPTY_ROW;
        return {
          service_id: service.id,
          custom_price: parseNumber(row.custom_price),
          discount_percent: parseNumber(row.discount_percent),
        };
      });

      const { error: defaultsError } = await supabase
        .from('reseller_price_defaults' as any)
        .upsert(defaultsPayload, { onConflict: 'service_id' });

      if (defaultsError) {
        throw new Error(defaultsError.message);
      }

      const { data: rolesData, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'reseller' as any);

      if (rolesError) {
        throw new Error(rolesError.message);
      }

      const resellerIds = ((rolesData ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);

      if (resellerIds.length > 0) {
        const { data: existingRows, error: existingError } = await supabase
          .from('reseller_prices')
          .select('reseller_id, service_id')
          .in('reseller_id', resellerIds);

        if (existingError) {
          throw new Error(existingError.message);
        }

        const existingKeys = new Set(
          ((existingRows ?? []) as Array<{ reseller_id: string; service_id: string }>).map(
            (r) => `${r.reseller_id}::${r.service_id}`,
          ),
        );

        const inserts: Array<{ reseller_id: string; service_id: string; custom_price: number | null; discount_percent: number | null }> = [];
        const updatesByService: Array<{ service_id: string; custom_price: number | null; discount_percent: number | null; resellerIds: string[] }> = [];

        for (const payload of defaultsPayload) {
          const resellersToUpdate: string[] = [];
          for (const resellerId of resellerIds) {
            if (existingKeys.has(`${resellerId}::${payload.service_id}`)) {
              resellersToUpdate.push(resellerId);
            } else {
              inserts.push({ reseller_id: resellerId, ...payload });
            }
          }
          if (resellersToUpdate.length > 0) {
            updatesByService.push({ ...payload, resellerIds: resellersToUpdate });
          }
        }

        const updateResults = await Promise.all(
          updatesByService.map((update) =>
            supabase
              .from('reseller_prices')
              .update({ custom_price: update.custom_price, discount_percent: update.discount_percent })
              .eq('service_id', update.service_id)
              .in('reseller_id', update.resellerIds),
          ),
        );
        const failedUpdate = updateResults.find((r) => r.error);
        if (failedUpdate?.error) {
          throw new Error(failedUpdate.error.message);
        }

        if (inserts.length > 0) {
          const { error } = await supabase.from('reseller_prices').insert(inserts);
          if (error) throw new Error(error.message);
        }
      }

      setRows((prev) => {
        const next = { ...prev };
        defaultsPayload.forEach((payload) => {
          const existing = next[payload.service_id] ?? EMPTY_ROW;
          next[payload.service_id] = {
            id: existing.id,
            custom_price: existing.custom_price,
            discount_percent: existing.discount_percent,
          };
        });
        return next;
      });

      toast.success(
        resellerIds.length > 0
          ? `Precios aplicados a ${resellerIds.length} reseller${resellerIds.length === 1 ? '' : 's'}`
          : 'Precios guardados. Se aplicarán a los resellers que agregues.',
      );
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido guardando precios');
    } finally {
      setSavingAll(false);
    }
  };

  const loading = servicesLoading || loadingDefaults;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-[#07070f]/80 p-4 text-sm text-muted-foreground">
        Define un precio o descuento por servicio y se aplicará automáticamente a{' '}
        <span className="text-foreground font-semibold">
          {resellerCount === null ? 'todos los resellers' : `los ${resellerCount} reseller${resellerCount === 1 ? '' : 's'} activos`}
        </span>
        . Ya no es necesario configurar precios uno por uno desde Usuarios.
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={savingAll || loading || services.length === 0}
          className="admin-btn rounded-xl bg-primary text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 px-6"
        >
          {savingAll ? 'Aplicando...' : 'Aplicar a todos los resellers'}
        </button>
      </div>

      {/* Mobile Card Layout */}
      <div className="md:hidden space-y-3">
        {loading && (
          <div className="px-4 py-8 text-center text-muted-foreground text-sm">Cargando precios...</div>
        )}
        {!loading && serviceRows.length === 0 && (
          <div className="px-4 py-8 text-center text-muted-foreground text-sm">No hay servicios activos disponibles.</div>
        )}
        {!loading &&
          serviceRows.map(({ service, row, effectivePrice }) => (
            <div key={service.id} className="rounded-xl border border-white/10 bg-[#07070f]/80 p-3 space-y-3">
              <h3 className="font-semibold text-foreground text-sm">{service.name}</h3>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Precio regular</label>
                <div className="text-sm text-muted-foreground">{formatCurrency(service.price)}</div>
              </div>
              <div>
                <label htmlFor={`custom-${service.id}`} className="text-xs text-muted-foreground block mb-1">
                  Precio para resellers
                </label>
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
                <label htmlFor={`discount-${service.id}`} className="text-xs text-muted-foreground block mb-1">
                  Descuento %
                </label>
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
            </div>
          ))}
      </div>

      {/* Desktop Table Layout */}
      <div className="hidden md:block overflow-x-auto rounded-3xl border border-white/10 bg-[#07070f]/80 p-1">
        <table className="w-full min-w-[760px] table-auto text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.16em] text-muted-foreground">
              <th className="px-4 py-3">Servicio</th>
              <th className="px-4 py-3">Precio regular</th>
              <th className="px-4 py-3">Precio para resellers</th>
              <th className="px-4 py-3">Descuento %</th>
              <th className="px-4 py-3">Precio efectivo</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  Cargando precios...
                </td>
              </tr>
            )}
            {!loading && serviceRows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No hay servicios activos disponibles.
                </td>
              </tr>
            )}
            {!loading &&
              serviceRows.map(({ service, row, effectivePrice }) => (
                <tr key={service.id} className="border-t border-white/10">
                  <td className="px-4 py-3 align-top text-foreground">{service.name}</td>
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
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

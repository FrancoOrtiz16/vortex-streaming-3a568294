import { useEffect, useState } from 'react';
import { DollarSign } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { DrawerField, DrawerSection } from './AdminDrawer';

type Cost = Database['public']['Functions']['admin_stock_costs']['Returns'][number];
type CostProfile = { slot: number; name: string };
export type StockCostService = { id: string; name: string; plan_type: string | null };
export type StockSupplier = Pick<Database['public']['Tables']['providers']['Row'],
  'id' | 'name' | 'product_name' | 'service_id' | 'cost_per_account' | 'profiles_per_account'>;

export type StockPurchase = {
  profileSlot: number | null;
  amount: string;
  currency: string;
  provider: string;
  rate: string;
  supplierId: string;
  serviceId: string;
};

export const emptyStockPurchase: StockPurchase = {
  profileSlot: null, amount: '', currency: 'USD', provider: '', rate: '', supplierId: '', serviceId: '',
};

const serviceKey = (name: string) => name.trim().toLowerCase();
const isDollar = (currency: string) => currency === 'USD' || currency === 'USDT';

export function withSupplierCost(purchase: StockPurchase, supplier: StockSupplier) {
  const cost = Number(supplier.cost_per_account) / (purchase.profileSlot === null ? 1 : Math.max(1, supplier.profiles_per_account));
  return {
    ...purchase, supplierId: supplier.id, provider: supplier.name,
    amount: String(Number(cost.toFixed(6))), currency: 'USD', rate: '',
  };
}

export function stockPurchaseDefaults(name: string, services: StockCostService[], suppliers: StockSupplier[]) {
  const plans = services.filter((service) => serviceKey(service.name) === serviceKey(name));
  const planIds = new Set(plans.map((service) => service.id));
  const linked = suppliers.filter((supplier) => supplier.service_id && planIds.has(supplier.service_id));
  const matches = linked.length ? linked : suppliers.filter((supplier) => !supplier.service_id && serviceKey(supplier.product_name) === serviceKey(name));
  const supplier = matches.length === 1 ? matches[0] : null;
  const serviceId = supplier?.service_id ?? (plans.length === 1 ? plans[0].id : '');
  const purchase = { ...emptyStockPurchase, serviceId };
  return { purchase: supplier ? withSupplierCost(purchase, supplier) : purchase, supplier };
}

export function isStockPurchaseValid(purchase: StockPurchase) {
  const amount = Number(purchase.amount);
  const rate = Number(purchase.rate);
  return purchase.amount.trim() !== '' && Number.isFinite(amount) && amount >= 0 && amount <= 100000000
    && Boolean(purchase.supplierId || purchase.provider.trim()) && /^[A-Z]{3,5}$/.test(purchase.currency)
    && (isDollar(purchase.currency) || (Number.isFinite(rate) && rate > 0 && rate <= 1000000));
}

export function stockPurchaseValues(purchase: StockPurchase) {
  return {
    profile_slot: purchase.profileSlot,
    amount: Number(purchase.amount),
    currency: purchase.currency,
    usd_rate: isDollar(purchase.currency) ? 1 : Number(purchase.rate),
    provider: purchase.provider.trim(),
    supplier_id: purchase.supplierId || null,
    service_id: purchase.serviceId || null,
  };
}

interface StockPurchaseCostFieldsProps {
  purchase: StockPurchase;
  serviceName: string;
  services: StockCostService[];
  suppliers: StockSupplier[];
  profiles: CostProfile[];
  capacity: number;
  disabled?: boolean;
  onChange: (purchase: StockPurchase) => void;
  onSelectProfile?: (slot: number | null) => void;
}

export function StockPurchaseCostFields({ purchase, serviceName, services, suppliers, profiles, capacity,
  disabled, onChange, onSelectProfile }: StockPurchaseCostFieldsProps) {
  const plans = services.filter((service) => serviceKey(service.name) === serviceKey(serviceName) || service.id === purchase.serviceId);
  const supplier = suppliers.find((item) => item.id === purchase.supplierId);
  const change = (patch: Partial<StockPurchase>) => onChange({ ...purchase, ...patch });
  const { amount, usd_rate: rate } = stockPurchaseValues(purchase);
  const unitUsd = isStockPurchaseValid(purchase)
    ? amount * rate / (purchase.profileSlot === null ? capacity : 1)
    : null;

  return (
    <>
      <DrawerField label="Compra" full>
        <select aria-label="Tipo de compra" value={purchase.profileSlot ?? ''} disabled={disabled} onChange={(event) => {
          const slot = event.target.value ? Number(event.target.value) : null;
          if (onSelectProfile) {
            onSelectProfile(slot);
          } else {
            const next = { ...purchase, profileSlot: slot, amount: '' };
            onChange(supplier ? withSupplierCost(next, supplier) : next);
          }
        }}>
          <option value="">Cuenta completa</option>
          {profiles.map((row) => <option value={row.slot} key={row.slot}>Perfil directo · {row.name}</option>)}
        </select>
      </DrawerField>
      {plans.length > 0 && (
        <DrawerField label="Servicio vinculado" full>
          <select aria-label="Servicio vinculado" value={purchase.serviceId} disabled={disabled}
            onChange={(event) => {
              const serviceId = event.target.value;
              const linkedSuppliers = suppliers.filter((item) => item.service_id === serviceId);
              if (!onSelectProfile && !purchase.supplierId && !purchase.amount.trim() && linkedSuppliers.length === 1) {
                onChange(withSupplierCost({ ...purchase, serviceId }, linkedSuppliers[0]));
              } else {
                change({ serviceId });
              }
            }}>
            <option value="">Selecciona un plan</option>
            {plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name}{plan.plan_type ? ` · ${plan.plan_type}` : ''}</option>)}
          </select>
        </DrawerField>
      )}
      <DrawerField label="Proveedor del catálogo" full>
        <select aria-label="Proveedor del catálogo" value={purchase.supplierId} disabled={disabled} onChange={(event) => {
          const selected = suppliers.find((item) => item.id === event.target.value);
          if (selected) {
            const plan = plans.find((item) => item.id === selected.service_id);
            onChange(withSupplierCost({ ...purchase, serviceId: plan?.id ?? purchase.serviceId }, selected));
          } else {
            change({ supplierId: '', provider: '' });
          }
        }}>
          <option value="">Proveedor manual</option>
          {purchase.supplierId && !supplier && <option value={purchase.supplierId}>{purchase.provider}</option>}
          {suppliers.map((item) => <option value={item.id} key={item.id}>{item.product_name} · {item.name}</option>)}
        </select>
      </DrawerField>
      {!purchase.supplierId && (
        <DrawerField label="Nombre del proveedor" full>
          <input aria-label="Nombre del proveedor" value={purchase.provider} disabled={disabled}
            onChange={(event) => change({ provider: event.target.value })} maxLength={160} />
        </DrawerField>
      )}
      {supplier && (
        <div className="full flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Tarifa vigente {Number(withSupplierCost(purchase, supplier).amount).toFixed(2)} USD</span>
          <button type="button" className="admin-btn" disabled={disabled}
            onClick={() => onChange(withSupplierCost(purchase, supplier))}>Usar tarifa vigente</button>
        </div>
      )}
      <DrawerField label="Monto pagado">
        <input aria-label="Monto pagado" type="number" min="0" step="any" value={purchase.amount} disabled={disabled}
          onChange={(event) => change({ amount: event.target.value })} />
      </DrawerField>
      <DrawerField label="Moneda">
        <input aria-label="Moneda" value={purchase.currency} disabled={disabled}
          onChange={(event) => change({ currency: event.target.value.toUpperCase() })} maxLength={5} />
      </DrawerField>
      {!isDollar(purchase.currency) && (
        <DrawerField label="Valor en USD de una unidad de la moneda" full>
          <input aria-label="Valor en USD de una unidad de la moneda" type="number" min="0" step="any" value={purchase.rate}
            disabled={disabled} onChange={(event) => change({ rate: event.target.value })} />
        </DrawerField>
      )}
      <p className="full text-xs text-muted-foreground">
        {unitUsd === null ? 'Sin costo registrado' : `Costo por perfil: ${unitUsd.toFixed(2)} USD`}
      </p>
    </>
  );
}

function savedPurchase(cost: Cost | undefined, profileSlot: number | null, serviceId: string): StockPurchase {
  if (!cost) return { ...emptyStockPurchase, profileSlot, serviceId };
  return {
    profileSlot, amount: String(cost.amount), currency: cost.currency, rate: String(cost.usd_rate),
    provider: cost.provider ?? '', supplierId: cost.supplier_id ?? '', serviceId: cost.service_id ?? serviceId,
  };
}

export function StockPurchaseCosts({ accountId, serviceName, capacity, services, suppliers }: {
  accountId: string; serviceName: string; capacity: number; services: StockCostService[]; suppliers: StockSupplier[];
}) {
  const [profiles, setProfiles] = useState<{ id: string; slot: number; name: string }[]>([]);
  const [costs, setCosts] = useState<Cost[] | null>(null);
  const [purchase, setPurchase] = useState<StockPurchase>(emptyStockPurchase);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const matchingPlans = services.filter((service) => serviceKey(service.name) === serviceKey(serviceName));
  const fallbackService = matchingPlans.length === 1 ? matchingPlans[0].id : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [profileResult, costResult] = await Promise.all([
        supabase.rpc('admin_provider_profiles', { p_account: accountId }),
        supabase.rpc('admin_stock_costs', { p_account: accountId }),
      ]);
      if (!active) return;
      if (profileResult.error || costResult.error) {
        setLoadError(true);
        return;
      }
      setProfiles(profileResult.data ?? []);
      setCosts(costResult.data ?? []);
      setPurchase(savedPurchase(costResult.data?.find((row) => !row.profile_id), null, ''));
    };
    void load();
    return () => { active = false; };
  }, [accountId]);

  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useQuery({
    enabled: historyOpen,
    queryKey: ['stock-purchase-history', accountId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_stock_purchase_history', { p_account: accountId });
      if (error) throw error;
      return data;
    },
  });
  const historyDate = new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', dateStyle: 'medium' });

  const selectedPurchase = { ...purchase, serviceId: purchase.serviceId || fallbackService };

  function select(profileSlot: number | null) {
    const id = profiles.find((row) => row.slot === profileSlot)?.id ?? null;
    setPurchase(savedPurchase(costs?.find((row) => row.profile_id === id), profileSlot, fallbackService));
  }

  async function save() {
    if (!isStockPurchaseValid(selectedPurchase)) return;
    setBusy(true);
    try {
      const values = stockPurchaseValues(selectedPurchase);
      const { error } = await supabase.rpc('admin_save_stock_purchase', {
        p_account: accountId, p_profile_slot: values.profile_slot, p_amount: values.amount,
        p_currency: values.currency, p_usd_rate: values.usd_rate, p_provider: values.provider,
        p_supplier: values.supplier_id, p_service: values.service_id,
      });
      if (error) throw error;
      const { data, error: refreshError } = await supabase.rpc('admin_stock_costs', { p_account: accountId });
      if (refreshError) throw refreshError;
      setCosts(data ?? []);
      if (historyOpen) void history.refetch();
      toast.success('Costo de proveedor guardado');
    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudo guardar el costo');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DrawerSection title="Costo de proveedor" icon={DollarSign}>
      {costs === null ? (
        <p className="full text-xs text-muted-foreground">{loadError ? 'No se pudieron cargar los costos.' : 'Cargando costos…'}</p>
      ) : (
        <>
          <StockPurchaseCostFields purchase={selectedPurchase} serviceName={serviceName} capacity={capacity} services={services}
            suppliers={suppliers} profiles={profiles} onChange={setPurchase} onSelectProfile={select} disabled={busy} />
          <button type="button" className="admin-btn full" onClick={() => void save()}
            disabled={busy || !isStockPurchaseValid(selectedPurchase)}>Guardar costo</button>
          <details className="full text-sm" open={historyOpen} onToggle={(event) => setHistoryOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer">Historial de costos pagados</summary>
            {history.isPending && historyOpen && <p className="mt-2 text-xs">Cargando historial…</p>}
            {history.isError && <p className="mt-2 text-xs text-rose-300">No se pudo consultar el historial.</p>}
            {history.data?.length === 0 && <p className="mt-2 text-xs text-muted-foreground">Aún no hay cambios de costo registrados.</p>}
            {history.data && history.data.length > 0 && (
              <ul className="mt-2 space-y-2 text-xs">
                {history.data.map((entry) => (
                  <li className="rounded-lg border border-[#283042] p-2" key={entry.id}>
                    <strong>{entry.amount.toFixed(2)} {entry.currency}</strong>
                    <span className="ml-2 text-muted-foreground">{entry.units} {entry.units === 1 ? 'perfil' : 'perfiles'} · {historyDate.format(new Date(entry.recorded_at))}</span>
                    {entry.provider_name && <p className="mt-1 text-muted-foreground">{entry.provider_name}</p>}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </DrawerSection>
  );
}

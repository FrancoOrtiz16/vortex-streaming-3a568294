import { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import useResellerPrice from '@/hooks/useResellerPrice';
import { formatDurationLabel } from '@/lib/durationVariants';
import {
  fetchRenewalPlanOptions,
  isRenewalPlanChoiceSupported,
  proportionalRenewalPrice,
  type RenewalPlanOption,
} from '@/lib/renewalPlanOptions';
import { setRenewalPlan, type CartProduct } from '@/store/cartStore';

interface RenewalPlanSelectorProps {
  product: CartProduct;
  formatPrice: (usd: number) => string;
}

/**
 * Selector de "Renovar por:" en cada renovación del carrito: 15 días, 1 mes,
 * 3 y 6 meses, 1 año y 18 meses (ver src/lib/renewalPlanOptions.ts). Por
 * defecto queda el plan de la suscripción. No se muestra si la base todavía
 * no admite elegir el tiempo.
 */
export function RenewalPlanSelector({ product, formatPrice }: RenewalPlanSelectorProps) {
  const { isReseller, loading: priceLoading, getPrice } = useResellerPrice();
  const [options, setOptions] = useState<RenewalPlanOption[]>([]);
  const defaultServiceId = product.renewal_default_service_id ?? product.id;
  const subscriptionId = product.subscription_id;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!(await isRenewalPlanChoiceSupported())) return;
        const loaded = await fetchRenewalPlanOptions(defaultServiceId);
        if (!cancelled) setOptions(loaded);
      } catch (error) {
        console.warn('[RenewalPlanSelector] No se pudieron cargar los tiempos de renovación:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [defaultServiceId]);

  if (!subscriptionId || options.length < 2 || priceLoading) return null;

  // Mismo precio que cobra el checkout: el de reseller para un reseller,
  // y proporcional si ese tiempo no existe en el catálogo.
  const priceOf = (option: RenewalPlanOption) => {
    const unit = isReseller
      ? getPrice(option.serviceId, option.servicePrice, option.servicePromoRegularPrice)
      : option.servicePrice;
    return proportionalRenewalPrice(unit, option.serviceDays, option.durationDays);
  };

  const defaultOption = options.find((o) => o.isDefault);
  const selectedDays = product.renewal_days ?? defaultOption?.durationDays;

  const handleChange = (value: string) => {
    const option = options.find((o) => String(o.durationDays) === value);
    if (!option) return;
    setRenewalPlan(subscriptionId, {
      serviceId: option.serviceId,
      name: option.name,
      price: priceOf(option),
      durationDays: option.durationDays,
      serviceDays: option.serviceDays,
      isDefault: option.isDefault,
      proportional: option.proportional,
    });
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className="text-[11px] text-muted-foreground">Renovar por:</span>
      <Select value={selectedDays ? String(selectedDays) : undefined} onValueChange={handleChange}>
        <SelectTrigger aria-label="Tiempo de renovación" className="h-8 w-auto min-w-[180px] rounded-lg text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.durationDays} value={String(option.durationDays)} className="text-xs">
              {formatDurationLabel(option.durationDays)} · {formatPrice(priceOf(option))}
              {option.isDefault ? ' (tu plan)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

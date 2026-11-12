import { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import useResellerPrice from '@/hooks/useResellerPrice';
import { formatDurationLabel } from '@/lib/durationVariants';
import {
  fetchRenewalPlanOptions,
  isPurchasePlanChoiceSupported,
  isRenewalPlanChoiceSupported,
  proportionalRenewalPrice,
  type RenewalPlanOption,
} from '@/lib/renewalPlanOptions';
import { setPurchasePlan, setRenewalPlan, type CartProduct } from '@/store/cartStore';

interface PlanDurationSelectorProps {
  product: CartProduct;
  formatPrice: (usd: number) => string;
  /** Carrito lateral: etiqueta y selector en una sola fila que ocupa el
   * ancho disponible, con un selector más bajo. */
  compact?: boolean;
}

/**
 * Selector de tiempo en cada ítem de streaming del carrito: "Renovar por:"
 * en una renovación y "Comprar por:" en una compra nueva. 15 días, 1 mes,
 * 3 y 6 meses, 1 año y 18 meses (ver src/lib/renewalPlanOptions.ts), más el
 * plan del servicio, que queda por defecto. En una compra nueva solo los
 * tiempos mayores al plan: es el mismo plan con días por adelantado. No se
 * muestra si la base todavía no admite elegir el tiempo.
 */
export function PlanDurationSelector({ product, formatPrice, compact = false }: PlanDurationSelectorProps) {
  const { isReseller, loading: priceLoading, getPrice } = useResellerPrice();
  const [options, setOptions] = useState<RenewalPlanOption[]>([]);
  const isRenewal = Boolean(product.renewal);
  const defaultServiceId = isRenewal ? product.renewal_default_service_id ?? product.id : product.id;
  const subscriptionId = product.subscription_id;
  const cartKey = product.cart_key ?? product.id;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supported = isRenewal ? await isRenewalPlanChoiceSupported() : await isPurchasePlanChoiceSupported();
        if (!supported) return;
        const loaded = await fetchRenewalPlanOptions(defaultServiceId);
        const planDays = loaded.find((o) => o.isDefault)?.durationDays ?? 0;
        if (!cancelled) setOptions(isRenewal ? loaded : loaded.filter((o) => o.durationDays >= planDays));
      } catch (error) {
        console.warn('[PlanDurationSelector] No se pudieron cargar los tiempos:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [defaultServiceId, isRenewal]);

  if ((isRenewal && !subscriptionId) || options.length < 2 || priceLoading) return null;

  // Mismo precio que cobra el checkout: el de reseller para un reseller,
  // y proporcional si ese tiempo no existe en el catálogo.
  const priceOf = (option: RenewalPlanOption) => {
    const unit = isReseller
      ? getPrice(option.serviceId, option.servicePrice, option.servicePromoRegularPrice)
      : option.servicePrice;
    return proportionalRenewalPrice(unit, option.serviceDays, option.durationDays);
  };

  const defaultOption = options.find((o) => o.isDefault);
  const selectedDays = isRenewal
    ? product.renewal_days ?? defaultOption?.durationDays
    : product.duration_days ?? defaultOption?.durationDays;

  const handleChange = (value: string) => {
    const option = options.find((o) => String(o.durationDays) === value);
    if (!option) return;
    const choice = {
      serviceId: option.serviceId,
      name: option.name,
      price: priceOf(option),
      durationDays: option.durationDays,
      serviceDays: option.serviceDays,
      isDefault: option.isDefault,
      proportional: option.proportional,
    };
    if (isRenewal) {
      setRenewalPlan(subscriptionId as string, choice);
    } else {
      setPurchasePlan(cartKey, choice);
    }
  };

  return (
    <div className={compact ? 'mt-2 flex items-center gap-2' : 'mt-2 flex flex-wrap items-center gap-2'}>
      <span className="shrink-0 text-[11px] text-muted-foreground">{isRenewal ? 'Renovar por:' : 'Comprar por:'}</span>
      <Select value={selectedDays ? String(selectedDays) : undefined} onValueChange={handleChange}>
        <SelectTrigger
          aria-label={isRenewal ? 'Tiempo de renovación' : 'Tiempo de compra'}
          className={compact
            ? 'h-7 min-w-0 flex-1 rounded-md border-white/10 bg-white/[0.04] px-2.5 py-0 text-xs focus:ring-1 focus:ring-[#1a8cff]/60 focus:ring-offset-0'
            : 'h-8 w-auto min-w-[180px] rounded-lg text-xs'}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.durationDays} value={String(option.durationDays)} className="text-xs">
              {formatDurationLabel(option.durationDays)} · {formatPrice(priceOf(option))}
              {isRenewal && option.isDefault ? ' (tu plan)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

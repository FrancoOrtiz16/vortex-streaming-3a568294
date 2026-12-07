import { motion } from 'framer-motion';
import { Clock, Minus, Plus, Trash2 } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { getPlanBadge } from '@/hooks/shop/useCartLineActions';
import ServiceLogo from '@/components/shop/ServiceLogo';
import { PlanDurationSelector } from '@/components/shop/PlanDurationSelector';
import { getServiceStyles } from '@/lib/serviceStyles';
import type { CartProduct } from '@/store/cartStore';

interface CartLineItemProps {
  item: { product: CartProduct; quantity: number };
  index: number;
  onDecrement: () => void;
  onIncrement: () => void;
  /** Panel lateral: siempre en dos renglones y un poco más compacto. En la
   * página, desde pantallas grandes, todo va en una sola fila. */
  compact?: boolean;
}

/**
 * Una línea del carrito con el formato original de la página del carrito:
 * logo, nombre y etiquetas (plan, "20-30 min", precio c/u), el selector de
 * tiempo cuando aplica y, debajo, cantidad, precio en dorado y eliminar. La
 * usan CartPage y CartDrawer, así las dos se ven y funcionan igual.
 */
const CartLineItem = ({ item, index, onDecrement, onIncrement, compact = false }: CartLineItemProps) => {
  const { removeItem } = useCart();
  const { formatMoney, rate, purchaseRate } = useCurrency();
  const lineTotal = item.product.price * item.quantity;
  const key = item.product.cart_key || item.product.id;

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.05 }}
      className={`glass rounded-xl flex flex-col ${compact ? 'gap-3 p-3' : 'gap-4 p-4 lg:flex-row lg:items-center'}`}
    >
      <div className={`flex flex-1 min-w-0 ${compact ? 'items-start gap-3' : 'items-center gap-4'}`}>
        <div className={`${compact ? 'w-10 h-10' : 'w-11 h-11'} rounded-xl flex items-center justify-center shrink-0 overflow-hidden bg-secondary/60 border border-border p-1.5`}>
          <ServiceLogo
            src={item.product.image || '/logo192.png'}
            alt={item.product.name}
            accent={getServiceStyles(item.product.name).accent}
            className="w-full h-full object-contain"
          />
        </div>
        <div className={`min-w-0 ${compact ? 'flex-1' : ''}`}>
          <h3 className="font-display font-semibold text-sm truncate">{item.product.name}</h3>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            {item.product.renewal ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/10 text-primary border border-primary/20">
                Renovación
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border">
                {getPlanBadge(item.product.category, item.product.duration_days ?? 30)}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border flex items-center gap-1">
              <Clock className="w-2.5 h-2.5" />
              20-30 min
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border">
              {formatMoney(item.product.price, 'USD')} c/u
            </span>
          </div>
          {item.product.renewal && (
            <p className="text-[11px] text-primary mt-1">
              Renovando servicio: {item.product.unique_service_id || item.product.subscription_id}
            </p>
          )}
          {/* Recargas gaming no tienen duración, y el producto en oferta de
              una promoción de complemento se lleva con descuento solo en su
              plan. */}
          {(item.product.renewal || (item.product.product_type !== 'gaming_topup' && !item.product.bundle_promo_id)) && (
            <PlanDurationSelector
              product={item.product}
              formatPrice={(usd) => formatMoney(usd, 'USD')}
              compact={compact}
            />
          )}
        </div>
      </div>

      {/* Panel lateral: cantidad a la izquierda y, a la derecha, el precio
          junto al botón de eliminar, separados del bloque de arriba por una
          línea fina. */}
      <div className={compact
        ? 'flex items-center gap-2 border-t border-white/[0.06] pt-2.5'
        : 'flex items-center gap-4 justify-between lg:justify-end'}
      >
        {!item.product.renewal && (
          <div className="flex items-center rounded-lg border border-border overflow-hidden">
            <button
              type="button"
              onClick={onDecrement}
              disabled={item.quantity <= 1}
              aria-label={`Quitar una unidad de ${item.product.name}`}
              className="w-7 h-7 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="w-8 text-center text-xs font-semibold">{item.quantity}</span>
            <button
              type="button"
              onClick={onIncrement}
              aria-label={`Agregar una unidad de ${item.product.name}`}
              className="w-7 h-7 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className={`text-right whitespace-nowrap ${compact ? 'ml-auto leading-tight' : ''}`}>
          <div className="font-display font-bold gold-text text-sm">
            {formatMoney(lineTotal, 'USD')}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {formatMoney(lineTotal * (item.product.renewal ? rate : purchaseRate), 'VES')}
          </div>
        </div>

        <button
          type="button"
          onClick={() => removeItem(key)}
          aria-label={`Eliminar ${item.product.name} del carrito`}
          className={`rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors ${compact ? '-mr-1 p-1.5' : 'p-2'}`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </motion.div>
  );
};

export default CartLineItem;

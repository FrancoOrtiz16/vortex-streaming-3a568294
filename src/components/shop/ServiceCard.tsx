import { motion } from 'framer-motion';
import { ShoppingCart } from 'lucide-react';
import { Service } from '@/hooks/useServices';
import { useCart } from '@/hooks/useCart';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useResponsive } from '@/hooks/useResponsive';
import { toast } from 'sonner';
import { formatPromoEndShort, isPromoSaving, promoDiscountPercent } from '@/lib/servicePricePromotions';
import PromoCountdownBadge from '@/components/shop/PromoCountdownBadge';

interface ServiceCardProps {
  service: Service;
  index: number;
}

const ServiceCard = ({ service, index }: ServiceCardProps) => {
  const { addItem } = useCart();
  const { isReseller, getPrice, getPriceWithoutPromo } = useResellerPrice();
  const effectivePrice = getPrice(service.id, service.price);
  // Ver ProductCard: tachado y "-X%" contra lo que ESTA persona pagaría sin
  // la rebaja (el reseller, contra su propio precio normal).
  const priceBeforePromo = getPriceWithoutPromo(service.id, service.price, service.promo_regular_price ?? null);
  const showPromoPrice = service.promo_regular_price != null && isPromoSaving(priceBeforePromo, effectivePrice);

  const handleAdd = () => {
    addItem({
      id: service.id,
      name: service.name,
      description: service.description,
      price: effectivePrice,
      category: service.category as 'streaming' | 'gaming_subscription',
      image: service.image_url,
      badge: service.badge || undefined,
      duration_days: 30,
      cart_key: `${service.id}-30`,
    });
    toast.success(`${service.name} añadido al carrito`);
  };

  const { shouldAnimateOnDevice } = useResponsive();

  return (
    <motion.div
      initial={shouldAnimateOnDevice ? { opacity: 0, y: 30 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={shouldAnimateOnDevice ? { duration: 0.4, delay: index * 0.08 } : { duration: 0 }}
      layout={false}
      className="group relative rounded-2xl overflow-hidden flex flex-col min-w-0 w-full"
      style={{
        background: 'linear-gradient(180deg, hsl(215 25% 12%) 0%, hsl(220 20% 8%) 100%)',
        border: '1px solid hsla(210, 100%, 55%, 0.1)',
      }}
    >
      {service.badge && (
        <span className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider gradient-neon text-primary-foreground">
          {service.badge}
        </span>
      )}

      {/* Logo area */}
      <div className="relative flex items-center justify-center h-40 p-6 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-transparent" />
        <img
          src={service.image_url}
          alt={`Logo de ${service.name} - ${service.plan_type} disponible en Vortex Streaming`}
          className="w-full h-auto max-h-24 object-contain"
          style={{ maxWidth: '100%' }}
          loading="lazy"
        />
      </div>

      {/* Info */}
      <div className="px-5 pb-5 flex flex-col flex-1 text-center">
        <h3 className="font-display font-bold text-base mb-0.5" itemProp="name">{service.name}</h3>
        <p className="text-[11px] uppercase tracking-widest text-muted-foreground mb-4">
          {service.plan_type}
        </p>

        <div className="flex-1 mb-4">
          <p className="text-xs leading-snug text-muted-foreground [text-wrap:pretty]">
            {service.description}
          </p>
        </div>

        {showPromoPrice && (
          <div className="flex justify-center mb-1">
            <PromoCountdownBadge
              endsAt={service.promo_ends_at}
              discountPercent={promoDiscountPercent(priceBeforePromo, effectivePrice)}
            />
          </div>
        )}
        {showPromoPrice && (
          <div className="text-xs font-semibold text-muted-foreground line-through">
            ${priceBeforePromo.toFixed(2)}
          </div>
        )}
        <div className="font-display font-bold text-3xl mb-2 neon-text">
          ${effectivePrice.toFixed(2)}
        </div>
        {showPromoPrice && service.promo_ends_at && (
          <div className="hidden sm:block text-[11px] font-medium text-emerald-300/90 -mt-1 mb-3">
            Hasta el {formatPromoEndShort(service.promo_ends_at)}
          </div>
        )}

        {isReseller && effectivePrice !== service.price && (
          <div className="text-[11px] font-semibold text-purple-300 uppercase tracking-[0.2em] mb-3">
            PRECIO RESELLER
          </div>
        )}

        <button
          onClick={handleAdd}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold transition-colors duration-300 border border-[hsla(210,100%,55%,0.2)] bg-[hsla(210,100%,55%,0.1)] text-[hsl(210,100%,65%)] hover:bg-[hsl(210,100%,55%)] hover:text-[hsl(220,20%,4%)]"
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          Añadir al Carrito
        </button>
      </div>
    </motion.div>
  );
};

export default ServiceCard;

import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { clearCart, getCartItems, initCartForUser } from '@/store/cartStore';
import { supabase } from '@/integrations/supabase/client';

import { binanceCartFingerprint, isTransferCheckoutObserved, transferDeliveryNoticeKey } from '@/lib/shop/binanceTransferCheckout';

export function BinanceTransferNotifications() {
  const { user, isAdmin, isReseller } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    initCartForUser(userId, isAdmin, isReseller);
    let active = true;
    const displayed = new Set<string>();

    async function refresh() {
      const { data, error } = await supabase.rpc('my_recent_binance_transfer_deliveries');
      if (!active || error) return;
      for (const payment of data) {
        const key = transferDeliveryNoticeKey(userId!, payment.payment_id, payment.delivery_status);
        if (displayed.has(key)) continue;
        try {
          if (localStorage.getItem(key)) continue;
          const checkoutKey = `vortex:binance-checkout:${userId}`;
          const checkout = JSON.parse(localStorage.getItem(checkoutKey) ?? 'null');
          if (checkout?.id === payment.payment_id) {
            if (isTransferCheckoutObserved(payment.payment_id)) continue;
            localStorage.removeItem(checkoutKey);
            if (checkout.cart === binanceCartFingerprint(getCartItems())) clearCart();
          }
          localStorage.setItem(key, '1');
        } catch {
          // The notice remains deduplicated for the current page.
        }
        displayed.add(key);
        toast.success(payment.delivery_status === 'awaiting_credentials'
          ? 'Pago confirmado. Te entregaremos las credenciales en tu panel.'
          : payment.is_renewal ? 'Tu renovación se completó' : 'Tu compra se entregó. Consulta tus accesos en el panel.');
      }
    }

    void refresh();
    const timer = window.setInterval(() => void refresh(), 60000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [isAdmin, isReseller, userId]);
  return null;
}

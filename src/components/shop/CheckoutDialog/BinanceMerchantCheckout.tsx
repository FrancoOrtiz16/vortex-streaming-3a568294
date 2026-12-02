import { useEffect, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { CartItem } from '@/store/cartStore';

interface Payment {
  id: string;
  url?: string;
  cart?: string;
  delivery?: 'pending' | 'manual';
}

interface Props {
  userId: string;
  items: CartItem[];
  total: number;
  eligible: boolean;
  onDelivered: (sameCart: boolean) => void;
  onLockChange: (locked: boolean) => void;
}

export function BinanceMerchantCheckout({ userId, items, total, eligible, onDelivered, onLockChange }: Props) {
  const storageKey = `vortex:binance-checkout:${userId}`;
  const [payment, setPayment] = useState<Payment | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Payment | null;
      return saved?.id ? saved : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const deliveryPending = payment?.delivery === 'pending';
  const review = payment?.delivery === 'manual';
  const cart = JSON.stringify(items.map(({ product, quantity }) => [
    product.cart_key ?? product.id, quantity, product.purchase_days, product.renewal_days,
  ]));

  useEffect(() => {
    onLockChange(Boolean(payment));
  }, [payment, onLockChange]);

  function remember(next: Payment | null) {
    setPayment(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch {
      // The active checkout can still be verified in this tab.
    }
  }

  async function run(start: boolean) {
    setBusy(true);
    setStatus('');
    try {
      if (start) {
        const id = payment?.id ?? crypto.randomUUID();
        const originalCart = payment?.cart ?? cart;
        remember({ id, cart: originalCart });
        const { data, error } = await supabase.functions.invoke('binance-pay-create', {
          body: {
            requestId: id, total: Number(total.toFixed(2)),
            lines: items.map(({ product, quantity }) => ({
              service_id: product.id,
              subscription_id: product.renewal ? product.subscription_id : undefined,
              days: product.renewal ? product.renewal_days : product.purchase_days,
              quantity,
            })),
          },
        });
        if (error || !data?.paymentId) {
          const details = await error?.context?.json?.().catch(() => null);
          if (error?.context?.status === 400) remember(null);
          throw new Error(details?.error ?? 'No se pudo iniciar Binance Pay. Puedes usar el comprobante.');
        }
        let url: string | undefined;
        if (data.checkoutUrl) {
          const href = new URL(data.checkoutUrl);
          if (href.protocol !== 'https:' || !/(^|\.)binance\.com$/.test(href.hostname)) {
            throw new Error('Binance devolvió un enlace de pago inválido.');
          }
          url = href.href;
        }
        remember({ id: data.paymentId, url, cart: originalCart });
        return;
      }

      if (!payment) return;
      const { data, error } = await supabase.functions.invoke('binance-pay-verify', {
        body: { paymentId: payment.id, retryDelivery: true },
      });
      if (error) {
        if (error.context?.status === 404) remember(null);
        throw new Error('No se pudo verificar el pago. Vuelve a intentarlo.');
      }
      if (data?.status === 'paid' && data.delivery === 'delivered') {
        remember(null);
        onDelivered(payment.cart === cart);
      } else if (data?.status === 'paid') {
        const pending = data.delivery === 'pending';
        remember({ ...payment, delivery: pending ? 'pending' : 'manual' });
        setStatus(pending ? 'Pago confirmado · entrega pendiente' : 'Pago confirmado · requiere revisión');
      } else if (data?.status === 'expired' || data?.status === 'failed') {
        remember(null);
        setStatus('El pago venció o fue rechazado.');
      } else {
        setStatus('Binance todavía está procesando el pago.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'No se pudo consultar Binance Pay.');
    } finally {
      setBusy(false);
    }
  }

  if (!eligible && !payment && !status) return null;

  return (
    <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
      <p className="text-sm font-semibold">Binance Pay con verificación automática</p>
      {payment?.url && !deliveryPending && !review && (
        <a className="inline-flex items-center gap-2 text-sm text-emerald-300" href={payment.url}
          target="_blank" rel="noopener noreferrer">
          <ExternalLink className="h-4 w-4" /> Pagar en Binance
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        {eligible && !payment?.url && !deliveryPending && !review && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(true)}>
            {payment ? 'Recuperar enlace de pago' : 'Generar enlace de pago'}
          </button>
        )}
        {payment && !review && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(false)}>
            {deliveryPending ? 'Reintentar entrega' : 'Verificar pago'}
          </button>
        )}
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      </div>
      {(status || deliveryPending || review) && <p role="status" className="text-sm text-muted-foreground">
        {status || (review ? 'Pago confirmado · requiere revisión' : 'Pago confirmado · entrega pendiente')}
      </p>}
    </div>
  );
}

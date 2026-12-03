import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { binanceCartFingerprint, observeTransferCheckout, transferDeliveryNoticeKey } from '@/lib/shop/binanceTransferCheckout';
import type { CartItem } from '@/store/cartStore';
import { setVisibleInterval } from '@/lib/pageVisibility';

const VERIFY_WINDOW_MS = 5 * 60 * 1000;

interface Payment {
  id: string;
  url?: string;
  payId?: string;
  amount?: string;
  expiresAt?: string;
  startedAt?: number;
  channel?: 'transfer';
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
  const inFlight = useRef(false);
  const [transferAvailable, setTransferAvailable] = useState(false);
  const [transferState, setTransferState] = useState('');
  const [orderId, setOrderId] = useState('');
  const [status, setStatus] = useState('');
  const deliveryPending = payment?.delivery === 'pending';
  const review = payment?.delivery === 'manual';
  const cart = binanceCartFingerprint(items);

  useEffect(() => {
    onLockChange(Boolean(payment));
  }, [payment, onLockChange]);

  useEffect(() => {
    if (!eligible) return;
    let active = true;
    void supabase.functions.invoke('binance-pay-create', { body: { channel: 'transfer' } }).then(({ data }) => {
      if (active) setTransferAvailable(data?.available === true);
    });
    return () => { active = false; };
  }, [eligible]);

  function remember(next: Payment | null) {
    setPayment(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch {
      // The active checkout can still be verified in this tab.
    }
  }

  async function run(start: boolean, channel?: 'transfer', submittedOrderId?: string, background = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!background) {
      setBusy(true);
      setStatus('');
    }
    try {
      if (start) {
        setTransferState('');
        setOrderId('');
        const id = payment?.id ?? crypto.randomUUID();
        const originalCart = payment?.cart ?? cart;
        remember({ id, cart: originalCart, channel });
        const { data, error } = await supabase.functions.invoke('binance-pay-create', {
          body: {
            requestId: id, channel, total: Number(total.toFixed(2)),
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
          const message = typeof details?.error === 'string'
            ? details.error.replace(/ o envía un comprobante| Envía tu comprobante para revisión\./g, '')
            : 'No se pudo iniciar Binance Pay. Intenta de nuevo o cambia de método de pago.';
          throw new Error(message);
        }
        let url: string | undefined;
        if (data.checkoutUrl) {
          const href = new URL(data.checkoutUrl);
          if (href.protocol !== 'https:' || !/(^|\.)binance\.com$/.test(href.hostname)) {
            throw new Error('Binance devolvió un enlace de pago inválido.');
          }
          url = href.href;
        }
        remember({ id: data.paymentId, url, cart: originalCart,
          payId: data.payId, expiresAt: data.expiresAt, amount: data.amount == null ? undefined : String(data.amount),
          channel: data.channel === 'transfer' ? 'transfer' : undefined, startedAt: Date.now() });
        if (data.channel === 'transfer') setStatus('Buscando tu transferencia en Binance Pay.');

        return;
      }

      if (!payment) return;
      const { data, error } = await supabase.functions.invoke('binance-pay-verify', {
        body: { paymentId: payment.id, retryDelivery: !background,
          ...(submittedOrderId ? { binanceOrderId: submittedOrderId } : {}) },
      });
      if (error) {
        if (error.context?.status === 404) remember(null);
        throw new Error('No se pudo verificar el pago. Vuelve a intentarlo.');
      }
      if (data?.status === 'paid' && data.delivery === 'delivered') {
        if (payment.channel === 'transfer') {
          try { localStorage.setItem(transferDeliveryNoticeKey(userId, payment.id), '1'); } catch { /* optional storage */ }
        }
        remember(null);
        onDelivered(payment.cart === cart);
      } else if (data?.status === 'paid') {
        const pending = data.delivery === 'pending';
        remember({ ...payment, delivery: pending ? 'pending' : 'manual' });
        setStatus(pending ? 'Pago confirmado · entrega pendiente' : 'Pago confirmado · requiere revisión');
      } else if (data?.status === 'expired' || data?.status === 'failed') {
        remember(null);
        setStatus('El pago venció o fue rechazado.');
      } else if (payment.channel === 'transfer') {
        setTransferState(data?.transferState ?? '');
        switch (data?.transferState) {
          case 'ambiguous':
            setStatus(submittedOrderId ? 'Buscando el Id. de orden indicado.' : 'Hay coincidencias ambiguas. Ingresa el Id. de orden que muestra Binance.');
            break;
          case 'review':
            setStatus('Binance no devolvió un identificador que permita distinguir estas transferencias. El pago requiere revisión.');
            break;
          case 'used':
            setStatus('Ese Id. de orden ya se aplicó a otro pago.');
            break;
          default:
            setStatus('La transferencia aún no aparece en el historial de Binance.');
        }
      } else {
        setStatus('Binance todavía está procesando el pago.');
      }
    } catch (error) {
      if (!background) setStatus(error instanceof Error ? error.message : 'No se pudo consultar Binance Pay.');
    } finally {
      inFlight.current = false;
      if (!background) setBusy(false);
    }
  }

  const checkInBackground = useRef<() => void>(() => undefined);
  useEffect(() => {
    checkInBackground.current = () => { void run(false, undefined, undefined, true); };
  });
  const watching = payment?.channel === 'transfer' && Boolean(payment.payId) && !review;
  useEffect(() => {
    if (!watching) return;
    const stopObserving = observeTransferCheckout(payment!.id);
    // Auto-verification lives only for the 5-minute window after the order is created.
    const windowEnd = Math.min(
      (payment!.startedAt ?? Date.now()) + VERIFY_WINDOW_MS,
      payment!.expiresAt ? new Date(payment!.expiresAt).getTime() : Infinity,
    );
    if (Date.now() >= windowEnd) {
      stopObserving();
      setStatus('La verificación automática terminó. Si ya pagaste, pulsa verificar.');
      return;
    }
    checkInBackground.current();
    const stopTimer = setVisibleInterval(() => checkInBackground.current(), 15000);
    const stopWindow = setTimeout(() => {
      stopTimer(); stopObserving();
      setStatus('La verificación automática terminó. Si ya pagaste, pulsa verificar.');
    }, windowEnd - Date.now());
    return () => { stopObserving(); stopTimer(); clearTimeout(stopWindow); };
  }, [watching, payment?.id]);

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
      {payment?.payId && !deliveryPending && !review && (
        <div className="space-y-1 text-sm">
          <p>Envía exactamente <strong>{payment.amount} USDT</strong> al Pay ID <strong>{payment.payId}</strong>.</p>
          {payment.expiresAt && <p className="text-muted-foreground">
            La orden vence a las {new Intl.DateTimeFormat('es-VE', {
              timeZone: 'America/Caracas', hour: 'numeric', minute: '2-digit',
            }).format(new Date(payment.expiresAt))} (Venezuela).
          </p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {eligible && !payment?.url && !payment?.payId && payment?.channel !== 'transfer' && !deliveryPending && !review && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(true)}>
            {payment ? 'Recuperar enlace de pago' : 'Generar enlace de pago'}
          </button>
        )}
        {eligible && transferAvailable && !payment && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(true, 'transfer')}>
            Pagar por Pay ID
          </button>
        )}
        {payment?.channel === 'transfer' && !payment.payId && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(true, 'transfer')}>
            Recuperar Pay ID
          </button>
        )}
        {payment && !review && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run(false)}>
            {deliveryPending ? 'Reintentar entrega' : 'Verificar pago'}
          </button>
        )}
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      </div>
      {payment?.channel === 'transfer' && ['ambiguous', 'used'].includes(transferState) && !deliveryPending && !review && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (/^\d{18}$/.test(orderId)) void run(false, undefined, orderId);
        }}>
          <label className="text-sm">
            Id. de orden de Binance
            <input className="inl mt-1" value={orderId} inputMode="numeric" maxLength={18}
              onChange={(event) => setOrderId(event.target.value.replace(/\D/g, ''))} />
          </label>
          <button type="submit" className="admin-btn" disabled={busy || !/^\d{18}$/.test(orderId)}>Verificar Id.</button>
        </form>
      )}
      {(status || deliveryPending || review) && <p role="status" className="text-sm text-muted-foreground">
        {status || (review ? 'Pago confirmado · requiere revisión' : 'Pago confirmado · entrega pendiente')}
      </p>}
    </div>
  );
}

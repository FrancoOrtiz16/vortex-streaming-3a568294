import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '@/integrations/supabase/client';
import { binanceCartFingerprint, observeTransferCheckout, transferDeliveryNoticeKey } from '@/lib/shop/binanceTransferCheckout';
import type { CartItem } from '@/store/cartStore';
import { setVisibleInterval } from '@/lib/pageVisibility';

const BINANCE_SEND_URL = 'https://www.binance.com/es/my/payment/send';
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
  onCancelled?: (sameCart: boolean) => void;
  onLockChange: (locked: boolean) => void;
}

export function BinanceMerchantCheckout({ userId, items, total, eligible, onDelivered, onCancelled, onLockChange }: Props) {
  const storageKey = `vortex:binance-checkout:${userId}`;
  const [payment, setPayment] = useState<Payment | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Payment | null;
      return saved?.id ? saved : null;
    } catch {
      return null;
    }
  });
  const [remaining, setRemaining] = useState<number | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [transferAvailable, setTransferAvailable] = useState(false);
  const [verificationIssue, setVerificationIssue] = useState('');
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
    void supabase.functions.invoke('binance-pay-create', { body: { action: 'availability' } }).then(({ data }) => {
      if (!active) return;
      setTransferAvailable(data?.available === true);
      if (data?.available !== true) setStatus((current) => current || 'Binance Pay no está disponible en este momento.');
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

  async function run(start: boolean, channel?: 'transfer', submittedOrderId?: string, background = false, cancel = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!background) {
      setBusy(true);
      setStatus('');
    }
    try {
      if (start) {
        setVerificationIssue('');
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
          payId: data.receiver ?? data.payId, expiresAt: data.expiresAt, amount: data.amount == null ? undefined : String(data.amount),
          channel: data.channel === 'transfer' ? 'transfer' : undefined, startedAt: Date.now() });
        if (data.channel === 'transfer') setStatus('Buscando tu transferencia en Binance Pay.');

        return;
      }

      if (!payment) return;
      const { data, error } = await supabase.functions.invoke('binance-pay-verify', {
        body: { paymentId: payment.id, retryDelivery: !background,
          ...(submittedOrderId ? { reference: submittedOrderId } : {}), ...(cancel ? { action: 'cancel' } : {}) },
      });
      if (error) {
        if (error.context?.status === 404) remember(null);
        const details = await error.context?.json?.().catch(() => null);
        throw new Error(details?.error ?? 'No se pudo verificar el pago. Vuelve a intentarlo.');
      }
      if (cancel) {
        setCancelOpen(false);
        if (data?.verificationIssue === 'payment_detected' || data?.status === 'paid') {
          setStatus('Ya existe un pago registrado. Consulta el estado del pago.');
          return;
        }
        if (data?.status === 'cancelled' || data?.status === 'expired') {
          remember(null);
          setStatus('Orden cancelada.');
          onCancelled?.(payment.cart === cart);
          return;
        }
        setStatus('Podrás cancelar un minuto después de que venza la orden, si Binance no registra un pago.');
        return;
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
        setVerificationIssue(data?.verificationIssue ?? '');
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

  async function copyPaymentValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('Copiado.');
    } catch {
      setStatus('No se pudo copiar. Puedes seleccionar el texto.');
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
      setStatus('La verificación automática terminó. Si ya pagaste, usa «Consultar pago».');
      return;
    }
    checkInBackground.current();
    const stopTimer = setVisibleInterval(() => checkInBackground.current(), 4000);
    const stopWindow = setTimeout(() => {
      stopTimer(); stopObserving();
      setStatus('La verificación automática terminó. Si ya pagaste, usa «Consultar pago».');
    }, windowEnd - Date.now());
    return () => { stopObserving(); stopTimer(); clearTimeout(stopWindow); };
  }, [watching, payment?.id]);

  useEffect(() => {
    if (!payment?.expiresAt) { setRemaining(null); return; }
    const expiry = Date.parse(payment.expiresAt);
    const tick = () => setRemaining(Math.max(0, Math.ceil((expiry - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [payment?.expiresAt]);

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
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Pay ID <strong>{payment.payId}</strong></span>
            <button type="button" className="admin-btn" onClick={() => void copyPaymentValue(payment.payId!)}>
              Copiar Pay ID
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Monto exacto <strong>{payment.amount} USDT</strong></span>
            <button type="button" className="admin-btn" onClick={() => void copyPaymentValue(payment.amount!)}>
              Copiar monto
            </button>
          </div>
          {remaining !== null && <p className="text-muted-foreground">
            {remaining > 0 ? `Tiempo restante: ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}` : 'Tiempo de pago agotado'}
          </p>}
          {remaining !== 0 && (
            <a className="inline-flex items-center gap-3 text-emerald-300 underline" href={BINANCE_SEND_URL}
              target="_blank" rel="noopener noreferrer">
              <QRCodeSVG value={BINANCE_SEND_URL} size={80} marginSize={4} title="Código QR para abrir Binance Pay" />
              Abrir Binance Pay
            </a>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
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
            {deliveryPending ? 'Reintentar entrega' : 'Consultar pago'}
          </button>
        )}
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      </div>
      {payment?.channel === 'transfer' && ['reference_required', 'reference_used'].includes(verificationIssue) && !deliveryPending && !review && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (/^[A-Za-z0-9_-]{1,128}$/.test(orderId.trim())) void run(false, undefined, orderId.trim());
        }}>
          <label className="text-sm">
            Id. de orden de Binance
            <input className="inl mt-1" value={orderId} maxLength={128} placeholder="Id. de orden de 18 dígitos o ID de transacción"
              onChange={(event) => setOrderId(event.target.value)} />
          </label>
          <button type="submit" className="admin-btn" disabled={busy || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId.trim())}>Verificar Id.</button>
        </form>
      )}
      {payment?.channel === 'transfer' && payment.payId && !deliveryPending && !review && (
        <div className="border-t border-border pt-3">
          {cancelOpen ? (
            <div className="space-y-2 text-sm">
              <p>¿Cancelar esta orden? Comprobaremos primero el historial de Binance.</p>
              <button type="button" className="admin-btn" disabled={busy}
                onClick={() => void run(false, undefined, undefined, false, true)}>Confirmar cancelación</button>
              <button type="button" className="admin-btn" onClick={() => setCancelOpen(false)}>Volver</button>
            </div>
          ) : (
            <button type="button" className="admin-btn" disabled={busy} onClick={() => setCancelOpen(true)}>Cancelar orden</button>
          )}
        </div>
      )}
      {(status || deliveryPending || review) && <p role="status" className="text-sm text-muted-foreground">
        {status || (review ? 'Pago confirmado · requiere revisión' : 'Pago confirmado · entrega pendiente')}
      </p>}
    </div>
  );
}

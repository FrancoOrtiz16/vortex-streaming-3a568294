import { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Loader2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { binanceCartFingerprint, observeTransferCheckout, transferDeliveryNoticeKey } from '@/lib/shop/binanceTransferCheckout';
import type { CartItem } from '@/store/cartStore';
import { onPageVisible, setVisibleInterval } from '@/lib/pageVisibility';

const BINANCE_SEND_URL = 'https://www.binance.com/es/my/payment/send';
const VERIFY_WINDOW_MS = 5 * 60 * 1000;
// Binance can list a last-second transfer late; the server accepts it for 10 more minutes.
const TRANSFER_GRACE_MS = 10 * 60 * 1000;
const GRACE_CHECK_MS = 15 * 1000;

interface Payment {
  id: string;
  url?: string;
  payId?: string;
  amount?: string;
  discountPercentage?: number;
  discountAmount?: number | string;
  discountSource?: 'binance' | 'quantity';
  expiresAt?: string;
  startedAt?: number;
  channel?: 'transfer' | 'merchant';
  cart?: string;
  delivery?: 'pending' | 'manual';
}

interface ReadOnlyDetails {
  receiver?: string;
  amount?: number | string;
  discountPercentage?: number;
  discountAmount?: number | string;
  discountSource?: 'binance' | 'quantity';
  expiresAt?: string;
}

function readPaymentDetails(data: ReadOnlyDetails & {
  channel?: string; readOnly?: ReadOnlyDetails; payId?: string; checkoutUrl?: string;
}, payment: Payment): Payment {
  if (data.channel === 'transfer') {
    const details = data.readOnly ?? { ...data, receiver: data.receiver ?? data.payId };
    const { receiver, expiresAt } = details;
    const amount = String(details.amount ?? '');
    if (typeof receiver !== 'string' || !/^[0-9]{5,20}$/.test(receiver)
      || !/^\d+(?:\.\d+)?$/.test(amount) || !expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
      throw new Error('Binance Pay no devolvió los datos de la transferencia.');
    }
    return {
      ...payment, channel: 'transfer', payId: receiver, amount, expiresAt, startedAt: Date.now(),
      discountPercentage: details.discountPercentage,
      discountAmount: Number(details.discountAmount ?? 0),
      discountSource: details.discountSource,
    };
  }
  if (!data.checkoutUrl) {
    if (data.channel === 'merchant') return { ...payment, channel: 'merchant' };
    throw new Error('No se pudieron recuperar los datos de Binance Pay. Intenta de nuevo.');
  }
  const url = new URL(data.checkoutUrl);
  if (url.protocol !== 'https:' || !/(^|\.)binance\.com$/.test(url.hostname)) {
    throw new Error('Binance devolvió un enlace de pago inválido.');
  }
  return { ...payment, channel: 'merchant', url: url.href };
}

interface Props {
  userId: string;
  items: CartItem[];
  total: number;
  eligible: boolean;
  onDelivered: (sameCart: boolean) => void;
  onAwaitingCredentials?: (sameCart: boolean) => void;
  onCancelled?: (sameCart: boolean) => void;
  onLockChange: (locked: boolean) => void;
}

export function BinanceMerchantCheckout({ userId, items, total, eligible, onDelivered, onAwaitingCredentials, onCancelled, onLockChange }: Props) {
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
  const inFlight = useRef<{ controller: AbortController; background: boolean } | null>(null);
  const opened = useRef(false);
  const [verificationIssue, setVerificationIssue] = useState('');
  const [orderId, setOrderId] = useState('');
  const [status, setStatus] = useState('');
  const deliveryPending = payment?.delivery === 'pending';
  const review = payment?.delivery === 'manual';
  const cart = binanceCartFingerprint(items);
  const expiration = Date.parse(payment?.expiresAt ?? '');
  const hasTransferDetails = payment?.channel === 'transfer'
    && /^[0-9]{5,20}$/.test(payment.payId ?? '') && Boolean(payment.amount) && Number.isFinite(expiration);
  const canVerify = Boolean(payment && (hasTransferDetails || payment.channel === 'merchant' || payment.url || payment.delivery));
  const transferExpired = hasTransferDetails && (remaining === 0 || expiration <= Date.now());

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

  async function startPayment(existing?: Payment) {
    const draft: Payment = existing ?? { id: crypto.randomUUID(), cart, channel: 'transfer' };
    remember(draft);
    const { data, error } = await supabase.functions.invoke('binance-pay-create', {
      body: {
        requestId: draft.id, channel: 'transfer', total: Number(total.toFixed(2)),
        lines: items.map(({ product, quantity }) => ({
          service_id: product.id,
          subscription_id: product.renewal ? product.subscription_id : undefined,
          days: product.renewal ? product.renewal_days : product.purchase_days,
          requested_email: !product.renewal ? product.email : undefined,
          requested_password: !product.renewal ? product.password : undefined,
          quantity,
        })),
      },
    });
    if (error || data?.paymentId !== draft.id) {
      const details = await error?.context?.json?.().catch(() => null);
      if (details?.code === 'configuration_unavailable' || error?.context?.status === 400) remember(null);
      throw new Error(details?.error ?? 'No se pudo preparar el pago de Binance. Intenta de nuevo.');
    }
    if (data.channel !== 'transfer') throw new Error('Binance Pay no devolvió los datos de la transferencia.');
    remember(readPaymentDetails(data, draft));
  }

  async function run(action: 'start' | 'resume' | 'verify' | 'cancel', reference?: string, background = false) {
    if (inFlight.current) {
      if (action !== 'cancel' || !inFlight.current.background) return;
      inFlight.current.controller.abort();
    }
    const controller = new AbortController();
    inFlight.current = { controller, background };
    if (!background) {
      setBusy(true);
      setStatus(action === 'cancel' ? 'Comprobando el pago antes de cancelar…' : '');
    }
    try {
      if (action === 'start') {
        if (eligible && !payment) await startPayment();
        return;
      }

      if (!payment) return;
      const { data, error } = await supabase.functions.invoke('binance-pay-verify', {
        ...(background ? { signal: controller.signal } : {}),
        body: action === 'resume' ? { paymentId: payment.id, action } : {
          paymentId: payment.id, retryDelivery: !background,
          ...(reference ? { reference } : {}), ...(action === 'cancel' ? { action } : {}),
          // «Consultar pago» searches the last 24 hours of Binance history, not just the order window.
          ...(action === 'verify' && !background && payment.channel === 'transfer' && !payment.delivery ? { extended: true } : {}),
        },
      });
      if (controller.signal.aborted) return;
      if (error) {
        if (error.context?.status === 404 && action !== 'cancel') {
          remember(null);
          if (action === 'resume' && eligible && (payment.cart === cart || !payment.cart)) {
            await startPayment({ id: payment.id, cart, channel: 'transfer' });
            return;
          }
        }
        const details = await error.context?.json?.().catch(() => null);
        throw new Error(details?.error ?? (action === 'cancel'
          ? 'No se pudo cancelar la orden. Intenta de nuevo.'
          : 'No se pudo consultar el pago de Binance. Intenta de nuevo.'));
      }
      if (action === 'cancel') {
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
        setStatus(data?.verificationIssue === 'window_open'
          ? 'La orden sigue activa. Si no has transferido, vuelve a intentar después de vencer el plazo.'
          : 'Binance Pay no confirmó la cancelación. La orden sigue activa.');
        return;
      }
      if (action === 'resume' && data?.status === 'pending') {
        const restored = readPaymentDetails(data, payment);
        remember(restored);
        if (restored.channel === 'merchant' && !restored.url) {
          setStatus('Hay una orden anterior en curso. Si ya pagaste, consulta su estado.');
        }
        return;
      }
      if (data?.status === 'paid' && data.delivery === 'delivered') {
        if (payment.channel === 'transfer' || data.channel === 'transfer') {
          try { localStorage.setItem(transferDeliveryNoticeKey(userId, payment.id), '1'); } catch { /* optional storage */ }
        }
        remember(null);
        onDelivered(payment.cart === cart);
      } else if (data?.status === 'paid' && data.delivery === 'awaiting_credentials') {
        try { localStorage.setItem(transferDeliveryNoticeKey(userId, payment.id, 'awaiting_credentials'), '1'); } catch { /* optional storage */ }
        remember(null);
        setStatus('Pago confirmado · esperando entrega de credenciales');
        onAwaitingCredentials?.(payment.cart === cart);
      } else if (data?.status === 'paid') {
        const pending = data.delivery === 'pending';
        remember({ ...payment, delivery: pending ? 'pending' : 'manual' });
        setStatus(pending ? 'Pago confirmado · entrega pendiente' : 'Pago confirmado · requiere revisión');
      } else if (data?.status === 'expired' || data?.status === 'failed') {
        remember(null);
        setStatus('El pago venció o fue rechazado.');
      } else if (action === 'resume') {
        setStatus('No se pudieron recuperar los datos de Binance Pay. Intenta de nuevo.');
      } else if (payment.channel === 'transfer') {
        setVerificationIssue(data?.verificationIssue ?? '');
        switch (data?.transferState) {
          case 'ambiguous':
            setStatus(reference
              ? 'No encontramos un movimiento con ese ID de Orden y el monto exacto. Revísalo e intenta de nuevo.'
              : 'Encontramos varios movimientos con el mismo monto. Ingresa el ID de Orden (Binance) de tu pago para confirmarlo.');
            break;
          case 'review':
            setStatus('Binance no devolvió un identificador que permita distinguir estas transferencias. El pago requiere revisión.');
            break;
          case 'used':
            setStatus('Ese Id. de orden ya se aplicó a otro pago.');
            break;
          default:
            setStatus(background
              ? 'La transferencia aún no aparece en el historial de Binance.'
              : 'Revisamos tus movimientos de las últimas 24 horas y aún no aparece una transferencia por el monto exacto.');
        }
      } else {
        setStatus('Binance todavía está procesando el pago.');
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!background) setStatus(error instanceof Error ? error.message : 'No se pudo consultar Binance Pay.');
      else setStatus('La consulta automática no está disponible en este momento. Tu orden sigue pendiente.');
    } finally {
      if (inFlight.current?.controller === controller) inFlight.current = null;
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

  const runLatest = useRef(run);
  useEffect(() => {
    runLatest.current = run;
  });
  const needsRecovery = Boolean(payment && !canVerify);
  useEffect(() => {
    if (opened.current || (!payment && !eligible)) return;
    opened.current = true;
    if (needsRecovery) void runLatest.current('resume');
    else if (!payment) void runLatest.current('start');
  }, [eligible, needsRecovery, payment]);

  const watching = hasTransferDetails && !review && !deliveryPending;
  useEffect(() => {
    if (!watching) return;
    const stopObserving = observeTransferCheckout(payment!.id);
    // Auto-verification covers the 5-minute window plus the grace period in which
    // Binance may still list a transfer sent at the last second.
    const expiresAt = payment!.expiresAt ? new Date(payment!.expiresAt).getTime() : NaN;
    const windowEnd = (Number.isFinite(expiresAt) ? expiresAt : (payment!.startedAt ?? Date.now()) + VERIFY_WINDOW_MS)
      + TRANSFER_GRACE_MS;
    if (Date.now() >= windowEnd) {
      stopObserving();
      setStatus('La verificación automática terminó. Si ya pagaste, usa «Consultar pago».');
      return;
    }
    let lastCheck = 0;
    const check = (force = false) => {
      const now = Date.now();
      // After the transfer window, check less often while Binance lists late transfers.
      if (!force && now >= expiresAt && now - lastCheck < GRACE_CHECK_MS) return;
      lastCheck = now;
      void runLatest.current('verify', undefined, true);
    };
    check(true);
    const stopTimer = setVisibleInterval(() => check(), 4000);
    // Returning from the Binance app checks right away, even late in the window.
    const stopReturn = onPageVisible(() => check(true));
    const stopWindow = setTimeout(() => {
      stopTimer(); stopReturn(); stopObserving();
      if (!inFlight.current || inFlight.current.background) {
        setStatus('La verificación automática terminó. Si ya pagaste, usa «Consultar pago».');
      }
    }, windowEnd - Date.now());
    return () => { stopObserving(); stopTimer(); stopReturn(); clearTimeout(stopWindow); };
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
      {payment?.url && !deliveryPending && !review && (
        <a className="inline-flex items-center gap-2 text-sm text-emerald-300" href={payment.url}
          target="_blank" rel="noopener noreferrer">
          <ExternalLink className="h-4 w-4" /> Pagar en Binance
        </a>
      )}
      {hasTransferDetails && payment && !transferExpired && !deliveryPending && !review && (
        <div className="space-y-2 text-sm">
          <p>En Binance Pay, envía el monto exacto al Pay ID de la tienda. Confirmaremos el pago automáticamente.</p>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Pay ID del destinatario</p>
              <p className="break-all font-mono text-base font-semibold tabular-nums">{payment.payId}</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => void copyPaymentValue(payment.payId!)}>
              <Copy aria-hidden="true" /> Copiar Pay ID
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Monto exacto <strong>{payment.amount} USDT</strong>
              {Number(payment.discountAmount) > 0 && (
                <span className="block text-xs text-emerald-300">
                  {payment.discountSource === 'quantity' ? 'Descuento por cantidad' : 'Descuento Binance Pay'} ({payment.discountPercentage}%) · −{Number(payment.discountAmount).toFixed(2)} USDT
                </span>
              )}
              <span className="block text-xs text-muted-foreground">Incluye 0.01 USDT de tarifa de verificación.</span>
            </span>
            <button type="button" className="admin-btn" onClick={() => void copyPaymentValue(payment.amount!)}>
              Copiar monto
            </button>
          </div>
          {remaining !== null && <p className="text-muted-foreground">
            Tiempo restante: {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
          </p>}
          <a className="inline-flex items-center gap-3 text-emerald-300 underline" href={BINANCE_SEND_URL}
            target="_blank" rel="noopener noreferrer">
            <QRCodeSVG value={BINANCE_SEND_URL} size={80} marginSize={4} title="Código QR para abrir Binance Pay" />
            Abrir Binance Pay
          </a>
        </div>
      )}
      {transferExpired && !deliveryPending && !review && <p className="text-sm">
        El plazo para transferir terminó. Si ya enviaste el pago, seguimos buscándolo en Binance unos minutos más.
      </p>}
      <div className="flex flex-wrap gap-2">
        {!busy && eligible && !payment && status && (
          <button type="button" className="admin-btn" onClick={() => void run('start')}>
            Iniciar pago
          </button>
        )}
        {!busy && needsRecovery && status && (
          <button type="button" className="admin-btn" onClick={() => void run('resume')}>
            Recuperar datos de pago
          </button>
        )}
        {canVerify && !review && (
          <button type="button" className="admin-btn" disabled={busy} onClick={() => void run('verify')}>
            {deliveryPending ? 'Reintentar entrega' : 'Consultar pago'}
          </button>
        )}
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      </div>
      {payment?.channel === 'transfer' && ['reference_required', 'reference_used'].includes(verificationIssue) && !deliveryPending && !review && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (/^[A-Za-z0-9_-]{1,128}$/.test(orderId.trim())) void run('verify', orderId.trim());
        }}>
          <label className="text-sm">
            ID de Orden (Binance)
            <input className="inl mt-1" value={orderId} maxLength={128} placeholder="ID de Orden de 18 dígitos o ID de transacción"
              onChange={(event) => setOrderId(event.target.value)} />
          </label>
          <button type="submit" className="admin-btn" disabled={busy || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId.trim())}>Verificar ID</button>
        </form>
      )}
      {hasTransferDetails && !deliveryPending && !review && (
        <div className="border-t border-border pt-3">
          {cancelOpen ? (
            <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold">¿Cancelar esta orden?</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Revisaremos si Binance registró el pago. Si ya transferiste, vuelve y selecciona «Consultar pago».
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setCancelOpen(false)}>
                  Volver
                </Button>
                <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void run('cancel')}>
                  {busy ? 'Cancelando…' : 'Confirmar cancelación'}
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" className="admin-btn" disabled={busy} onClick={() => setCancelOpen(true)}>Cancelar orden</button>
          )}
        </div>
      )}
      {(status || busy || hasTransferDetails || deliveryPending || review) && (
        <p role="status" className="text-sm text-muted-foreground">
          {status || (busy ? (canVerify ? 'Consultando el pago…' : 'Preparando los datos del pago…')
            : review ? 'Pago confirmado · requiere revisión' : deliveryPending ? 'Pago confirmado · entrega pendiente'
              : 'Esperando tu transferencia.')}
        </p>
      )}
    </div>
  );
}

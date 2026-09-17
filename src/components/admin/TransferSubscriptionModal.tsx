import { useEffect, useRef, useState } from 'react';
import { Loader2, ArrowRightLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { ServiceRowData } from '@/types/serviceRowData';

interface FoundProfile {
  user_id: string;
  display_name: string | null;
  email: string | null;
}

interface TransferSubscriptionModalProps {
  isOpen: boolean;
  subscription: ServiceRowData | null;
  onClose: () => void;
  onSuccess: (newUserId: string) => void;
}

type EmailStatus = 'idle' | 'searching' | 'found' | 'not_found' | 'invalid' | 'same_user';

export function TransferSubscriptionModal({
  isOpen,
  subscription,
  onClose,
  onSuccess,
}: TransferSubscriptionModalProps) {
  const [email, setEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState<EmailStatus>('idle');
  const [emailMessage, setEmailMessage] = useState('');
  const [foundProfile, setFoundProfile] = useState<FoundProfile | null>(null);
  const [transferring, setTransferring] = useState(false);
  const searchTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setEmail('');
      setEmailStatus('idle');
      setEmailMessage('');
      setFoundProfile(null);
      setTransferring(false);
      if (searchTimeoutRef.current) {
        window.clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
    }
  }, [isOpen, subscription?.id]);

  useEffect(() => {
    const trimmed = email.trim().toLowerCase();
    let active = true;

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }

    setFoundProfile(null);

    if (!trimmed) {
      setEmailStatus('idle');
      setEmailMessage('');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailStatus('invalid');
      setEmailMessage('Formato de correo no válido');
      return;
    }

    setEmailStatus('searching');
    setEmailMessage('Buscando usuario...');

    searchTimeoutRef.current = window.setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('user_id, display_name, email')
          .eq('email', trimmed)
          .maybeSingle();

        if (!active) return;

        if (error) {
          console.error('[TransferSubscriptionModal] Profile lookup error:', error);
          setEmailStatus('not_found');
          setEmailMessage('Error verificando el correo del usuario destino');
          return;
        }

        if (!data || !data.user_id) {
          setFoundProfile(null);
          setEmailStatus('not_found');
          setEmailMessage('Usuario no encontrado. Debe estar registrado en la plataforma');
          return;
        }

        if (data.user_id === subscription?.user_id) {
          setFoundProfile(null);
          setEmailStatus('same_user');
          setEmailMessage('Esa suscripción ya pertenece a este usuario');
          return;
        }

        setFoundProfile(data);
        setEmailStatus('found');
        setEmailMessage(`Usuario encontrado: ${data.display_name || data.email}`);
      } catch (err: any) {
        if (!active) return;
        console.error('[TransferSubscriptionModal] Unexpected lookup error:', err);
        setEmailStatus('not_found');
        setEmailMessage('Error verificando el correo del usuario destino');
      }
    }, 500);

    return () => {
      active = false;
    };
  }, [email, subscription?.user_id]);

  const handleTransfer = async () => {
    if (!subscription || !foundProfile) return;

    const confirmed = window.confirm(
      `¿Transferir "${subscription.service_name}" de ${subscription.client_label} a ${foundProfile.display_name || foundProfile.email}? Esta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    setTransferring(true);
    try {
      const { error } = await supabase
        .from('subscriptions')
        .update({ user_id: foundProfile.user_id })
        .eq('id', subscription.id);

      if (error) throw error;

      // Sin esto, el historial de pagos de esta suscripción quedaba
      // atribuido para siempre al dueño anterior.
      const { error: paymentHistoryErr } = await supabase
        .from('payment_history')
        .update({ user_id: foundProfile.user_id })
        .eq('subscription_id', subscription.id);
      if (paymentHistoryErr) {
        console.warn('[TransferSubscriptionModal] No se pudo reasignar payment_history:', paymentHistoryErr.message);
      }

      // Mismo problema que payment_history: `orders` no tiene subscription_id
      // (ver EditSubscriptionModal.tsx, que por eso matchea por nombre), así
      // que se reasigna por coincidencia exacta de product_name — si no, el
      // pedido original quedaba huérfano (atado al dueño viejo) apenas el
      // nuevo dueño lo buscara para cancelarlo.
      if (subscription.service_name) {
        const { error: ordersErr } = await supabase
          .from('orders')
          .update({ user_id: foundProfile.user_id })
          .eq('user_id', subscription.user_id)
          .eq('product_name', subscription.service_name);
        if (ordersErr) {
          console.warn('[TransferSubscriptionModal] No se pudo reasignar orders:', ordersErr.message);
        }
      }

      toast.success('✅ Suscripción transferida');
      onSuccess(foundProfile.user_id);
    } catch (err: any) {
      console.error('[TransferSubscriptionModal] transfer error:', err);
      toast.error(err?.message || 'Error transfiriendo la suscripción');
    } finally {
      setTransferring(false);
    }
  };

  if (!subscription) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="glass border-border sm:rounded-2xl max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-lg flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4" />
            Transferir suscripción
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {subscription.service_name} — actualmente de {subscription.client_label}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 mt-2">
          <div>
            <label className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              Correo del usuario destino
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-2 w-full rounded-xl bg-secondary/60 border border-border px-3 py-2 text-sm"
              placeholder="usuario@correo.com"
              aria-label="Correo del usuario destino"
              autoFocus
            />
            {emailMessage && (
              <p className={`mt-2 text-xs ${
                emailStatus === 'found'
                  ? 'text-emerald-400'
                  : emailStatus === 'searching'
                    ? 'text-slate-400'
                    : 'text-red-400'
              }`}>
                {emailStatus === 'searching' && <Loader2 className="inline h-3 w-3 mr-1 animate-spin" />}
                {emailMessage}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="admin-btn bg-transparent"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleTransfer}
              disabled={emailStatus !== 'found' || transferring}
              className="admin-btn inline-flex items-center gap-2"
            >
              {transferring ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
              {transferring ? 'Transfiriendo...' : 'Transferir'}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

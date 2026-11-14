import { useEffect, useRef, useState } from 'react';
import { Loader2, ArrowRightLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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

  const btnBase =
    'inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[120px]';

  return (
    <Dialog open={isOpen} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex-row items-center gap-3 space-y-0">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <ArrowRightLeft className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>Transferir suscripción</DialogTitle>
            <DialogDescription>Pásala a otra cuenta registrada.</DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-w-0 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3">
          <p className="truncate text-[14px] font-semibold text-white">{subscription.service_name}</p>
          <p className="mt-0.5 truncate text-[12.5px] text-[#98a1b3]">
            Dueño actual: <span className="text-white/85">{subscription.client_label}</span>
          </p>
        </div>

        <div className="min-w-0 space-y-1.5">
          <label htmlFor="dlg-transfer-email" className="block text-[11.5px] font-medium text-[#98a1b3]">
            Correo del usuario destino
          </label>
          <input
            id="dlg-transfer-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11 w-full rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
            placeholder="usuario@correo.com"
            aria-label="Correo del usuario destino"
            autoFocus
          />
          {emailMessage && (
            <p className={`flex min-w-0 items-center gap-1.5 text-[12px] ${
              emailStatus === 'found'
                ? 'text-emerald-400'
                : emailStatus === 'searching'
                  ? 'text-[#98a1b3]'
                  : 'text-red-400'
            }`}>
              {emailStatus === 'searching' && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
              <span className="min-w-0 break-words">{emailMessage}</span>
            </p>
          )}
        </div>

        <DialogFooter className="pt-1">
          <button
            type="button"
            onClick={onClose}
            className={`${btnBase} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleTransfer}
            disabled={emailStatus !== 'found' || transferring}
            className={`${btnBase} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}
          >
            {transferring ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
            {transferring ? 'Transfiriendo...' : 'Transferir'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

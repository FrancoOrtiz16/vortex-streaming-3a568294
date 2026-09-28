import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { resolveReceiptPublicUrl } from '@/components/admin/receiptPreviewUtils';

export function useReceiptModal() {
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptModalLoading, setReceiptModalLoading] = useState(false);
  const [selectedReceiptUrl, setSelectedReceiptUrl] = useState<string | null>(null);
  const [rawReceiptUrl, setRawReceiptUrl] = useState<string | null>(null);
  const [receiptModalError, setReceiptModalError] = useState<string | null>(null);
  const [receiptAvailableBySubscriptionId, setReceiptAvailableBySubscriptionId] = useState<Record<string, boolean>>({});
  const [receiptAvailableByUserId, setReceiptAvailableByUserId] = useState<Record<string, boolean>>({});
  const [receiptOwnerLabel, setReceiptOwnerLabel] = useState<string>('');
  const [currentReceiptSubscriptionId, setCurrentReceiptSubscriptionId] = useState<string | undefined>(undefined);
  const [currentReceiptUserId, setCurrentReceiptUserId] = useState<string | undefined>(undefined);
  const [deletingReceipt, setDeletingReceipt] = useState(false);

  const fetchReceiptAvailability = async (rows: Array<{ id: string; user_id: string }>) => {
    try {
      const subscriptionIds = Array.from(new Set(rows.map((row) => row.id))).filter(Boolean);
      const userIds = Array.from(new Set(rows.map((row) => row.user_id))).filter(Boolean);

      if (subscriptionIds.length === 0 && userIds.length === 0) {
        setReceiptAvailableBySubscriptionId({});
        setReceiptAvailableByUserId({});
        return;
      }

      const subscriptionsQuery = supabase
        .from('subscriptions')
        .select('id, user_id, receipt_url')
        .neq('receipt_url', null);

      const { data: subscriptionsData, error: subsError } = await (async () => {
        if (subscriptionIds.length > 0 && userIds.length > 0) {
          return subscriptionsQuery.or(
            `id.in.(${subscriptionIds.join(',')}),user_id.in.(${userIds.join(',')})`
          );
        }
        if (subscriptionIds.length > 0) {
          return subscriptionsQuery.in('id', subscriptionIds);
        }
        return subscriptionsQuery.in('user_id', userIds);
      })();

      if (subsError) {
        console.warn('[useReceiptModal] subscriptions receipt_url load error:', subsError);
      }

      let paymentData: any[] = [];

      if (subscriptionIds.length > 0) {
        const { data: phBySubId } = await supabase
          .from('payment_history')
          .select('subscription_id, user_id, receipt_url')
          .in('subscription_id', subscriptionIds)
          .neq('receipt_url', null)
          .order('created_at', { ascending: false });

        if (phBySubId && phBySubId.length > 0) {
          paymentData = [...paymentData, ...phBySubId];
        }
      }

      if (userIds.length > 0) {
        const { data: phByUserId } = await supabase
          .from('payment_history')
          .select('subscription_id, user_id, receipt_url')
          .in('user_id', userIds)
          .neq('receipt_url', null)
          .order('created_at', { ascending: false });

        if (phByUserId && phByUserId.length > 0) {
          const existingUserIds = new Set(paymentData.map((p: any) => p.user_id));
          const newReceipts = phByUserId.filter((r: any) => !existingUserIds.has(r.user_id));
          paymentData = [...paymentData, ...newReceipts];
        }
      }

      const subscriptionMap: Record<string, boolean> = {};
      const userMap: Record<string, boolean> = {};

      (subscriptionsData || []).forEach((item: any) => {
        if (item.receipt_url) {
          subscriptionMap[item.id] = true;
          if (item.user_id) userMap[item.user_id] = true;
        }
      });

      (paymentData || []).forEach((item: any) => {
        if (item.receipt_url) {
          if (item.subscription_id) subscriptionMap[item.subscription_id] = true;
          if (item.user_id) userMap[item.user_id] = true;
        }
      });

      setReceiptAvailableBySubscriptionId(subscriptionMap);
      setReceiptAvailableByUserId(userMap);
    } catch (err) {
      console.error('[useReceiptModal] fetchReceiptAvailability error:', err);
    }
  };

  const openReceiptModal = async (subscriptionId: string | undefined, userId?: string | undefined, label?: string) => {
    setReceiptModalOpen(true);
    setReceiptModalLoading(true);
    setSelectedReceiptUrl(null);
    setRawReceiptUrl(null);
    setReceiptModalError(null);
    setReceiptOwnerLabel(label || 'Comprobante de pago');
    setCurrentReceiptSubscriptionId(subscriptionId);
    setCurrentReceiptUserId(userId);

    try {
      let receiptUrl: string | null = null;

      // Primero el comprobante MÁS RECIENTE de payment_history: una
      // renovación deja su comprobante nuevo solo ahí (submitOrder.ts), y
      // subscriptions.receipt_url se queda con el de la compra original —
      // leer esa columna primero mostraba siempre el comprobante viejo.
      // Misma regla que usa receipts_cleanup_candidates() en la base para
      // decidir cuál comprobante de una suscripción activa no se borra.
      if (subscriptionId) {
        const { data: phBySub } = await supabase
          .from('payment_history')
          .select('receipt_url')
          .eq('subscription_id', subscriptionId)
          .neq('receipt_url', null)
          .order('created_at', { ascending: false })
          .limit(1);

        if (phBySub?.[0]?.receipt_url) {
          receiptUrl = phBySub[0].receipt_url;
        }
      }

      if (!receiptUrl) {
        if (subscriptionId) {
          const { data: subData, error: subError } = await supabase
            .from('subscriptions')
            .select('receipt_url')
            .eq('id', subscriptionId)
            .maybeSingle();

          if (!subError && subData?.receipt_url) {
            receiptUrl = subData.receipt_url;
          }
        }

        if (!receiptUrl && userId) {
          const { data: phByUser } = await supabase
            .from('payment_history')
            .select('receipt_url')
            .eq('user_id', userId)
            .neq('receipt_url', null)
            .order('created_at', { ascending: false })
            .limit(1);

          if (phByUser?.[0]?.receipt_url) {
            receiptUrl = phByUser[0].receipt_url;
          }
        }
      }

      if (!receiptUrl) {
        setReceiptModalError('No se encontró comprobante para esta suscripción.');
        return;
      }

      setRawReceiptUrl(receiptUrl);

      const normalizedReceiptUrl = await resolveReceiptPublicUrl(receiptUrl, userId);

      if (!normalizedReceiptUrl) {
        setReceiptModalError('No se pudo resolver la URL del comprobante.');
      } else {
        setSelectedReceiptUrl(normalizedReceiptUrl);
      }
    } catch (err: any) {
      console.error('[useReceiptModal] openReceiptModal error:', err);
      setReceiptModalError(err?.message || 'Error cargando el comprobante');
    } finally {
      setReceiptModalLoading(false);
    }
  };

  const closeReceiptModal = () => {
    setReceiptModalOpen(false);
    setSelectedReceiptUrl(null);
    setRawReceiptUrl(null);
    setReceiptModalError(null);
    setReceiptModalLoading(false);
    setReceiptOwnerLabel('');
    setCurrentReceiptSubscriptionId(undefined);
    setCurrentReceiptUserId(undefined);
  };

  const handleDeleteReceipt = async () => {
    if (!rawReceiptUrl || !currentReceiptSubscriptionId) return;
    setDeletingReceipt(true);
    try {
      const possibleMarkers = ['/object/public/receipts/', '/object/sign/receipts/'];
      const matchedMarker = possibleMarkers.find((marker) => rawReceiptUrl.includes(marker));

      let storagePath: string | null = null;
      if (matchedMarker) {
        const markerIndex = rawReceiptUrl.indexOf(matchedMarker);
        storagePath = rawReceiptUrl.slice(markerIndex + matchedMarker.length).split('?')[0];
      } else if (!rawReceiptUrl.startsWith('http')) {
        storagePath = rawReceiptUrl.replace(/^\/+/, '');
      }

      if (storagePath) {
        const { error: storageError } = await supabase.storage
          .from('receipts')
          .remove([storagePath]);
        if (storageError) {
          console.warn('[useReceiptModal] Error borrando archivo del storage:', storageError);
        }
      } else {
        console.warn('[useReceiptModal] No se pudo determinar el path del storage para:', rawReceiptUrl);
      }

      if (currentReceiptSubscriptionId) {
        await supabase
          .from('subscriptions')
          .update({ receipt_url: null })
          .eq('id', currentReceiptSubscriptionId)
          .eq('receipt_url', rawReceiptUrl);
      }

      await supabase
        .from('payment_history')
        .update({ receipt_url: null })
        .eq('receipt_url', rawReceiptUrl);

      if (currentReceiptSubscriptionId) {
        setReceiptAvailableBySubscriptionId((prev) => {
          const next = { ...prev };
          delete next[currentReceiptSubscriptionId];
          return next;
        });
      }
      if (currentReceiptUserId) {
        setReceiptAvailableByUserId((prev) => {
          const next = { ...prev };
          delete next[currentReceiptUserId];
          return next;
        });
      }

      toast.success('Comprobante eliminado correctamente');
      closeReceiptModal();
    } catch (err: any) {
      console.error('[useReceiptModal] handleDeleteReceipt error:', err);
      toast.error(err?.message || 'Error eliminando el comprobante');
    } finally {
      setDeletingReceipt(false);
    }
  };

  return {
    receiptModalOpen,
    receiptModalLoading,
    selectedReceiptUrl,
    receiptModalError,
    receiptOwnerLabel,
    receiptAvailableBySubscriptionId,
    receiptAvailableByUserId,
    deletingReceipt,
    fetchReceiptAvailability,
    openReceiptModal,
    closeReceiptModal,
    handleDeleteReceipt,
  };
}

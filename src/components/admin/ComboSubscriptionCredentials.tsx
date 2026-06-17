import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getSubscriptionCredentials } from '@/integrations/supabase/subscriptions-helpers';
import CredentialKeyModal from '@/components/CredentialKeyModal';
import type { CredentialRecord } from '@/types_v2';

interface ComboSubscriptionCredentialsProps {
  subscriptionId: string;
  serviceName: string;
  triggerLabel?: string;
}

export default function ComboSubscriptionCredentials({
  subscriptionId,
  serviceName,
  triggerLabel = 'Ver credenciales',
}: ComboSubscriptionCredentialsProps) {
  const [records, setRecords] = useState<CredentialRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const fetchCredentials = async () => {
      if (!subscriptionId) {
        setRecords([]);
        return;
      }

      setIsLoading(true);
      try {
        const { data, error } = await getSubscriptionCredentials(subscriptionId);
        if (error) {
          throw error;
        }

        const rows = Array.isArray(data) ? data : data ? [data] : [];
        if (isMounted) {
          setRecords(rows as CredentialRecord[]);
        }
      } catch (err: any) {
        console.error('[ComboSubscriptionCredentials] error loading credentials:', err);
        if (isMounted) {
          setRecords([]);
          toast.error('No se pudieron cargar las credenciales del combo');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchCredentials();

    return () => {
      isMounted = false;
    };
  }, [subscriptionId]);

  if (isLoading) {
    return (
      <button
        type="button"
        disabled
        className="icon-btn border border-white/10 bg-white/5 p-2 text-slate-300 opacity-70 cursor-not-allowed"
        title="Cargando credenciales"
      >
        <Loader2 className="w-4 h-4 animate-spin" />
      </button>
    );
  }

  return (
    <CredentialKeyModal
      records={records}
      serviceName={serviceName}
      subscriptionId={subscriptionId}
      triggerLabel={triggerLabel}
    />
  );
}

import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePushSubscription, VAPID_PUBLIC_KEY, type PushStatus } from '@/hooks/usePushSubscription';

export { VAPID_PUBLIC_KEY, type PushStatus };

export function useAdminPushNotifications() {
  const { isAdmin } = useAuth();
  const { supported, status, busy, enable, disable, refresh } = usePushSubscription();

  const sendTest = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke('send-admin-push', {
      body: { type: 'test' },
    });
    if (error) throw error;
    return data as { sent?: number };
  }, []);

  return { supported, isAdmin, status, busy, enable, disable, sendTest, refresh };
}

import { useAuth } from '@/hooks/useAuth';
import { usePushSubscription } from '@/hooks/usePushSubscription';

export function useResellerPushNotifications() {
  const { isReseller } = useAuth();
  const { supported, status, busy, enable, disable, refresh } = usePushSubscription();

  return { supported, isReseller, status, busy, enable, disable, refresh };
}

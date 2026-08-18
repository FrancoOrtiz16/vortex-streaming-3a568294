import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

// Clave pública VAPID (es pública por diseño, puede vivir en el cliente).
// Debe ser la misma para todos los usuarios/roles: la suscripción del
// navegador queda atada a esta key para el scope '/' del service worker.
export const VAPID_PUBLIC_KEY =
  'BDyIFIBJoFZvBpVAwb7pme4iYidrkLKnNcO8sNrzSRFRQQorUbol1suE_ynjpG6qJw8SOs1vy--4TVEksLHnvOY';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function keyToBase64(key: ArrayBuffer | null): string {
  if (!key) return '';
  const bytes = new Uint8Array(key);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export type PushStatus = 'unsupported' | 'blocked' | 'off' | 'on' | 'no-sw';

/**
 * Ciclo de vida de la suscripción Web Push del dispositivo actual. Es
 * genérico por usuario (no depende del rol): admin y reseller comparten
 * la misma mecánica de activar/desactivar, solo cambia qué Edge Function
 * decide a quién y cuándo enviarle una notificación.
 */
export function usePushSubscription() {
  const { user } = useAuth();
  const [status, setStatus] = useState<PushStatus>('off');
  const [busy, setBusy] = useState(false);

  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const refresh = useCallback(async () => {
    if (!supported) { setStatus('unsupported'); return; }
    if (Notification.permission === 'denied') { setStatus('blocked'); return; }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) { setStatus('no-sw'); return; }
    const sub = await reg.pushManager.getSubscription();
    setStatus(sub ? 'on' : 'off');
  }, [supported]);

  useEffect(() => { void refresh(); }, [refresh]);

  const enable = useCallback(async () => {
    if (!supported) throw new Error('Este navegador no soporta notificaciones push.');
    if (!user?.id) throw new Error('Debes iniciar sesión.');

    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'blocked' : 'off');
        throw new Error('Permiso de notificaciones denegado.');
      }

      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as unknown as BufferSource,
        });
      }

      const { error } = await supabase.from('push_subscriptions' as any).upsert(
        {
          user_id: user.id,
          endpoint: sub.endpoint,
          p256dh: keyToBase64(sub.getKey('p256dh')),
          auth: keyToBase64(sub.getKey('auth')),
          user_agent: navigator.userAgent.slice(0, 250),
        },
        { onConflict: 'endpoint' },
      );
      if (error) throw error;

      setStatus('on');
    } finally {
      setBusy(false);
    }
  }, [supported, user?.id]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await supabase.from('push_subscriptions' as any).delete().eq('endpoint', sub.endpoint);
        await sub.unsubscribe();
      }
      setStatus('off');
    } finally {
      setBusy(false);
    }
  }, []);

  return { supported, status, busy, enable, disable, refresh };
}

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

const SESSION_SHOWN_KEY = 'vortex_notif_shown_session';

interface PushPayload {
  message: string;
  timestamp: number;
  target_user_id?: string | null;
  read_by?: string[];
}

export default function UpdateNotificationBanner() {
  const { user, isAdmin } = useAuth();
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');
  const [countdown, setCountdown] = useState(5);
  const timestampRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const initialLoadedRef = useRef(false);

  const triggerReload = () => {
    try {
      if (timestampRef.current) {
        sessionStorage.setItem(`vortex_notif_${timestampRef.current}`, '1');
      }
      sessionStorage.setItem(SESSION_SHOWN_KEY, '1');
    } catch {}
    window.location.reload();
  };

  const showNotification = (payload: PushPayload) => {
    if (isAdmin) return;
    if (!payload?.timestamp) return;

    const isSpecific = payload.target_user_id != null;
    if (isSpecific) {
      if (!user?.id || payload.target_user_id !== user.id) return;
    }

    const seenKey = `vortex_notif_${payload.timestamp}`;
    try {
      if (sessionStorage.getItem(seenKey)) return;
      if (sessionStorage.getItem(SESSION_SHOWN_KEY)) return;
    } catch {}

    timestampRef.current = payload.timestamp;
    setMessage(payload.message || 'Se han realizado actualizaciones.');
    setCountdown(5);
    setVisible(true);

    try {
      sessionStorage.setItem(SESSION_SHOWN_KEY, '1');
      sessionStorage.setItem(seenKey, '1');
    } catch {}
  };

  useEffect(() => {
    if (isAdmin) return;

    let cancelled = false;

    const loadInitial = async () => {
      const { data } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .eq('key', 'push_notification')
        .maybeSingle();
      initialLoadedRef.current = true;
      if (cancelled || !data) return;
      try {
        const parsed: PushPayload = JSON.parse((data as any).value);
        // On initial load, only surface if not previously seen this session.
        showNotification(parsed);
      } catch {}
    };

    void loadInitial();

    const channel = supabase
      .channel('push-notification-watch')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.push_notification' },
        (payload: any) => {
          const raw = payload?.new?.value;
          if (!raw) return;
          try {
            const parsed: PushPayload = JSON.parse(raw);
            showNotification(parsed);
          } catch {}
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  useEffect(() => {
    if (!visible) return;
    if (timerRef.current) window.clearInterval(timerRef.current);

    timerRef.current = window.setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          triggerReload();
          return 0;
        }
        return prev - 1;
      });
    }, 1000) as unknown as number;

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible || isAdmin) return null;

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'rgba(0,0,0,0.80)',
      backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center',
      justifyContent: 'center',
      zIndex: 99999, padding: '20px',
    }}>
      <div style={{
        background: '#07070f',
        border: '0.5px solid rgba(26,111,255,0.4)',
        borderRadius: '16px',
        width: '100%', maxWidth: '400px',
        overflow: 'hidden',
      }}>
        <div style={{ padding: '28px 28px 0', textAlign: 'center' }}>
          <div style={{
            width: '52px', height: '52px', borderRadius: '50%',
            background: 'rgba(26,111,255,0.12)',
            border: '0.5px solid rgba(26,111,255,0.3)',
            display: 'flex', alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px',
          }}>
            <svg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='#1a6fff' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round'>
              <path d='M20 12a8 8 0 10-2.47 5.47'/>
              <path d='M20 8v4h-4'/>
            </svg>
          </div>
          <p style={{
            fontSize: '16px', fontWeight: 500,
            color: '#fff', marginBottom: '6px',
          }}>
            Hay cambios disponibles
          </p>
          <p style={{
            fontSize: '12px',
            color: 'rgba(255,255,255,0.55)',
            lineHeight: 1.6, marginBottom: '8px',
            whiteSpace: 'pre-wrap',
          }}>
            {message}
          </p>
          <p style={{
            fontSize: '11px',
            color: 'rgba(26,111,255,0.9)',
            marginBottom: '20px',
          }}>
            Recargando en {countdown} segundo{countdown === 1 ? '' : 's'}...
          </p>
        </div>

        <div style={{ padding: '0 24px 24px' }}>
          <button
            onClick={triggerReload}
            style={{
              width: '100%', padding: '11px',
              borderRadius: '8px', background: '#1a6fff',
              border: 'none', color: '#fff',
              fontSize: '13px', fontWeight: 500,
              cursor: 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: '7px',
            }}
          >
            <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
              <path d='M20 12a8 8 0 10-2.47 5.47'/>
              <path d='M20 8v4h-4'/>
            </svg>
            Recargar ahora
          </button>
        </div>
      </div>
    </div>
  );
}
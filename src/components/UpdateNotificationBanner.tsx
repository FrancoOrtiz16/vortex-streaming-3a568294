import { useEffect, useRef, useState } from 'react';

const VERSION_URL = '/version.json';
const POLL_INTERVAL = 300000; // 5 minutes
const LOCAL_STORAGE_KEY = 'app_version';
const SNOOZE_KEY = 'update_snoozed';

export default function UpdateNotificationBanner() {
  const [visible, setVisible] = useState(false);
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);

  const checkVersion = async () => {
    if (typeof window === 'undefined') return;

    try {
      const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      const fetched = typeof json?.version === 'string' ? json.version : String(json?.version ?? '');
      setRemoteVersion(fetched);

      // Check if user has dismissed this specific version in this session
      const snoozed = sessionStorage.getItem(SNOOZE_KEY);
      if (snoozed === fetched) {
        // User has already dismissed this version; don't show banner
        return;
      }

      const stored = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!stored) {
        // No baseline stored yet — store it silently so future comparisons work.
        // We do not force a reload when there is no stored baseline.
        window.localStorage.setItem(LOCAL_STORAGE_KEY, fetched);
        return;
      }

      if (fetched && stored !== fetched) {
        setVisible(true);
      }
    } catch (error) {
      // network errors or missing file are non-fatal
      // console.debug('[UpdateNotificationBanner] version check failed', error);
    }
  };

  useEffect(() => {
    checkVersion();
    // Poll every 5 minutes
    intervalRef.current = window.setInterval(() => void checkVersion(), POLL_INTERVAL) as unknown as number;

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        background: '#07070f',
        borderTop: '1px solid rgba(26,111,255,0.4)',
        padding: '12px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        zIndex: 9998,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden style={{ color: '#1a6fff' }}>
          <path d="M20 12a8 8 0 10-2.47 5.47" stroke="#1a6fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M20 8v4h-4" stroke="#1a6fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 13, color: '#ffffff' }}>Hay una nueva versión disponible</span>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>Recarga para ver los últimos cambios</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => {
            // Store the remote version so after reload the baseline matches
            try {
              if (remoteVersion) window.localStorage.setItem(LOCAL_STORAGE_KEY, remoteVersion);
            } catch (e) {
              /* ignore */
            }
            // reload removed: app should not auto-reload
          }}
          style={{
            background: '#1a6fff',
            color: '#fff',
            borderRadius: 6,
            padding: '7px 16px',
            fontSize: 12,
            cursor: 'pointer',
            border: 'none',
          }}
        >
          Recargar ahora
        </button>

        <button
          type="button"
          onClick={() => {
            try {
              if (remoteVersion) sessionStorage.setItem(SNOOZE_KEY, remoteVersion);
            } catch (e) {
              /* ignore */
            }
            setVisible(false);
          }}
          style={{
            background: 'transparent',
            color: 'rgba(255,255,255,0.5)',
            border: '0.5px solid rgba(255,255,255,0.2)',
            borderRadius: 6,
            padding: '7px 16px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          Ahora no
        </button>
      </div>
    </div>
  );
}

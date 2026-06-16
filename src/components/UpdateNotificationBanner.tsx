import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

const VERSION_URL = '/version.json';
const VERSION_KEY = 'vortex_app_version';
const DATA_HASH_KEY = 'vortex_data_hash';
const POLL_MS = 60000;

type ChangeType = 'version' | 'data';

interface ChangeItem {
  type: ChangeType;
  label: string;
  time: string;
}

export default function UpdateNotificationBanner() {
  const { isAdmin } = useAuth();
  const [visible, setVisible] = useState(false);
  const [changes, setChanges] = useState<ChangeItem[]>([]);
  const intervalRef = useRef<number | null>(null);
  const remoteVersionRef = useRef<string | null>(null);

  const now = () => {
    return new Date().toLocaleTimeString('es-ES', {
      hour: '2-digit', minute: '2-digit',
    });
  };

  const checkVersion = async (): Promise<ChangeItem | null> => {
    try {
      const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const json = await res.json();
      const remote = String(json?.version ?? '');
      remoteVersionRef.current = remote;
      const stored = localStorage.getItem(VERSION_KEY);
      if (!stored) {
        localStorage.setItem(VERSION_KEY, remote);
        return null;
      }
      if (remote && remote !== stored) {
        return {
          type: 'version',
          label: 'Nueva versión disponible',
          time: now(),
        };
      }
    } catch {}
    return null;
  };

  const checkData = async (): Promise<ChangeItem[]> => {
    try {
      const [servicesRes, settingsRes] = await Promise.all([
        supabase
          .from('services')
          .select('id, name, price, is_available, updated_at')
          .order('updated_at', { ascending: false })
          .limit(20),
        supabase
          .from('app_settings')
          .select('key, value, updated_at')
          .order('updated_at', { ascending: false }),
      ]);

      const items: ChangeItem[] = [];

      // Check rate change independently
      const rateRow = (settingsRes.data || [])
        .find((r: any) => r.key === 'usd_ves_rate');
      const storedRate = localStorage.getItem('vortex_rate_value');
      const currentRate = rateRow?.value ?? null;

      if (currentRate !== null) {
        if (!storedRate) {
          localStorage.setItem('vortex_rate_value', currentRate);
        } else if (storedRate !== currentRate) {
          items.push({
            type: 'data',
            label: 'Tasa USD actualizada',
            time: now(),
          });
        }
      }

      // Check services change independently
      const servicesHash = btoa(
        JSON.stringify(
          (servicesRes.data || []).map((s: any) => ({
            id: s.id,
            name: s.name,
            price: s.price,
            is_available: s.is_available,
          }))
        )
          .split('')
          .reduce((a: number, c: string) => a + c.charCodeAt(0), 0)
          .toString()
      );
      const storedServicesHash = localStorage.getItem('vortex_services_hash');

      if (!storedServicesHash) {
        localStorage.setItem('vortex_services_hash', servicesHash);
      } else if (servicesHash !== storedServicesHash) {
        const latestService = (servicesRes.data || [])[0];
        items.push({
          type: 'data',
          label: latestService
            ? `Catálogo actualizado: ${latestService.name}`
            : 'Catálogo de servicios actualizado',
          time: now(),
        });
      }

      return items;
    } catch {}
    return [];
  };

  const runChecks = async () => {
    const [versionChange, dataChanges] = await Promise.all([
      checkVersion(),
      checkData(),
    ]);

    const allChanges: ChangeItem[] = [];
    if (versionChange) allChanges.push(versionChange);
    allChanges.push(...dataChanges);

    if (allChanges.length > 0) {
      setChanges(allChanges);
      setVisible(true);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void runChecks();
    }, 3000);

    intervalRef.current = window.setInterval(
      () => { void runChecks(); },
      POLL_MS
    ) as unknown as number;

    const unsubServices = supabase
      .channel('update-services-watch')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'services',
      }, () => { void runChecks(); })
      .subscribe();

    const unsubSettings = supabase
      .channel('update-settings-watch')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'app_settings',
      }, () => { void runChecks(); })
      .subscribe();

    return () => {
      clearTimeout(timer);
      if (intervalRef.current) clearInterval(intervalRef.current);
      supabase.removeChannel(unsubServices);
      supabase.removeChannel(unsubSettings);
    };
  }, []);

  const handleReload = () => {
    try {
      if (remoteVersionRef.current) {
        localStorage.setItem(VERSION_KEY, remoteVersionRef.current);
      }
      const saveAndReload = async () => {
        const [s, a] = await Promise.all([
          supabase.from('services')
            .select('id,name,price,is_available,updated_at')
            .order('updated_at', { ascending: false }).limit(20),
          supabase.from('app_settings')
            .select('key,value,updated_at')
            .order('updated_at', { ascending: false }),
        ]);

        const rateRow = (a.data || [])
          .find((r: any) => r.key === 'usd_ves_rate');
        if (rateRow?.value) {
          localStorage.setItem('vortex_rate_value', rateRow.value);
        }

        const servicesHash = btoa(
          JSON.stringify(
            (s.data || []).map((sv: any) => ({
              id: sv.id,
              name: sv.name,
              price: sv.price,
              is_available: sv.is_available,
            }))
          )
            .split('')
            .reduce((acc: number, c: string) => acc + c.charCodeAt(0), 0)
            .toString()
        );
        localStorage.setItem('vortex_services_hash', servicesHash);
        localStorage.removeItem('vortex_data_hash');

        window.location.reload();
      };
      void saveAndReload();
    } catch {
      window.location.reload();
    }
  };

  if (!visible) return null;

  const dataChanges = changes.filter(c => c.type === 'data');
  const hasVersion = changes.some(c => c.type === 'version');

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
            color: 'rgba(255,255,255,0.45)',
            lineHeight: 1.6, marginBottom: '20px',
          }}>
            Se han realizado actualizaciones. Recarga la página para verlas.
          </p>
        </div>

        <div style={{
          height: '0.5px',
          background: 'rgba(255,255,255,0.07)',
        }} />

        <div style={{ padding: '16px 24px' }}>
          {dataChanges.map((c, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '9px 12px', borderRadius: '8px',
              background: 'rgba(255,255,255,0.04)',
              marginBottom: i < dataChanges.length - 1 ? '6px' : 0,
            }}>
              <div style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: '#22c55e', flexShrink: 0,
              }} />
              <span style={{
                fontSize: '12px',
                color: 'rgba(255,255,255,0.7)', flex: 1,
              }}>
                {c.label}
              </span>
              <span style={{
                fontSize: '11px',
                color: 'rgba(255,255,255,0.3)',
                whiteSpace: 'nowrap',
              }}>
                {c.time}
              </span>
            </div>
          ))}

          {isAdmin && hasVersion && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '9px 12px', borderRadius: '8px',
              background: 'rgba(26,111,255,0.06)',
              border: '0.5px solid rgba(26,111,255,0.2)',
              marginTop: dataChanges.length > 0 ? '6px' : 0,
            }}>
              <div style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: '#1a6fff', flexShrink: 0,
              }} />
              <span style={{
                fontSize: '12px',
                color: 'rgba(255,255,255,0.7)', flex: 1,
              }}>
                Nueva versión publicada
              </span>
            </div>
          )}
        </div>

        <div style={{ padding: '0 24px 24px' }}>
          <button
            onClick={handleReload}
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

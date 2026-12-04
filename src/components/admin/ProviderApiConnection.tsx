import { useEffect, useState } from 'react';
import { Code2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, supabaseFunctionsUrl } from '@/integrations/supabase/client';
import { DrawerSection } from './AdminDrawer';

const endpoint = `${supabaseFunctionsUrl}/provider-stock-price-api`;

type ApiStatus = {
  api_key_created_at: string | null;
  api_last_synced_at: string | null;
};

export function ProviderApiConnection({ portalId, isActive }: { portalId: string; isActive: boolean }) {
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const [error, setError] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasKey = Boolean(status?.api_key_created_at);

  useEffect(() => {
    let active = true;
    void supabase.from('provider_portals').select('api_key_created_at, api_last_synced_at').eq('id', portalId).single()
      .then(({ data, error }) => {
        if (!active) return;
        setStatus(data);
        setError(Boolean(error));
      });
    return () => { active = false; };
  }, [portalId]);

  const changeKey = async (revoke: boolean) => {
    if (hasKey && !window.confirm(revoke
      ? '¿Revocar la clave de API? El proveedor dejará de enviar actualizaciones.'
      : '¿Cambiar la clave de API? La clave anterior dejará de funcionar.')) return;

    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_provider_api_key', { p_portal_id: portalId, p_revoke: revoke });
      if (error || (!revoke && !data)) throw error ?? new Error('Clave no generada');

      setNewKey(data);
      setStatus((current) => current && ({ ...current, api_key_created_at: revoke ? null : new Date().toISOString() }));
      toast.success(revoke ? 'Clave revocada' : 'Clave de API generada');
    } catch {
      toast.error('No se pudo actualizar la clave de API');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiada`);
    } catch {
      toast.error('Selecciona el texto y cópialo manualmente');
    }
  };

  return (
    <DrawerSection icon={Code2} title="API de stock y costos" aside={hasKey && isActive ? 'Habilitada' : undefined}>
      {error ? (
        <p className="full text-xs text-muted-foreground">No se pudo cargar la conexión API. Verifica que la migración esté aplicada.</p>
      ) : !status ? (
        <p className="full text-xs text-muted-foreground">Cargando conexión…</p>
      ) : (
        <>
          <p className="full text-xs text-muted-foreground">
            El proveedor envía su stock y costo por SKU. Vincula cada SKU en «Editar producto».
          </p>
          <div className="full flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all break-all text-xs">{endpoint}</code>
            <button type="button" className="icon-btn shrink-0" aria-label="Copiar URL de la API" onClick={() => void copy(endpoint, 'URL')}>
              <Copy className="h-4 w-4" />
            </button>
          </div>
          {status.api_last_synced_at && (
            <p className="full text-xs text-muted-foreground">
              Última actualización {new Date(status.api_last_synced_at).toLocaleString('es-VE')}
            </p>
          )}
          {!isActive && <p className="full text-xs text-muted-foreground">Activa el enlace del proveedor para recibir actualizaciones.</p>}
          <button type="button" className="admin-btn" disabled={busy || !isActive} onClick={() => void changeKey(false)}>
            {hasKey ? 'Cambiar clave de API' : 'Generar clave de API'}
          </button>
          {hasKey && (
            <button type="button" className="admin-btn" disabled={busy} onClick={() => void changeKey(true)}>Revocar clave</button>
          )}
          {newKey && (
            <div className="full rounded-lg border border-border p-3">
              <p className="mb-2 text-xs text-muted-foreground">Copia esta clave ahora. Solo se muestra una vez.</p>
              <code className="block select-all break-all text-xs">{newKey}</code>
              <button type="button" className="admin-btn mt-2" onClick={() => void copy(newKey, 'Clave')}>Copiar clave</button>
            </div>
          )}
        </>
      )}
    </DrawerSection>
  );
}

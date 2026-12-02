import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { DrawerSection } from './AdminDrawer';

type Profile = Database['public']['Functions']['admin_provider_profiles']['Returns'][number];

export function ProviderAccountProfiles({ accountId, capacity, onSaved }: { accountId: string; capacity: number; onSaved: () => void }) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [pins, setPins] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc('admin_provider_profiles', { p_account: accountId }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) setLoadFailed(true);
      else setProfiles(data);
    });
    return () => { cancelled = true; };
  }, [accountId]);

  const rows = Array.from({ length: capacity }, (_, index) => {
    const slot = index + 1;
    return profiles?.find((profile) => profile.slot === slot) ?? {
      id: '', slot, name: `Perfil ${slot}`, has_pin: false, status: 'available',
      subscription_code: null, available: false,
    };
  });

  function change(row: Profile, update: Partial<Profile>) {
    setProfiles((current) => [...(current ?? []).filter((profile) => profile.slot !== row.slot), { ...row, ...update }]);
  }

  async function save() {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('admin_save_provider_profiles', {
        p_account: accountId,
        p_profiles: rows.map((row) => ({
          name: row.name.trim(),
          blocked: row.status === 'blocked',
          ...(row.slot in pins ? { pin: pins[row.slot] } : {}),
        })),
      });
      if (error) throw error;
      const { data, error: loadError } = await supabase.rpc('admin_provider_profiles', { p_account: accountId });
      if (loadError) throw loadError;
      setProfiles(data);
      setPins({});
      toast.success('Perfiles guardados');
      onSaved();
    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudieron guardar los perfiles');
    } finally {
      setSaving(false);
    }
  }

  return (
    <DrawerSection icon={Users} title="Inventario por perfil">
      {!profiles && <p className="full text-xs text-muted-foreground">{loadFailed ? 'No se pudieron cargar los perfiles.' : 'Cargando perfiles…'}</p>}
      {profiles && (
        <div className="full space-y-3">
          <p className="text-xs text-muted-foreground">{profiles.filter((profile) => profile.available).length} perfiles libres</p>
          {rows.map((row) => (
            <div key={row.slot} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-3">
              <input aria-label={`Nombre del perfil ${row.slot}`} value={row.name} className="inl"
                disabled={row.status === 'assigned' || saving}
                onChange={(event) => change(row, { name: event.target.value })} />
              <input aria-label={`PIN del perfil ${row.slot}`} type="password" autoComplete="new-password"
                placeholder={row.has_pin ? 'PIN guardado' : 'PIN opcional'} className="inl"
                value={pins[row.slot] ?? ''} disabled={row.status === 'assigned' || saving}
                onChange={(event) => setPins({ ...pins, [row.slot]: event.target.value })} />
              {row.status === 'assigned' ? (
                <span className="text-xs text-muted-foreground">Asignado · {row.subscription_code}</span>
              ) : (
                <select aria-label={`Estado del perfil ${row.slot}`} className="inl" value={row.status}
                  disabled={saving} onChange={(event) => change(row, { status: event.target.value })}>
                  <option value="available">Disponible</option>
                  <option value="blocked">Bloqueado</option>
                </select>
              )}
            </div>
          ))}
          <button type="button" className="admin-btn" disabled={saving || rows.some((row) => !row.name.trim())}
            onClick={() => void save()}>Guardar perfiles</button>
        </div>
      )}
    </DrawerSection>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Ticket } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import type { PromoCode } from '@/lib/promoCodes';
import { MetricTile } from './MetricTile';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

/**
 * Las tablas `promo_codes`/`promo_code_redemptions` son nuevas y todavía no
 * están en los tipos generados de Supabase (requieren correr
 * supabase/promo_codes_setup.sql en el proyecto real primero) — de ahí los
 * casts `as any`, igual que el resto del código ya trata a `app_settings`.
 */

const emptyCode: Partial<PromoCode> = {
  code: '',
  reward_percentage: 5,
  max_uses: 10,
  is_active: true,
};

type EmailStatus = 'idle' | 'searching' | 'found' | 'not_found' | 'invalid';

export function PromoCodesSection() {
  const { user } = useAuth();
  const [codes, setCodes] = useState<PromoCode[]>([]);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const [ownerNames, setOwnerNames] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Partial<PromoCode> | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  // Solo se reenvía admin_set_promo_uses (que borra canjes y ajusta el
  // crédito del dueño) si el admin realmente tocó "Usos ya utilizados" —
  // si no, guardar cualquier otro campo (ej. reward_percentage) reenviaba
  // el valor viejo con el que se abrió el drawer y podía borrar un canje
  // real hecho mientras el drawer seguía abierto.
  const [usesCountTouched, setUsesCountTouched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [maxAccumCap, setMaxAccumCap] = useState('50');
  const [savingCap, setSavingCap] = useState(false);

  const [ownerEmailInput, setOwnerEmailInput] = useState('');
  const [ownerEmailStatus, setOwnerEmailStatus] = useState<EmailStatus>('idle');
  const [resolvedOwner, setResolvedOwner] = useState<{ user_id: string; display_name: string | null; email: string } | null>(null);
  const searchTimeoutRef = useRef<number | null>(null);

  const fetchData = async () => {
    const { data, error } = await (supabase.from('promo_codes' as any) as any)
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      toast.error('Error cargando códigos promocionales');
      setCodes([]);
      return;
    }

    const rows = (data as PromoCode[]) || [];
    setCodes(rows);

    const ownerIds = Array.from(new Set(rows.map((r) => r.owner_user_id).filter(Boolean)));
    if (ownerIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', ownerIds);
      const map: Record<string, string> = {};
      (profs || []).forEach((p: { user_id: string; display_name: string | null; email: string | null }) => {
        map[p.user_id] = p.display_name || p.email || p.user_id;
      });
      setOwnerNames(map);
    } else {
      setOwnerNames({});
    }
  };

  const fetchCap = async () => {
    const { data } = await (supabase.from('app_settings' as any) as any)
      .select('key, value')
      .eq('key', 'promo_max_accumulated_percentage')
      .maybeSingle();
    setMaxAccumCap(data?.value ?? '50');
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await Promise.all([fetchData(), fetchCap()]);
      setLoading(false);
    };
    void load();
  }, []);

  useRealtimeRefresh('admin-promo-codes', ['promo_codes', 'promo_code_redemptions'], () => {
    void fetchData();
    void fetchCap();
  });

  // Buscador de titular por correo (solo en alta — el titular es inmutable
  // una vez creado el código, para no romper el historial de canjes).
  useEffect(() => {
    if (!isCreatingNew) return;
    const email = ownerEmailInput.trim().toLowerCase();
    let active = true;

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    setResolvedOwner(null);

    if (!email) {
      setOwnerEmailStatus('idle');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOwnerEmailStatus('invalid');
      return;
    }

    setOwnerEmailStatus('searching');
    searchTimeoutRef.current = window.setTimeout(async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .eq('email', email)
        .maybeSingle();

      if (!active) return;
      if (error || !data?.user_id) {
        setOwnerEmailStatus('not_found');
        return;
      }
      setResolvedOwner(data as { user_id: string; display_name: string | null; email: string });
      setOwnerEmailStatus('found');
    }, 300);

    return () => {
      active = false;
      if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
    };
  }, [ownerEmailInput, isCreatingNew]);

  const startCreate = () => {
    setEditing({ ...emptyCode });
    setIsCreatingNew(true);
    setOwnerEmailInput('');
    setResolvedOwner(null);
    setOwnerEmailStatus('idle');
  };

  const handleEditRow = (row: PromoCode) => {
    setEditing({ ...row });
    setIsCreatingNew(false);
    setUsesCountTouched(false);
  };

  const handleCancel = () => {
    setEditing(null);
    setIsCreatingNew(false);
    setOwnerEmailInput('');
    setResolvedOwner(null);
    setOwnerEmailStatus('idle');
    setUsesCountTouched(false);
  };

  const handleSave = async () => {
    if (!editing) return;
    const isNew = !editing.id;

    if (!editing.code?.trim()) {
      toast.error('Ingresa un código');
      return;
    }
    if (isNew && !resolvedOwner) {
      toast.error('Busca y selecciona un titular por correo antes de guardar');
      return;
    }
    if (!editing.max_uses || editing.max_uses <= 0) {
      toast.error('Ingresa un máximo de usos válido');
      return;
    }
    if (editing.uses_count !== undefined && editing.uses_count !== null && editing.uses_count < 0) {
      toast.error('Los usos ya utilizados no pueden ser negativos');
      return;
    }

    setSaving(true);
    try {
      if (isNew) {
        const payload = {
          code: editing.code.trim().toUpperCase(),
          owner_user_id: resolvedOwner!.user_id,
          reward_percentage: editing.reward_percentage ?? 0,
          max_uses: editing.max_uses,
          is_active: editing.is_active ?? true,
          created_by: user?.id ?? null,
        };
        const { error } = await (supabase.from('promo_codes' as any) as any).insert(payload);
        if (error) throw error;
        toast.success('Código creado');
      } else {
        const payload = {
          reward_percentage: editing.reward_percentage ?? 0,
          max_uses: editing.max_uses,
          is_active: editing.is_active ?? true,
        };
        const { error } = await (supabase.from('promo_codes' as any) as any).update(payload).eq('id', editing.id);
        if (error) throw error;

        // Solo se llama si el admin tocó el campo "Usos ya utilizados": el
        // RPC borra canjes recientes y resta crédito del dueño para llevar
        // el contador real al valor enviado, así que reenviar un snapshot
        // viejo por guardar otro campo (ej. reward_percentage) podía
        // revertir un canje legítimo hecho mientras el drawer seguía abierto.
        if (usesCountTouched) {
          const { error: usesError } = await (supabase.rpc as any)('admin_set_promo_uses', {
            p_promo_code_id: editing.id,
            p_uses_count: editing.uses_count ?? 0,
            p_sync_redemptions: true,
          });
          if (usesError) throw usesError;
        }
        toast.success('Código actualizado');
      }
      await fetchData();
      handleCancel();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al guardar el código');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: PromoCode) => {
    if (deletingIdsRef.current.has(row.id)) return;
    if (!window.confirm(`¿Eliminar el código "${row.code}"?`)) return;
    deletingIdsRef.current.add(row.id);
    try {
      const { error } = await (supabase.from('promo_codes' as any) as any).delete().eq('id', row.id);
      if (error) {
        toast.error('No se pudo eliminar');
        return;
      }
      toast.success('Código eliminado');
      await fetchData();
    } finally {
      deletingIdsRef.current.delete(row.id);
    }
  };

  const handleSaveCap = async () => {
    // validate_order_total/redeem_promo_code/admin_set_promo_uses castean
    // este valor con `::numeric` — un valor vacío o no numérico ya guardado
    // rompe esas tres funciones en cada pedido con descuento (::numeric no
    // lo resuelve un coalesce, solo NULL), tirando abajo el checkout con
    // código/crédito hasta corregirlo a mano por SQL Editor. Se valida acá
    // para que nunca se llegue a guardar un valor así.
    const parsed = Number(maxAccumCap);
    if (maxAccumCap.trim() === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      toast.error('Ingresa un tope numérico entre 0 y 100');
      return;
    }
    setSavingCap(true);
    const { error } = await (supabase.from('app_settings' as any) as any).upsert(
      { key: 'promo_max_accumulated_percentage', value: String(parsed), updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );
    if (error) toast.error('Error al guardar el tope');
    else {
      setMaxAccumCap(String(parsed));
      toast.success('Tope de acumulación actualizado');
    }
    setSavingCap(false);
  };

  const activeCodes = codes.filter((c) => c.is_active).length;
  const totalUses = codes.reduce((sum, c) => sum + (c.uses_count ?? 0), 0);

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Códigos Promocionales</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Códigos de referido: descuento para quien lo usa, crédito acumulado para su dueño.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Nuevo código
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Códigos activos" value={activeCodes} color="var(--admin-green)" />
        <MetricTile label="Canjes totales" value={totalUses} />
      </div>

      <div className="rounded-xl border border-border bg-secondary/30 p-4 mb-6 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-widest">
            Tope máximo de acumulación (%)
          </label>
          <p className="text-xs text-muted-foreground mt-0.5 mb-2">
            El saldo acumulado de un dueño de código nunca supera este porcentaje.
          </p>
          <input
            type="number"
            min={0}
            max={100}
            value={maxAccumCap}
            onChange={(e) => setMaxAccumCap(e.target.value)}
            className="w-full sm:w-40 px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
        <button
          type="button"
          onClick={handleSaveCap}
          disabled={savingCap}
          className="admin-btn primary"
        >
          {savingCap ? 'Guardando...' : 'Guardar tope'}
        </button>
      </div>

      <AdminDrawer
        open={!!editing}
        onOpenChange={(next) => { if (!next) handleCancel(); }}
        title={editing?.id ? 'Editar código' : 'Nuevo código'}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={handleCancel} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <DrawerSection icon={Ticket} title="Datos del código">
            <DrawerField label="Código" full>
              <input
                value={editing.code ?? ''}
                disabled={!isCreatingNew}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, code: e.target.value.toUpperCase() } : null)}
                placeholder="Ej. JUAN30"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors disabled:opacity-60"
              />
            </DrawerField>

            <DrawerField label="Titular" full>
              {isCreatingNew ? (
                <div className="space-y-1.5">
                  <input
                    value={ownerEmailInput}
                    onChange={(e) => setOwnerEmailInput(e.target.value)}
                    placeholder="Correo del usuario dueño del código"
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                  />
                  {ownerEmailStatus === 'searching' && (
                    <p className="text-xs text-muted-foreground">Buscando usuario...</p>
                  )}
                  {ownerEmailStatus === 'invalid' && (
                    <p className="text-xs text-red-400">Formato de correo no válido</p>
                  )}
                  {ownerEmailStatus === 'not_found' && (
                    <p className="text-xs text-red-400">Usuario no encontrado</p>
                  )}
                  {ownerEmailStatus === 'found' && resolvedOwner && (
                    <p className="text-xs text-emerald-400">
                      ✓ {resolvedOwner.display_name || resolvedOwner.email}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm px-3 py-2 rounded-xl bg-secondary/50 border border-border">
                  {ownerNames[editing.owner_user_id ?? ''] ?? editing.owner_user_id}
                </p>
              )}
            </DrawerField>

            <DrawerField label="Recompensa para el titular (%)">
              <input
                type="number"
                min={0}
                max={100}
                value={editing.reward_percentage ?? 0}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, reward_percentage: parseFloat(e.target.value) || 0 } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>

            <DrawerField label="Usos máximos">
              <input
                type="number"
                min={1}
                value={editing.max_uses ?? 1}
                onChange={(e) => setEditing((prev) => prev ? { ...prev, max_uses: parseInt(e.target.value, 10) || 1 } : null)}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>

            {!isCreatingNew && (
              <DrawerField label="Usos ya utilizados">
                <input
                  type="number"
                  min={0}
                  value={editing.uses_count ?? 0}
                  onChange={(e) => {
                    setUsesCountTouched(true);
                    setEditing((prev) => prev ? { ...prev, uses_count: Math.max(0, parseInt(e.target.value, 10) || 0) } : null);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  El número que pongas manda: al bajarlo se liberan los canjes más
                  recientes, así esos clientes pueden volver a usar el código.
                </p>
              </DrawerField>
            )}

            <DrawerField label="Activo">
              <label className="flex items-center gap-2 text-sm h-[38px]">
                <input
                  type="checkbox"
                  checked={editing.is_active ?? true}
                  onChange={(e) => setEditing((prev) => prev ? { ...prev, is_active: e.target.checked } : null)}
                  className="rounded border-border"
                />
                <span className="text-xs text-muted-foreground">Código activo</span>
              </label>
            </DrawerField>
          </DrawerSection>
        )}
      </AdminDrawer>

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Titular</th>
              <th>Recompensa</th>
              <th>Usos</th>
              <th>Activo</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Cargando...
                </td>
              </tr>
            ) : codes.length === 0 ? (
              <tr>
                <td colSpan={6} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  No hay códigos promocionales aún.
                </td>
              </tr>
            ) : (
              codes.map((row) => (
                <tr key={row.id}>
                  <td data-l="Código" className="tname">{row.code}</td>
                  <td data-l="Titular">{ownerNames[row.owner_user_id] ?? row.owner_user_id}</td>
                  <td data-l="Recompensa" className="tnum">{row.reward_percentage}%</td>
                  <td data-l="Usos" className="tnum">{row.uses_count}/{row.max_uses}</td>
                  <td data-l="Activo">
                    <span className={`status-chip ${row.is_active ? 'success' : 'neutral'}`}>
                      {row.is_active ? 'Sí' : 'No'}
                    </span>
                  </td>
                  <td data-l="">
                    <div className="acts">
                      <button type="button" onClick={() => handleEditRow(row)} className="icon-btn" title="Editar código">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => handleDelete(row)} className="icon-btn danger" title="Eliminar código">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

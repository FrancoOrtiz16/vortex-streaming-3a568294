import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Pencil, Trash2, Copy, Eye, EyeOff, Plus, Send, KeyRound, Users } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import {
  getProviderAccountResyncConfirmMessage,
  getProviderAccountResyncFeedbackMessage,
} from './providerAccounts.utils';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

interface ProviderAccount {
  id: string;
  service_name: string;
  credential_email: string;
  credential_password: string | null;
  provider_id: string | null;
  expiry_date: string | null;
  notes: string | null;
  created_at: string;
  total_profiles: number;
  force_available: boolean;
  /** Un "perfil extra" vive dentro de esta cuenta completa: cuando su propio cupo se agota,
   *  usa automáticamente los cupos extra (tope fijo de 2) de esta cuenta madre. */
  parent_account_id: string | null;
}

interface AccountForm {
  id?: string;
  service_name: string;
  credential_email: string;
  credential_password: string;
  provider_id?: string;
  expiry_date?: string | null;
  notes?: string;
  total_profiles: number;
  force_available: boolean;
  parent_account_id: string | null;
}

interface ProviderStock {
  id: string;
  credential_email: string;
  total_profiles: number;
  profiles_used: number;
  profiles_available: number;
  force_available: boolean;
  /** Puede faltar si la migración de stock de cuenta madre todavía no se
   *  corrió en la base — por eso es opcional. */
  parent_account_id?: string | null;
}

// Métricas de stock derivadas de una cuenta + su fila de provider_stock:
// una sola definición usada por la tabla de escritorio y las tarjetas
// móviles, para que ambas vistas muestren siempre los mismos números.
// `parentStock` es la fila de stock de la cuenta madre vinculada (si hay):
// cuando el cupo propio se agota, sus cupos libres (que ya incluyen su
// propio tope +2 fijo por ser madre) se suman para decidir si esta cuenta
// está realmente agotada.
function getAccountStockDisplay(acc: ProviderAccount, stockData: ProviderStock | undefined, parentStock?: ProviderStock, isMadre?: boolean) {
  const linked = stockData?.profiles_used || 0;
  const profilesUsed = stockData?.profiles_used ?? 0;
  const totalProfiles = stockData?.total_profiles ?? acc.total_profiles ?? 1;
  const profilesAvailable = stockData?.profiles_available ?? (totalProfiles - profilesUsed);
  const extraFromParent = acc.parent_account_id ? Math.max(parentStock?.profiles_available ?? 0, 0) : 0;
  const combinedAvailable = profilesAvailable + extraFromParent;
  const isExhausted = combinedAvailable <= 0;
  // Los 2 cupos fijos de perfil extra que esta cuenta aporta por ser madre:
  // se ocupan recién cuando el uso supera su propio cupo (total_profiles).
  const madreExtraUsed = isMadre ? Math.min(Math.max(profilesUsed - totalProfiles, 0), 2) : 0;
  const madreExtraAvailable = isMadre ? 2 - madreExtraUsed : 0;
  const progressPercent = totalProfiles > 0 ? (profilesUsed / totalProfiles) * 100 : 0;
  const barColor = progressPercent >= 90
    ? 'var(--admin-red)'
    : progressPercent >= 60
    ? 'var(--admin-amber)'
    : 'var(--admin-green)';
  const expiryDisplay = acc.expiry_date
    ? (() => {
        const d = new Date(acc.expiry_date as string);
        return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
      })()
    : '—';

  return { linked, profilesUsed, totalProfiles, profilesAvailable, extraFromParent, combinedAvailable, isExhausted, madreExtraUsed, madreExtraAvailable, progressPercent, barColor, expiryDisplay };
}

export function StockSection() {
  const [accounts, setAccounts] = useState<ProviderAccount[]>([]);
  const [stock, setStock] = useState<Record<string, ProviderStock>>({});
  const [stockById, setStockById] = useState<Record<string, ProviderStock>>({});
  const [serviceOptions, setServiceOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AccountForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPasswordId, setShowPasswordId] = useState<string | null>(null);
  // Los 2 cupos fijos de perfil extra de la cuenta madre que se está editando,
  // gestionados desde ACÁ (el lado de la madre) en vez de desde cada cuenta
  // hija por separado: cada posición es el id de la cuenta que ocupa ese cupo.
  const [madreSlots, setMadreSlots] = useState<(string | null)[]>([null, null]);

  const fetchAccounts = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_provider_accounts_decrypted');
    if (error) {
      toast.error('Error cargando cuentas de proveedor');
      setAccounts([]);
      setLoading(false);
      return;
    }

    const rows = (data as Omit<ProviderAccount, 'parent_account_id'>[]) || [];

    // `parent_account_id` no viaja en el RPC de desencriptado (no lo controlamos
    // acá) — se trae aparte con un select directo, ya que no es un dato sensible.
    const { data: linksData, error: linksError } = await supabase
      .from('provider_accounts')
      .select('id, parent_account_id');
    const linkById: Record<string, string | null> = {};
    if (!linksError && linksData) {
      (linksData as Array<{ id: string; parent_account_id: string | null }>).forEach((row) => {
        linkById[row.id] = row.parent_account_id ?? null;
      });
    } else if (linksError && !isSchemaCacheMissingColumnError(linksError)) {
      console.warn('[StockSection] No se pudo cargar la vinculación de cuentas madre:', linksError);
    }

    setAccounts(rows.map((acc) => ({ ...acc, parent_account_id: linkById[acc.id] ?? null })));
    setLoading(false);
  };

  const fetchStock = async () => {
    const { data, error } = await supabase.rpc('get_provider_stock');
    if (error) {
      console.error('Error fetching provider_stock:', error);
      setStock({});
      setStockById({});
    } else {
      const stockMap: Record<string, ProviderStock> = {};
      const stockByIdMap: Record<string, ProviderStock> = {};
      (data as ProviderStock[]).forEach(item => {
        stockMap[item.credential_email] = item;
        stockByIdMap[item.id] = item;
      });
      setStock(stockMap);
      setStockById(stockByIdMap);
    }
  };

  const fetchServiceNames = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('name')
      .order('name', { ascending: true });
    if (!error && data) {
      const names = Array.from(
        new Set((data as { name: string }[]).map((i) => i.name?.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b));
      setServiceOptions(names);
    }
  };

  useEffect(() => {
    fetchAccounts();
    fetchStock();
    fetchServiceNames();
  }, []);

  const openNewAccountForm = () => {
    setEditing({ service_name: '', credential_email: '', credential_password: '', provider_id: '', expiry_date: null, notes: '', total_profiles: 1, force_available: false, parent_account_id: null });
    setMadreSlots([null, null]);
    setFormOpen(true);
  };

  const closeForm = () => {
    setEditing(null);
    setFormOpen(false);
  };

  const handleEdit = (acc: ProviderAccount) => {
    setEditing({
      id: acc.id,
      service_name: acc.service_name,
      credential_email: acc.credential_email,
      credential_password: acc.credential_password || '',
      provider_id: acc.provider_id || '',
      expiry_date: acc.expiry_date || null,
      notes: acc.notes || '',
      total_profiles: acc.total_profiles || 1,
      force_available: acc.force_available ?? false,
      parent_account_id: acc.parent_account_id ?? null,
    });
    const currentChildren = accounts.filter((a) => a.parent_account_id === acc.id).map((a) => a.id);
    setMadreSlots([currentChildren[0] ?? null, currentChildren[1] ?? null]);
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('provider_accounts').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar la cuenta');
      return;
    }
    toast.success('Cuenta eliminada');
    fetchAccounts();
  };

  const daysDiffFromToday = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    const today = new Date();
    // normalize
    const diff = Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const semaforo = (iso?: string | null) => {
    if (!iso) return { color: 'gray', label: 'Sin fecha' };
    const days = daysDiffFromToday(iso);
    if (days === null) return { color: 'gray', label: 'Sin fecha' };
    if (days < 0) return { color: 'red', label: 'Vencido' };
    if (days <= 3) return { color: 'red', label: `Urgente (${days}d)` };
    if (days <= 7) return { color: 'amber', label: `Por vencer (${days}d)` };
    return { color: 'green', label: `Activo (${days}d)` };
  };

  const handleCopy = async (text?: string | null) => {
    if (!text) return;

    try {
      // Try modern clipboard API first
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast.success('Contraseña copiada al portapapeles');
        return;
      }
    } catch (e) {
      // Fallback if clipboard fails
    }

    // Fallback method using textarea
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textarea);

      if (success) {
        toast.success('Contraseña copiada al portapapeles');
      } else {
        throw new Error('execCommand failed');
      }
    } catch (e) {
      toast.error('No se pudo copiar. Verifica los permisos de tu navegador.');
    }
  };

  const handleResyncPassword = async (acc: ProviderAccount) => {
    const confirmed = window.confirm(
      getProviderAccountResyncConfirmMessage(acc.service_name, acc.credential_email)
    );
    if (!confirmed) return;

    try {
      const { data, error } = await supabase.rpc('resync_provider_password', {
        p_account_id: acc.id,
      });

      if (error) {
        throw error;
      }

      const affectedCount = typeof data === 'number' ? data : 0;
      if (affectedCount > 0) {
        toast.success(getProviderAccountResyncFeedbackMessage(affectedCount));
      } else {
        toast.error(getProviderAccountResyncFeedbackMessage(0));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al repartir la contraseña';
      toast.error(message);
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.credential_email.trim()) {
      toast.error('El correo es obligatorio');
      return;
    }

    setSaving(true);
    try {
      const { data: upsertedId, error } = await supabase.rpc('upsert_provider_account', {
        _id: editing.id || null,
        _service_name: editing.service_name.trim() || null,
        _credential_email: editing.credential_email.trim(),
        _credential_password: editing.credential_password || null,
        _provider_id: editing.provider_id || null,
        _expiry_date: editing.expiry_date || null,
        _notes: editing.notes || null,
        _total_profiles: editing.total_profiles || 1,
        _force_available: editing.force_available,
      });
      if (error) throw error;

      // `parent_account_id` (solo trazabilidad: a qué cuenta madre pertenece
      // este perfil extra) no es parte del RPC de arriba — se guarda aparte
      // con un update directo a la tabla.
      const accountId = editing.id || (upsertedId as string | null);
      if (accountId) {
        const { error: parentError } = await supabase
          .from('provider_accounts')
          .update({ parent_account_id: editing.parent_account_id })
          .eq('id', accountId);
        if (parentError && !isSchemaCacheMissingColumnError(parentError)) {
          console.warn('[StockSection] No se pudo guardar la cuenta madre vinculada:', parentError);
        }

        // Los 2 cupos de perfil extra se gestionan desde acá (lado madre):
        // se compara contra quiénes eran sus hijas antes de guardar y se
        // actualiza el `parent_account_id` de cada una que cambió.
        const previousChildrenIds = editing.id
          ? accounts.filter((a) => a.parent_account_id === editing.id).map((a) => a.id)
          : [];
        const newChildrenIds = madreSlots.filter((id): id is string => Boolean(id));
        const toUnlink = previousChildrenIds.filter((id) => !newChildrenIds.includes(id));
        const toLink = newChildrenIds.filter((id) => !previousChildrenIds.includes(id));

        if (toUnlink.length || toLink.length) {
          const results = await Promise.all([
            ...toUnlink.map((id) =>
              supabase.from('provider_accounts').update({ parent_account_id: null }).eq('id', id)),
            ...toLink.map((id) =>
              supabase.from('provider_accounts').update({ parent_account_id: accountId }).eq('id', id)),
          ]);
          const slotError = results.find((r) => r.error)?.error;
          if (slotError && !isSchemaCacheMissingColumnError(slotError)) {
            console.warn('[StockSection] No se pudieron guardar los cupos de perfil extra:', slotError);
          }
        }
      }

      toast.success(editing.id ? 'Cuenta actualizada correctamente' : 'Cuenta guardada correctamente');

      await fetchAccounts();
      await fetchStock();
      closeForm();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const parentAccountLabel = (parentId: string | null) => {
    if (!parentId) return null;
    const parent = accounts.find((a) => a.id === parentId);
    return parent ? `${parent.service_name} — ${parent.credential_email}` : null;
  };

  return (
    <div className="px-3 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Stock</h2>
          <p className="text-sm text-muted-foreground mt-1">Cuentas de proveedor y perfiles disponibles por servicio</p>
        </div>
        <button
          type="button"
          onClick={openNewAccountForm}
          className="inline-flex w-full items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors sm:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva cuenta</span>
        </button>
      </div>

      <AdminDrawer
        open={formOpen}
        onOpenChange={(next) => { if (!next) closeForm(); }}
        title={editing?.id ? 'Editar cuenta' : 'Nueva cuenta'}
        context={editing?.service_name || undefined}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={closeForm} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <DrawerSection icon={KeyRound} title="Datos de la cuenta">
            <DrawerField label="Servicio">
              <select
                value={editing.service_name}
                onChange={(e) => setEditing((p) => p && ({ ...p, service_name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="" disabled>Selecciona un servicio</option>
                {editing.service_name && !serviceOptions.includes(editing.service_name) && (
                  <option value={editing.service_name}>{editing.service_name}</option>
                )}
                {serviceOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </DrawerField>

            <DrawerField label="Correo de la cuenta">
              <input
                type="email"
                value={editing.credential_email}
                onChange={(e) => setEditing((p) => p && ({ ...p, credential_email: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </DrawerField>

            <DrawerField label="Contraseña de la cuenta">
              <div className="flex items-center gap-2">
                <input
                  type={showPasswordId === editing.id ? 'text' : 'password'}
                  value={editing.credential_password}
                  onChange={(e) => setEditing((p) => p && ({ ...p, credential_password: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordId((s) => (s === editing.id ? null : editing.id))}
                  className="icon-btn"
                >
                  {showPasswordId === editing.id ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </DrawerField>

            <DrawerField label="ID del proveedor (opcional)">
              <input
                value={editing.provider_id}
                onChange={(e) => setEditing((p) => p && ({ ...p, provider_id: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </DrawerField>

            <DrawerField label="Fecha de vencimiento">
              <input
                type="date"
                value={editing.expiry_date ?? ''}
                onChange={(e) => setEditing((p) => p && ({ ...p, expiry_date: e.target.value || null }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </DrawerField>

            <DrawerField label="Pertenece a esta cuenta madre (opcional)" full>
              <select
                value={editing.parent_account_id ?? ''}
                onChange={(e) => setEditing((p) => p && ({ ...p, parent_account_id: e.target.value || null }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">Ninguna — cuenta independiente</option>
                {accounts
                  .filter((a) => a.id !== editing.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>{a.service_name} — {a.credential_email}</option>
                  ))}
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                Para perfiles extra (ej. "Netflix Perfil") que en realidad viven dentro de una cuenta completa
                (ej. "Netflix Completa Premium"). Cuando el cupo propio de este perfil extra se agote, se usarán
                automáticamente los cupos extra de esa cuenta madre (tope fijo de 2 por cuenta). También podés
                gestionar esto al revés, desde la sección "Cupos de perfil extra" al editar la cuenta madre.
              </p>
            </DrawerField>

            <DrawerField label="Perfiles totales">
              <input
                type="number"
                min="1"
                value={editing.total_profiles || 1}
                onChange={(e) => setEditing((p) => p && ({ ...p, total_profiles: parseInt(e.target.value) || 1 }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </DrawerField>

            <DrawerField label="Forzar disponible" full>
              <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-secondary/40 px-3 py-3">
                <p className="text-xs text-muted-foreground">
                  Ignora el cupo calculado y muestra este servicio como disponible en la tienda y en los combos.
                  Activalo cuando puedas conseguir más cupo a demanda con tu proveedor; desactivalo cuando no.
                </p>
                <Switch
                  checked={editing.force_available}
                  onCheckedChange={(checked) => setEditing((p) => p && ({ ...p, force_available: checked }))}
                  aria-label="Forzar disponible"
                />
              </div>
            </DrawerField>

            <DrawerField label="Notas (opcional)" full>
              <textarea
                rows={3}
                value={editing.notes}
                onChange={(e) => setEditing((p) => p && ({ ...p, notes: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </DrawerField>
          </DrawerSection>
        )}

        {editing && (
          <DrawerSection icon={Users} title="Cupos de perfil extra (2 fijos)">
            <DrawerField label="" full>
              <p className="text-xs text-muted-foreground -mt-1 mb-2">
                Esta cuenta siempre tiene 2 cupos fijos para prestarle a otras cuentas de perfil extra cuando
                se les agote su propio cupo. Elegí acá qué cuentas ocupan esos 2 cupos — el cupo se marca lleno
                apenas la cuenta elegida supera su propio total, y el uso ya incluye lo vendido dentro de combos.
              </p>
            </DrawerField>
            {[0, 1].map((slotIndex) => {
              const otherSlotId = madreSlots[1 - slotIndex];
              return (
                <DrawerField key={slotIndex} label={`Cupo ${slotIndex + 1}`} full>
                  <select
                    value={madreSlots[slotIndex] ?? ''}
                    onChange={(e) => setMadreSlots((prev) => {
                      const next = [...prev];
                      next[slotIndex] = e.target.value || null;
                      return next;
                    })}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="">Vacío</option>
                    {accounts
                      .filter((a) => a.id !== editing.id && a.id !== otherSlotId)
                      .map((a) => {
                        const st = stockById[a.id];
                        const usedLabel = st ? `${st.profiles_used}/${st.total_profiles}` : `${a.total_profiles} total`;
                        const otherParentNote = a.parent_account_id && a.parent_account_id !== editing.id
                          ? ' — vinculada a otra cuenta madre'
                          : '';
                        return (
                          <option key={a.id} value={a.id}>
                            {a.service_name} — {a.credential_email} ({usedLabel}){otherParentNote}
                          </option>
                        );
                      })}
                  </select>
                </DrawerField>
              );
            })}
          </DrawerSection>
        )}
      </AdminDrawer>

      <div className="hidden sm:block overflow-x-auto overflow-y-auto max-h-[70vh]">
        <div className="min-w-[1050px]">
          <div className="admin-table-card">
            <table className="w-full table-auto">
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th>Correo</th>
                  <th>Stock</th>
                  <th>Contraseña</th>
                  <th>ID Proveedor</th>
                  <th>Vencimiento</th>
                  <th>Semáforo</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">Cargando...</td>
                  </tr>
                ) : accounts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">No hay cuentas registradas.</td>
                  </tr>
                ) : (
                  accounts.map((acc) => {
                    const parentStock = acc.parent_account_id ? stockById[acc.parent_account_id] : undefined;
                    const isMadre = accounts.some((a) => a.parent_account_id === acc.id);
                    const { linked, profilesUsed, totalProfiles, extraFromParent, isExhausted, madreExtraUsed, madreExtraAvailable, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.credential_email], parentStock, isMadre);
                    const sem = semaforo(acc.expiry_date);
                    const parentLabel = parentAccountLabel(acc.parent_account_id);

                    return (
                      <tr key={acc.id} className="">
                        <td className="font-medium text-foreground" data-l="Servicio">
                          {acc.service_name}
                          {parentLabel && (
                            <div className="text-[11px] font-normal text-muted-foreground mt-0.5">
                              ↳ Vinculado a: {parentLabel}
                            </div>
                          )}
                        </td>
                        <td data-l="Correo">
                          <div className="flex items-center gap-2">
                            <div>{acc.credential_email}</div>
                            <div className="text-xs text-muted-foreground">{linked} perfiles vinculados</div>
                          </div>
                        </td>
                        <td data-l="Stock">
                          <div className="flex items-center gap-2">
                            <div className="flex-1">
                              <div className="relative h-1.5 bg-secondary rounded-full overflow-hidden mb-1">
                                <div
                                  className="h-full transition-all"
                                  style={{ width: `${Math.min(progressPercent, 100)}%`, backgroundColor: barColor }}
                                />
                              </div>
                              <div className="text-xs text-muted-foreground tnum">
                                {profilesUsed}/{totalProfiles} perfiles
                                {extraFromParent > 0 && <span> · +{extraFromParent} en cuenta madre</span>}
                                {isMadre && (
                                  <span> · cupos perfil extra: {madreExtraUsed}/2{madreExtraAvailable <= 0 ? ' (lleno)' : ''}</span>
                                )}
                              </div>
                            </div>
                            {isExhausted && (
                              <span className="status-chip danger whitespace-nowrap">
                                Agotado
                              </span>
                            )}
                            {acc.force_available && (
                              <span
                                className="status-chip whitespace-nowrap"
                                style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60a5fa' }}
                                title="Se muestra disponible en la tienda aunque el cupo real esté agotado"
                              >
                                Forzado
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-l="Contraseña">
                          <div className="flex items-center gap-2">
                            <div>{showPasswordId === acc.id ? acc.credential_password : '••••••••'}</div>
                            <button type="button" onClick={() => handleCopy(acc.credential_password)} className="icon-btn" title="Copiar contraseña">
                              <Copy className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={() => setShowPasswordId((s) => (s === acc.id ? null : acc.id))} className="icon-btn" title="Mostrar/ocultar">
                              {showPasswordId === acc.id ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </td>
                        <td data-l="ID Proveedor">{acc.provider_id || '—'}</td>
                        <td data-l="Vencimiento">{expiryDisplay}</td>
                        <td data-l="Semáforo">
                          <span className={`status-chip ${sem.color === 'green' ? 'success' : sem.color === 'amber' ? 'warning' : sem.color === 'red' ? 'danger' : 'neutral'}`}>
                            {sem.label}
                          </span>
                        </td>
                        <td data-l="">
                          <div className="acts flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => handleResyncPassword(acc)}
                              className="icon-btn"
                              title="Repartir contraseña ahora"
                            >
                              <Send className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={() => handleEdit(acc)} className="icon-btn" title="Editar cuenta">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={() => handleDelete(acc.id)} className="icon-btn danger" title="Eliminar cuenta">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="space-y-3 sm:hidden">
        {loading ? (
          <div className="admin-card p-4 text-center text-sm text-muted-foreground">Cargando...</div>
        ) : accounts.length === 0 ? (
          <div className="admin-card p-4 text-center text-sm text-muted-foreground">No hay cuentas registradas.</div>
        ) : (
          accounts.map((acc) => {
            const parentStock = acc.parent_account_id ? stockById[acc.parent_account_id] : undefined;
            const isMadre = accounts.some((a) => a.parent_account_id === acc.id);
            const { linked, profilesUsed, totalProfiles, extraFromParent, isExhausted, madreExtraUsed, madreExtraAvailable, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.credential_email], parentStock, isMadre);
            const sem = semaforo(acc.expiry_date);
            const parentLabel = parentAccountLabel(acc.parent_account_id);

            return (
              <div key={acc.id} className="admin-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm leading-5 truncate">{acc.service_name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5 truncate">{acc.credential_email}</div>
                    {parentLabel && (
                      <div className="text-[11px] text-muted-foreground mt-0.5 truncate">↳ Vinculado a: {parentLabel}</div>
                    )}
                  </div>
                  <span className={`status-chip shrink-0 ${sem.color === 'green' ? 'success' : sem.color === 'amber' ? 'warning' : sem.color === 'red' ? 'danger' : 'neutral'}`}>
                    {sem.label}
                  </span>
                </div>

                <div className="mt-3">
                  <div className="relative h-1.5 bg-secondary rounded-full overflow-hidden mb-1">
                    <div
                      className="h-full transition-all"
                      style={{ width: `${Math.min(progressPercent, 100)}%`, backgroundColor: barColor }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="tnum">
                      {profilesUsed}/{totalProfiles} perfiles &middot; {linked} vinculados
                      {extraFromParent > 0 && <> &middot; +{extraFromParent} en madre</>}
                      {isMadre && <> &middot; perfil extra: {madreExtraUsed}/2{madreExtraAvailable <= 0 ? ' (lleno)' : ''}</>}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isExhausted && <span className="status-chip danger whitespace-nowrap">Agotado</span>}
                      {acc.force_available && (
                        <span
                          className="status-chip whitespace-nowrap"
                          style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60a5fa' }}
                          title="Se muestra disponible en la tienda aunque el cupo real esté agotado"
                        >
                          Forzado
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-secondary/50 p-2">
                    <div className="text-[11px] text-muted-foreground">Contraseña</div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="font-semibold truncate">{showPasswordId === acc.id ? acc.credential_password : '••••••••'}</span>
                      <button type="button" onClick={() => handleCopy(acc.credential_password)} className="icon-btn shrink-0" title="Copiar contraseña">
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setShowPasswordId((s) => (s === acc.id ? null : acc.id))} className="icon-btn shrink-0" title="Mostrar/ocultar">
                        {showPasswordId === acc.id ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg bg-secondary/50 p-2">
                    <div className="text-[11px] text-muted-foreground">Vencimiento</div>
                    <div className="font-semibold mt-0.5">{expiryDisplay}</div>
                  </div>
                </div>

                {acc.provider_id && (
                  <div className="mt-2 text-xs text-muted-foreground truncate">ID Proveedor: {acc.provider_id}</div>
                )}

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button type="button" onClick={() => handleResyncPassword(acc)} className="icon-btn" title="Repartir contraseña ahora">
                    <Send className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => handleEdit(acc)} className="icon-btn" title="Editar cuenta">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => handleDelete(acc.id)} className="icon-btn danger" title="Eliminar cuenta">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

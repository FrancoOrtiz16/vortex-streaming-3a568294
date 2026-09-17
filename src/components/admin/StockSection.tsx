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
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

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
  /** Si está seteado, esta cuenta presta 2 cupos fijos más al SERVICIO del
   *  catálogo indicado acá (no necesariamente el mismo que "service_name" de
   *  esta cuenta) — ej. la cuenta de Netflix Perfil de elizabeth puede
   *  prestarle cupo al producto "Perfil Extra", que es un servicio distinto. */
  extra_profile_target_service: string | null;
  /** Correo del cliente que ocupa cada uno de esos 2 cupos extra (o null si está libre). */
  extra_profile_email_1: string | null;
  extra_profile_email_2: string | null;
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
  extra_profile_target_service: string;
  extra_profile_email_1: string;
  extra_profile_email_2: string;
}

interface ProviderStock {
  id: string;
  credential_email: string;
  total_profiles: number;
  profiles_used: number;
  profiles_available: number;
  force_available: boolean;
  /** Pueden faltar si la migración de cupos extra todavía no se corrió en la base. */
  extra_profile_target_service?: string | null;
  extra_profile_email_1?: string | null;
  extra_profile_email_2?: string | null;
}

// Métricas de stock derivadas de una cuenta + su fila de provider_stock:
// una sola definición usada por la tabla de escritorio y las tarjetas
// móviles, para que ambas vistas muestren siempre los mismos números.
// El cupo extra NO afecta el cupo propio de esta cuenta (es capacidad
// dedicada a otro servicio) — acá solo se muestra a modo informativo.
function getAccountStockDisplay(acc: ProviderAccount, stockData: ProviderStock | undefined) {
  const linked = stockData?.profiles_used || 0;
  const profilesUsed = stockData?.profiles_used ?? 0;
  const totalProfiles = stockData?.total_profiles ?? acc.total_profiles ?? 1;
  const profilesAvailable = stockData?.profiles_available ?? (totalProfiles - profilesUsed);
  const isExhausted = profilesAvailable <= 0;
  const extraTargetService = stockData?.extra_profile_target_service ?? acc.extra_profile_target_service ?? null;
  const extraEmail1 = stockData?.extra_profile_email_1 ?? acc.extra_profile_email_1 ?? null;
  const extraEmail2 = stockData?.extra_profile_email_2 ?? acc.extra_profile_email_2 ?? null;
  const extraUsed = (extraEmail1 ? 1 : 0) + (extraEmail2 ? 1 : 0);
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

  return { linked, profilesUsed, totalProfiles, profilesAvailable, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay };
}

export function StockSection() {
  const [accounts, setAccounts] = useState<ProviderAccount[]>([]);
  const [stock, setStock] = useState<Record<string, ProviderStock>>({});
  const [serviceOptions, setServiceOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AccountForm | null>(null);
  const [saving, setSaving] = useState(false);
  // Solo se guardan los cupos extra de perfil si el admin realmente los
  // tocó en este formulario — si no, guardar cualquier otro campo (ej. la
  // fecha de vencimiento) reenviaba el snapshot con el que se abrió el
  // formulario y podía pisar una asignación hecha por un cliente que
  // compró "Perfil Extra" mientras el formulario seguía abierto.
  const [extraProfileTouched, setExtraProfileTouched] = useState(false);
  const [showPasswordId, setShowPasswordId] = useState<string | null>(null);

  const fetchAccounts = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_provider_accounts_decrypted');
    if (error) {
      toast.error('Error cargando cuentas de proveedor');
      setAccounts([]);
      setLoading(false);
      return;
    }

    const rows = (data as Omit<ProviderAccount, 'extra_profile_target_service' | 'extra_profile_email_1' | 'extra_profile_email_2'>[]) || [];

    // Los cupos extra no viajan en el RPC de desencriptado (no lo controlamos
    // acá) — se traen aparte con un select directo, ya que no son datos sensibles.
    const { data: extraData, error: extraError } = await supabase
      .from('provider_accounts')
      .select('id, extra_profile_target_service, extra_profile_email_1, extra_profile_email_2');
    const extraById: Record<string, Pick<ProviderAccount, 'extra_profile_target_service' | 'extra_profile_email_1' | 'extra_profile_email_2'>> = {};
    if (!extraError && extraData) {
      (extraData as Array<{ id: string; extra_profile_target_service: string | null; extra_profile_email_1: string | null; extra_profile_email_2: string | null }>).forEach((row) => {
        extraById[row.id] = {
          extra_profile_target_service: row.extra_profile_target_service ?? null,
          extra_profile_email_1: row.extra_profile_email_1 ?? null,
          extra_profile_email_2: row.extra_profile_email_2 ?? null,
        };
      });
    } else if (extraError && !isSchemaCacheMissingColumnError(extraError)) {
      console.warn('[StockSection] No se pudieron cargar los cupos extra de perfil:', extraError);
    }

    setAccounts(rows.map((acc) => ({
      ...acc,
      extra_profile_target_service: extraById[acc.id]?.extra_profile_target_service ?? null,
      extra_profile_email_1: extraById[acc.id]?.extra_profile_email_1 ?? null,
      extra_profile_email_2: extraById[acc.id]?.extra_profile_email_2 ?? null,
    })));
    setLoading(false);
  };

  const fetchStock = async () => {
    const { data, error } = await supabase.rpc('get_provider_stock');
    if (error) {
      console.error('Error fetching provider_stock:', error);
      setStock({});
    } else {
      const stockMap: Record<string, ProviderStock> = {};
      (data as ProviderStock[]).forEach(item => {
        stockMap[item.credential_email] = item;
      });
      setStock(stockMap);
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

  // `provider_accounts` queda fuera del Realtime a propósito (sus filas llevan
  // credenciales); el stock se recalcula ante cambios de suscripciones.
  useRealtimeRefresh('admin-stock', ['subscriptions', 'combo_subscription_items', 'services'], () => {
    void fetchStock();
    void fetchServiceNames();
  });


  const openNewAccountForm = () => {
    setEditing({
      service_name: '', credential_email: '', credential_password: '', provider_id: '', expiry_date: null,
      notes: '', total_profiles: 1, force_available: false,
      extra_profile_target_service: '', extra_profile_email_1: '', extra_profile_email_2: '',
    });
    setExtraProfileTouched(false);
    setFormOpen(true);
  };

  const closeForm = () => {
    setEditing(null);
    setExtraProfileTouched(false);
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
      extra_profile_target_service: acc.extra_profile_target_service ?? '',
      extra_profile_email_1: acc.extra_profile_email_1 ?? '',
      extra_profile_email_2: acc.extra_profile_email_2 ?? '',
    });
    setExtraProfileTouched(false);
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('¿Eliminar esta cuenta de proveedor? Esta acción no se puede deshacer.')) return;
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
      const message = err instanceof Error ? err.message : 'Error al repartir las credenciales';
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

      // Los cupos extra de perfil no son parte del RPC de arriba — se
      // guardan aparte con un update directo a la tabla, y solo si el admin
      // los tocó en este formulario (ver extraProfileTouched más arriba).
      const accountId = editing.id || (upsertedId as string | null);
      if (accountId && extraProfileTouched) {
        const targetService = editing.extra_profile_target_service.trim() || null;
        const { error: extraError } = await supabase
          .from('provider_accounts')
          .update({
            extra_profile_target_service: targetService,
            extra_profile_email_1: targetService ? (editing.extra_profile_email_1.trim() || null) : null,
            extra_profile_email_2: targetService ? (editing.extra_profile_email_2.trim() || null) : null,
          })
          .eq('id', accountId);
        if (extraError && !isSchemaCacheMissingColumnError(extraError)) {
          console.warn('[StockSection] No se pudieron guardar los cupos extra de perfil:', extraError);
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
          <DrawerSection icon={Users} title="Cupos extra de perfil (2 fijos)">
            <DrawerField label="¿A qué servicio del catálogo aplican estos 2 cupos?" full>
              <select
                value={editing.extra_profile_target_service}
                onChange={(e) => { setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_target_service: e.target.value })); }}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">No presta cupo extra a otro servicio</option>
                {editing.extra_profile_target_service && !serviceOptions.includes(editing.extra_profile_target_service) && (
                  <option value={editing.extra_profile_target_service}>{editing.extra_profile_target_service}</option>
                )}
                {serviceOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                Esta cuenta presta 2 cupos fijos más al servicio elegido (puede ser un producto distinto al suyo
                propio, ej. la cuenta de "Netflix Perfil" de elizabeth le presta cupo a "Perfil Extra") — no afecta
                su propio cupo ("Perfiles totales"), es capacidad aparte. Cuenta también lo vendido dentro de combos.
              </p>
            </DrawerField>

            {editing.extra_profile_target_service && (
              <>
                <DrawerField label="Cupo extra 1 — correo del cliente">
                  <input
                    type="email"
                    placeholder="cliente1@correo.com"
                    value={editing.extra_profile_email_1}
                    onChange={(e) => { setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_email_1: e.target.value })); }}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </DrawerField>
                <DrawerField label="Cupo extra 2 — correo del cliente">
                  <input
                    type="email"
                    placeholder="cliente2@correo.com"
                    value={editing.extra_profile_email_2}
                    onChange={(e) => { setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_email_2: e.target.value })); }}
                    className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </DrawerField>
                <DrawerField label="" full>
                  <p className="text-[11px] text-muted-foreground -mt-2">
                    Podés escribirlos vos a mano acá, o se llenan solos con el correo que puso el cliente en el
                    checkout apenas se le asigna esta cuenta desde una suscripción de "{editing.extra_profile_target_service}"
                    (incluye compras dentro de combos). Cuando los 2 cupos tengan correo, ese servicio se marca sin stock.
                  </p>
                </DrawerField>
              </>
            )}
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
                    const { linked, profilesUsed, totalProfiles, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.credential_email]);
                    const sem = semaforo(acc.expiry_date);

                    return (
                      <tr key={acc.id} className="">
                        <td className="font-medium text-foreground" data-l="Servicio">
                          {acc.service_name}
                          {extraTargetService && (
                            <div className="text-[11px] font-normal text-muted-foreground mt-0.5">
                              Presta cupo a "{extraTargetService}": {extraEmail1 || 'vacío'} · {extraEmail2 || 'vacío'}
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
                                {extraTargetService && (
                                  <span> · cupo extra: {extraUsed}/2{extraUsed >= 2 ? ' (lleno)' : ''}</span>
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
                              title="Repartir correo y contraseña ahora"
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
            const { linked, profilesUsed, totalProfiles, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.credential_email]);
            const sem = semaforo(acc.expiry_date);

            return (
              <div key={acc.id} className="admin-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm leading-5 truncate">{acc.service_name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5 truncate">{acc.credential_email}</div>
                    {extraTargetService && (
                      <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                        Cupo extra: {extraEmail1 || 'vacío'} · {extraEmail2 || 'vacío'}
                      </div>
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
                      {extraTargetService && <> &middot; cupo extra: {extraUsed}/2{extraUsed >= 2 ? ' (lleno)' : ''}</>}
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
                  <button type="button" onClick={() => handleResyncPassword(acc)} className="icon-btn" title="Repartir correo y contraseña ahora">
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

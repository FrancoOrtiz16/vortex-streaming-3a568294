import { useState, memo, useEffect } from 'react';
import { Pencil, Save, X, Loader2, Trash2, CheckCircle2, Bell, Eye } from 'lucide-react';
import { TableCell, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { ExpiryBadge } from '@/components/ExpiryBadge';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { approvePayment } from '@/services/orderService';
import PasswordViewer from './PasswordViewer';
import ProfitBadge from './ProfitBadge';
import useProfitCalculation from '@/hooks/useProfitCalculation';
import { useAuth } from '@/hooks/useAuth';
import { createSubscriptionExpirationNotification } from '@/integrations/supabase/subscriptions-helpers';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import {
  getTrafficLightStatus,
  getTrafficLightColor,
  getTrafficLightInfo,
  getDaysUntilExpiry,
  getVETDateInputISO,
  formatUTCDate,
  isFrozenSubscriptionStatus,
} from '@/lib/trafficLightUtils';

/**
 * ServiceRow — Fila independiente de servicio (Sandboxing).
 * Cada fila gestiona su propio estado de edición/confirmación/eliminación.
 * Si una fila falla, las demás siguen funcionando.
 */

export interface ServiceRowData {
  id: string;
  user_id: string;
  service_name: string;
  status: string | null;
  next_renewal: string | null;
  last_renewal: string | null;
  credential_email: string | null;
  credential_password: string | null;
  requested_email?: string | null;
  profile_name: string | null;
  profile_pin: string | null;
  profile_display_name?: string | null;
  profile_email?: string | null;
  subscription_code?: string | null;
  receipt_url?: string | null;
  phone?: string | null;
  profile_phone?: string | null;
  service_id?: string | null;
  profit?: number | null;
  custom_price?: number | null;
  discount_percentage?: number | null;
  promo_code_id?: string | null;
  client_label: string;
  order_id?: string | null;
}

interface Props {
  data: ServiceRowData;
  onChanged: () => void;
  highlight?: boolean;
  hasReceipt?: boolean;
  compact?: boolean;
  onOpenReceipt?: (subscriptionId?: string, userId?: string, label?: string) => void;
}

const statusVariant = (status?: string | null) => {
  switch (status) {
    case 'active':
    case 'confirmed':
      return 'default' as const;
    case 'expired':
      return 'destructive' as const;
    case 'pending_approval':
    case 'procesando_credenciales':
      return 'secondary' as const;
    default:
      return 'outline' as const;
  }
};

const statusLabel = (status?: string | null) => {
  switch (status) {
    case 'active': return 'Activo';
    case 'confirmed': return 'Confirmado';
    case 'expired': return 'Vencido';
    case 'pending_approval': return 'Pendiente de Pago';
    case 'procesando_credenciales': return 'Pend. Credenciales';
    case 'esperando_reposicion': return 'Esperando Reposición';
    default: return status || 'Desconocido';
  }
};

const ServiceRow = ({ data, onChanged, highlight = false, hasReceipt = false, onOpenReceipt }: Props) => {
  const EDIT_STATE_KEY = `admin_subscription_edit_${data.id}_v1`;
  const EDIT_FORM_KEY = `admin_subscription_form_${data.id}_v1`;

  const [editing, setEditing] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(EDIT_STATE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState<'save' | 'notify' | 'delete' | 'pay' | null>(null);
  const [form, setForm] = useState(() => {
    const base = {
      credential_email: data.credential_email || '',
      profile_name: data.profile_name || '',
      profile_pin: data.profile_pin || '',
      subscription_code: data.subscription_code || '',
      credential_password: data.credential_password || '',
      next_renewal: data.next_renewal ? data.next_renewal.slice(0, 10) : '',
    };

    if (typeof window === 'undefined') return base;

    try {
      const raw = window.sessionStorage.getItem(EDIT_FORM_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      return { ...base, ...parsed };
    } catch {
      return base;
    }
  });

  const [comboItems, setComboItems] = useState<Array<{
    id: string;
    service_name: string;
    service_id: string;
    credential_email: string;
    credential_password: string;
    profile_name: string;
    profile_pin: string;
    status: string;
  }>>([]);
  const [isCombo, setIsCombo] = useState(false);

  // Cargar el estado de verificación del cliente
  // Calcular el estado del semáforo
  const isWaitingReplacement = data.status === 'esperando_reposicion';
  const isPendingApproval = data.status === 'pending_approval' || data.status === 'procesando_credenciales';
  const isFrozen = isFrozenSubscriptionStatus(data.status);
  const trafficLightStatus = isFrozen ? 'yellow' : getTrafficLightStatus(data.next_renewal);
  const trafficLightColor = isFrozen ? 'bg-amber-500/20 text-amber-100' : getTrafficLightColor(trafficLightStatus);
  const trafficLightInfo = isWaitingReplacement
    ? { icon: '🟡', label: 'Esperando Reposición', tooltip: 'Suscripción en pausa por caída del servicio' }
    : isPendingApproval
      ? { icon: '🟡', label: 'Pendiente', tooltip: 'Suscripción aguardando aprobación administrativa' }
      : getTrafficLightInfo(trafficLightStatus);
  const daysRemaining = !isFrozen && data.next_renewal ? getDaysUntilExpiry(data.next_renewal) : null;

  const { isAdmin } = useAuth();

  const { profit, loading } = useProfitCalculation(
    data.service_name,
    Number((data as any).price ?? 0),
    data.credential_email || undefined,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(EDIT_STATE_KEY, String(editing));
      window.sessionStorage.setItem(EDIT_FORM_KEY, JSON.stringify(form));
    } catch {
      // ignore write failures
    }
  }, [editing, form, data.id]);

  useEffect(() => {
    if (!editing) {
      setForm(prev => ({
        ...prev,
        next_renewal: data.next_renewal
          ? data.next_renewal.slice(0, 10)
          : '',
      }));
    }
  }, [data.next_renewal]);

  const handleSave = async () => {
    setBusy('save');
    try {
      // Combo items branch - must be at the very top before any existing logic
      if (isCombo && comboItems.length > 0) {
        for (const item of comboItems) {
          const { error } = await supabase
            .from('combo_subscription_items')
            .update({
              credential_email: item.credential_email || null,
              credential_password: item.credential_password || null,
              profile_name: item.profile_name || null,
              profile_pin: item.profile_pin || null,
              status: item.status || 'active',
            })
            .eq('id', item.id);
          if (error) throw error;
        }

        // Update subscription next_renewal if set
        if (form.next_renewal) {
          const { error } = await supabase
            .from('subscriptions')
            .update({ next_renewal: getVETDateInputISO(form.next_renewal) })
            .eq('id', data.id);
          if (error) throw error;
        }

        toast.success('✅ Credenciales del combo actualizadas');
        setEditing(false);
        onChanged();
        setBusy(null);
        return;
      }

      // Normal save logic (existing)
      const payload: Record<string, string | null> = {
        credential_email: form.credential_email || null,
        profile_name: form.profile_name || null,
        profile_pin: form.profile_pin || null,
        subscription_code: form.subscription_code || null,
        credential_password: form.credential_password || null,
      };
      if (form.next_renewal) payload.next_renewal = getVETDateInputISO(form.next_renewal);
      const { error } = await supabase.from('subscriptions').update(payload).eq('id', data.id);
      if (error) throw error;
      toast.success('✅ Credenciales actualizadas');
      setEditing(false);
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Error al guardar');
    } finally {
      setBusy(null);
    }
  };

  /**
   * Aprobar pago: cambiar estado a 'active' y establecer próxima renovación
   */
  const handleApprovePendingPayment = async () => {
    setBusy('pay');
    try {
      const result = await approvePayment(data.id);
      if (!result.ok) {
        throw new Error(result.error || 'Error al aprobar pago');
      }
      toast.success('✅ Pago aprobado - Suscripción activada');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Error al aprobar pago');
    } finally {
      setBusy(null);
    }
  };

  const handleNotifyExpiration = async () => {
    setBusy('notify');
    try {
      if (!data.user_id) {
        throw new Error('No se encontró el usuario asociado');
      }

      const result = await createSubscriptionExpirationNotification(
        data.user_id,
        data.id,
        data.service_name,
      );

      if (result.error) {
        throw result.error;
      }

      toast.success('✅ Enlace de WhatsApp generado');

      const waLink = result?.data?.wa_link;
      if (waLink) {
        window.open(waLink, '_blank');
      } else {
        const whatsappPhone = data.phone || data.profile_phone;
        const fallbackMessage = result?.data?.message || `Hola, tu servicio ${data.service_name} está por vencer. Ingresa aquí para renovarlo y no perder tu acceso.`;
        if (whatsappPhone) {
          window.open(getWhatsAppUrl(fallbackMessage, whatsappPhone), '_blank');
        }
      }

      onChanged();
    } catch (err: any) {
      const message = err?.message || err?.error || (typeof err === 'string' ? err : JSON.stringify(err ?? 'Error al crear notificación'));
      toast.error(message);
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Eliminar esta suscripción? Esta acción no se puede deshacer.')) return;
    setBusy('delete');
    try {
      const { error } = await supabase.from('subscriptions').delete().eq('id', data.id);
      if (error) throw error;
      toast.success('✅ Suscripción eliminada');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Error al eliminar');
    } finally {
      setBusy(null);
    }
  };

  /**
   * Verificar/desverificar cliente
   */
  return (
    <>
      <TableRow className={`hover:bg-secondary/40 border-b border-border/40 transition-colors ${highlight ? 'animate-pulse bg-emerald-500/10' : ''}`}>
        <TableCell className="font-medium text-white text-sm">{data.client_label}</TableCell>
        <TableCell className="font-bold text-white text-sm">
          <div className="flex items-center gap-2">
            <span>{data.service_name}</span>
            {isAdmin && (
              <ProfitBadge profit={profit} loading={loading} />
            )}
          </div>
        </TableCell>
        <TableCell>
          {isWaitingReplacement ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200">
              Esperando Reposición
            </span>
          ) : (
            <Badge variant={statusVariant(data.status)} className="text-xs uppercase">
              {statusLabel(data.status)}
            </Badge>
          )}
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {data.last_renewal ? new Date(data.last_renewal).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' }) : 'N/A'}
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {isFrozen
            ? '—'
            : data.next_renewal
            ? (() => {
                const d = new Date(data.next_renewal);
                return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
              })()
            : 'N/A'}
        </TableCell>

        <TableCell>
          <button
            type="button"
            onClick={() => onOpenReceipt?.(data.id, data.user_id, data.client_label)}
            disabled={!hasReceipt}
            title={hasReceipt ? 'Ver comprobante' : 'No hay comprobante disponible'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-emerald-400/20 bg-emerald-500/10 text-emerald-300 shadow-sm transition hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Eye className="h-4 w-4" />
          </button>
        </TableCell>

        {/* SEMÁFORO - Traffic Light */}
        <TableCell>
          <div
            className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${trafficLightColor}`}
            title={trafficLightInfo.tooltip}
          >
            <span>{trafficLightInfo.icon}</span>
            <span>{trafficLightInfo.label}</span>
            {daysRemaining !== null && (
              <span className="text-xs opacity-80">({daysRemaining}d)</span>
            )}
          </div>
        </TableCell>

        {/* VERIFICACIÓN - Admin Approval Status */}

        {/* Contraseña */}
        <TableCell>
          <PasswordViewer password={data.credential_password} />
        </TableCell>

        {/* Acciones */}
        <TableCell>
          <div className="flex gap-1 flex-wrap">
            {/* Botón Editar/Cancelar */}
            <button
              type="button"
              onClick={async () => {
                const nextState = !editing;
                if (nextState) {
                  // Opening the editor - query combo_subscription_items
                  try {
                    const { data: rows, error } = await supabase
                      .from('combo_subscription_items')
                      .select('*')
                      .eq('subscription_id', data.id)
                      .order('sort_order', { ascending: true });

                    if (error) throw error;

                    if (rows && rows.length > 0) {
                      setIsCombo(true);
                      setComboItems(rows.map((row: any) => ({
                        id: row.id,
                        service_name: row.service_name || '',
                        service_id: row.service_id || '',
                        credential_email: row.credential_email || '',
                        credential_password: row.credential_password || '',
                        profile_name: row.profile_name || '',
                        profile_pin: row.profile_pin || '',
                        status: row.status || 'active',
                      })));
                    } else {
                      setIsCombo(false);
                      setComboItems([]);
                    }
                  } catch (err: any) {
                    toast.error(err?.message || 'Error al cargar items del combo');
                  }
                } else {
                  setIsCombo(false);
                  setComboItems([]);
                }
                setEditing(nextState);
              }}
              title={editing ? 'Cancelar edición' : 'Editar credenciales'}
              className="p-1 text-primary hover:bg-primary/10 rounded transition"
            >
              {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            </button>

            {/* Botón Aprobar Pago - Solo si está pendiente */}
            {(data.status === 'pending_approval' || data.status === 'procesando_credenciales') && (
              <button
                type="button"
                onClick={handleApprovePendingPayment}
                disabled={busy === 'pay'}
                title="Aprobar pago y activar suscripción"
                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50 transition"
              >
                {busy === 'pay' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {data.last_renewal ? 'Aprobar Renovación' : 'Aprobar Pago'}
              </button>
            )}

            {/* Botón Notificar Vencimiento - Solo si quedan 3 días o menos */}
            {daysRemaining !== null && daysRemaining <= 3 && daysRemaining >= 0 && (
              <button
                type="button"
                onClick={handleNotifyExpiration}
                disabled={busy === 'notify'}
                title="Notificar al cliente sobre el vencimiento"
                className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50 transition"
              >
                {busy === 'notify' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                Notificar Vencimiento
              </button>
            )}

            {/* Botón Eliminar */}
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy === 'delete'}
              title="Eliminar suscripción"
              className="p-1 text-destructive hover:bg-destructive/10 rounded disabled:opacity-50 transition"
            >
              {busy === 'delete' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </TableCell>
      </TableRow>

      {/* Fila de edición - Credenciales */}
      {editing && (
        <TableRow className="bg-secondary/20">
          <TableCell colSpan={8} className="p-4">
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-white">
                Editar Credenciales y Fechas
              </h4>
              {isCombo ? (
                <div className="space-y-4">
                  {comboItems.map((item, idx) => (
                    <div key={item.id} className="space-y-2 p-3 border border-border/50 rounded-lg bg-background/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="text-xs font-semibold text-slate-300">
                          {item.service_name}
                        </label>
                        <select
                          value={item.status}
                          onChange={(e) => {
                            const updated = [...comboItems];
                            updated[idx] = { ...updated[idx], status: e.target.value };
                            setComboItems(updated);
                          }}
                          className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
                        >
                          <option value="active">Activo</option>
                          <option value="pending_approval">Pago Pendiente</option>
                          <option value="procesando_credenciales">Pend. Credenciales</option>
                          <option value="esperando_reposicion">Esperando Reposición</option>
                          <option value="expired">Vencido</option>
                          <option value="cancelled">Cancelado</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                        <input
                          type="email"
                          placeholder="Email/Usuario"
                          value={item.credential_email}
                          onChange={(e) => {
                            const updated = [...comboItems];
                            updated[idx] = { ...updated[idx], credential_email: e.target.value };
                            setComboItems(updated);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="password"
                          placeholder="Contraseña"
                          value={item.credential_password}
                          onChange={(e) => {
                            const updated = [...comboItems];
                            updated[idx] = { ...updated[idx], credential_password: e.target.value };
                            setComboItems(updated);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          placeholder="Nombre de perfil"
                          value={item.profile_name}
                          onChange={(e) => {
                            const updated = [...comboItems];
                            updated[idx] = { ...updated[idx], profile_name: e.target.value };
                            setComboItems(updated);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                        />
                        <input
                          type="text"
                          placeholder="PIN/Código"
                          value={item.profile_pin}
                          onChange={(e) => {
                            const updated = [...comboItems];
                            updated[idx] = { ...updated[idx], profile_pin: e.target.value };
                            setComboItems(updated);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  ))}
                  <div className="pt-2">
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      Próxima Renovación
                    </label>
                    <input
                      type="date"
                      value={form.next_renewal}
                      onChange={(e) =>
                        setForm({ ...form, next_renewal: e.target.value })
                      }
                      className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500 w-full"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="email"
                    placeholder="Email/Usuario"
                    value={form.credential_email}
                    onChange={(e) =>
                      setForm({ ...form, credential_email: e.target.value })
                    }
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="password"
                    placeholder="Contraseña"
                    value={form.credential_password}
                    onChange={(e) =>
                      setForm({ ...form, credential_password: e.target.value })
                    }
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    placeholder="Nombre de perfil"
                    value={form.profile_name}
                    onChange={(e) =>
                      setForm({ ...form, profile_name: e.target.value })
                    }
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    placeholder="ID-Externo"
                    value={form.subscription_code}
                    onChange={(e) => setForm({ ...form, subscription_code: e.target.value })}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    placeholder="PIN/Código"
                    value={form.profile_pin}
                    onChange={(e) => setForm({ ...form, profile_pin: e.target.value })}
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="date"
                    value={form.next_renewal}
                    onChange={(e) =>
                      setForm({ ...form, next_renewal: e.target.value })
                    }
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500 lg:col-span-4"
                  />
                </div>
              )}
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={busy === 'save'}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50 flex items-center gap-2 hover:bg-primary/90 transition"
                >
                  {busy === 'save' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Guardar
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-lg bg-secondary text-secondary-foreground text-sm hover:bg-secondary/80 transition"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};

export default memo(ServiceRow);
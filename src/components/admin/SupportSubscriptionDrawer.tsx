import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Eye, EyeOff, KeyRound, MessageCircle, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { formatUTCDateLong } from '@/lib/trafficLightUtils';
import { pickMessagingPhone } from '@/lib/messagingPhone';
import { openWhatsApp } from '@/lib/whatsappChooser';
import { isValidWhatsAppFormat, normalizeWhatsAppPhone } from '@/components/reseller/resellerUtils';
import { AdminDrawer, DrawerField, DrawerSection } from './AdminDrawer';
import type { SupportSubscriptionRow } from './SupportSubscriptions';

const statusLabels: Record<string, string> = {
  active: 'Activa', confirmed: 'Confirmada', pending_approval: 'Pago pendiente', procesando_credenciales: 'Credenciales pendientes',
  esperando_reposicion: 'Esperando reposición', expired: 'Vencida', cancelled: 'Cancelada', rejected: 'Rechazada',
};
const statusLabel = (status: string | null) => status ? statusLabels[status] ?? status.replace(/_/g, ' ') : 'Sin estado';
const editable = (status: string | null) => ['active', 'confirmed', 'procesando_credenciales', 'esperando_reposicion'].includes(status ?? '');

export function SupportSubscriptionDrawer({ subscription, userId, onClose }: {
  subscription: SupportSubscriptionRow;
  userId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [secret, setSecret] = useState<{ access_password: string | null; access_pin: string | null } | null>(null);
  const queryKey = ['support', userId, 'access', subscription.id];
  const access = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_subscription_access', { p_subscription_id: subscription.id });
      if (error) throw error;
      return data;
    },
    gcTime: 0,
  });
  const selected = access.data?.find((item) => item.item_id === selectedId)
    ?? access.data?.find((item) => item.status === subscription.status) ?? access.data?.[0];
  const canEdit = Boolean(selected && editable(subscription.status) && editable(selected.status));
  const contact = pickMessagingPhone({ ownerEmail: subscription.profile_email, ownerIsReseller: subscription.owner_is_reseller,
    clientPhone: subscription.client_phone, accountPhone: subscription.phone });
  const whatsapp = contact ? normalizeWhatsAppPhone(contact) : '';

  async function reveal() {
    if (!selected || revealing) return;
    if (secret) { setSecret(null); return; }
    setRevealing(true);
    try {
      const { data, error } = await supabase.rpc('support_reveal_subscription_access', {
        p_subscription_id: subscription.id, p_item_id: selected.item_id ?? undefined,
      });
      if (error) throw error;
      setSecret(data[0] ?? { access_password: null, access_pin: null });
    } catch { toast.error('No se pudieron consultar las credenciales guardadas.'); }
    finally { setRevealing(false); }
  }

  async function save(form: FormData, restock = false) {
    if (!selected || !canEdit || busy || revealing) return;
    setBusy(true);
    setSecret(null);
    try {
      const detail: Record<string, Json> = restock ? {} : Object.fromEntries([...form].map(([key, value]) => [key, String(value)]));
      if (selected.item_id) detail.item_id = selected.item_id;
      const { error } = await supabase.rpc('support_operate', {
        p_action: restock ? 'waiting_restock' : 'deliver_subscription', p_id: subscription.id, p_detail: detail,
      });
      if (error) throw error;
      await Promise.all([queryClient.invalidateQueries({ queryKey }), ...['queue', 'workspace'].map((key) =>
        queryClient.invalidateQueries({ queryKey: ['support', userId, key] }))]);
      toast.success('Cambio guardado');
      if (access.data?.length === 1) onClose();
    } catch (error) {
      toast.error(typeof error === 'object' && error && 'message' in error ? String(error.message) : 'No se pudo guardar el cambio');
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(new FormData(event.currentTarget));
  }

  return (
    <AdminDrawer open onOpenChange={(open) => { if (!open && !busy) onClose(); }} title={subscription.service_name} context={statusLabel(subscription.status)}>
      <DrawerSection title="Cliente" icon={UserRound}>
        <DrawerField label="Nombre" full>{subscription.client_label}</DrawerField>
        <DrawerField label="Correo de la cuenta" full>{subscription.profile_email || '—'}</DrawerField>
        <DrawerField label="Teléfono de la cuenta">{subscription.phone || '—'}</DrawerField>
        <DrawerField label="Teléfono de la suscripción">{subscription.client_phone || '—'}</DrawerField>
        {isValidWhatsAppFormat('+' + whatsapp) && <div className="full">
          <button type="button" className="admin-btn" onClick={() => openWhatsApp(`whatsapp://send?phone=${whatsapp}`)}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> Escribir por WhatsApp
          </button>
        </div>}
      </DrawerSection>
      <DrawerSection title="Vigencia" icon={CalendarClock}>
        <DrawerField label="Referencia" full>{subscription.subscription_code || subscription.id}</DrawerField>
        <DrawerField label="Fecha de alta">{formatUTCDateLong(subscription.created_at) || '—'}</DrawerField>
        <DrawerField label="Vencimiento">{formatUTCDateLong(subscription.next_renewal) || '—'}</DrawerField>
        <DrawerField label="Última renovación">{formatUTCDateLong(subscription.last_renewal) || '—'}</DrawerField>
        <DrawerField label="Duración">{subscription.duration_days ? `${subscription.duration_days} días` : '—'}</DrawerField>
        {subscription.renewal_requested_at && <DrawerField label="Renovación solicitada" full>{formatUTCDateLong(subscription.renewal_requested_at)}</DrawerField>}
        {subscription.requested_email && <DrawerField label="Correo indicado al comprar" full>{subscription.requested_email}</DrawerField>}
      </DrawerSection>
      <form className="space-y-3" onSubmit={submit}>
        <DrawerSection title="Datos de acceso" icon={KeyRound}>
          {access.isPending && <p role="status">Cargando accesos…</p>}
          {access.isError && <p role="alert">No se pudieron cargar los datos de acceso.</p>}
          {selected && <>
            {(access.data?.length ?? 0) > 1 && <DrawerField label={<span id="support-item-label">Servicio del combo</span>} full>
              <select aria-labelledby="support-item-label" value={selected.item_id ?? ''} disabled={busy || revealing}
                onChange={(event) => { setSelectedId(event.target.value); setSecret(null); setShowNewPassword(false); }}>
                {access.data?.map((item) => <option key={item.item_id} value={item.item_id ?? ''}>{item.service_name} · {statusLabel(item.status)}</option>)}
              </select>
            </DrawerField>}
            <DrawerField key={'email-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="support-access-email">Correo de acceso</span>} full>
              <input aria-labelledby="support-access-email" name="email" type="email" defaultValue={selected.access_email ?? ''} maxLength={320} readOnly={!canEdit} />
            </DrawerField>
            <DrawerField key={'profile-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="support-access-profile">Nombre del perfil</span>} full>
              <input aria-labelledby="support-access-profile" name="profile_name" defaultValue={selected.profile_name ?? ''} maxLength={120} readOnly={!canEdit} />
            </DrawerField>
            <DrawerField label="Contraseña guardada"><span className="break-all font-mono">{secret ? secret.access_password || '—' : selected.has_password ? '••••••••' : '—'}</span></DrawerField>
            <DrawerField label="PIN guardado"><span className="break-all font-mono">{secret ? secret.access_pin || '—' : selected.has_pin ? '••••' : '—'}</span></DrawerField>
            {(selected.has_password || selected.has_pin) && <div className="full">
              <button type="button" className="admin-btn" disabled={busy || revealing} onClick={() => void reveal()}>
                {secret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{revealing ? 'Consultando…' : secret ? 'Ocultar credenciales' : 'Mostrar credenciales guardadas'}
              </button>
            </div>}
            {canEdit && <>
              <DrawerField key={'password-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="support-new-password">Nueva contraseña</span>}>
                <div className="flex items-center gap-1">
                  <input aria-labelledby="support-new-password" name="password" type={showNewPassword ? 'text' : 'password'} maxLength={1024} autoComplete="new-password" placeholder="Vacío para conservarla" />
                  <button type="button" className="admin-btn" aria-label={showNewPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setShowNewPassword(!showNewPassword)}>
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </DrawerField>
              <DrawerField key={'pin-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="support-new-pin">Nuevo PIN</span>}>
                <input aria-labelledby="support-new-pin" name="pin" inputMode="numeric" type="password" maxLength={32} placeholder="Vacío para conservarlo" />
              </DrawerField>
            </>}
          </>}
        </DrawerSection>
        <div className="flex flex-wrap gap-2">
          {canEdit && <>
            <button type="submit" className="admin-btn primary" disabled={busy || revealing}>Guardar y entregar</button>
            <button type="button" className="admin-btn" onClick={() => void save(new FormData(), true)} disabled={busy || revealing || selected?.status === 'esperando_reposicion'}>Poner en reposición</button>
          </>}
          <button type="button" className="admin-btn" onClick={onClose} disabled={busy}>Cerrar</button>
        </div>
      </form>
    </AdminDrawer>
  );
}

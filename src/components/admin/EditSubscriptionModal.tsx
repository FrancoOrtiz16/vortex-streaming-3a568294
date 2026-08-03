import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { X, Lock, CalendarClock, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { formatUTCDate } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, planTypeToDays } from '@/lib/durationManager';
import type { ServiceRowData } from './ServiceRow';

interface EditSubscriptionModalProps {
  isOpen: boolean;
  subscription: ServiceRowData | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function EditSubscriptionModal({
  isOpen,
  subscription,
  onClose,
  onSuccess,
}: EditSubscriptionModalProps) {
  const { isAdmin } = useAuth();
  const [form, setForm] = useState({
    credential_email: '',
    credential_password: '',
    profile_name: '',
    profile_pin: '',
    next_renewal: '',
    status: 'active',
  });
  const [saving, setSaving] = useState(false);
  const [isCombo, setIsCombo] = useState(false);
  const [comboItems, setComboItems] = useState<Array<{
    id: string;
    service_name: string;
    credential_email: string;
    credential_password: string;
    profile_name: string;
    profile_pin: string;
  }>>([]);
  const [durationDays, setDurationDays] = useState<number | null>(null);
  const [planSiblings, setPlanSiblings] = useState<Array<{
    id: string;
    name: string;
    price: number;
    plan_type: string | null;
    tier_name: string | null;
  }>>([]);
  const [planAxisIsTier, setPlanAxisIsTier] = useState(false);
  const [loadingSiblings, setLoadingSiblings] = useState(false);
  const [changingPlanId, setChangingPlanId] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [clientDisplayName, setClientDisplayName] = useState<string | null>(null);
  const [reposicionStartedAt, setReposicionStartedAt] = useState<string | null>(null);
  const [credIssue, setCredIssue] = useState<null | 'rpc_error' | 'decrypt_failed'>(null);

  useEffect(() => {
    if (subscription) {
      setCredIssue(null);
      setForm({
        credential_email: '',
        credential_password: '',
        profile_name: subscription.profile_name || '',
        profile_pin: subscription.profile_pin || '',
        next_renewal: subscription.next_renewal ? formatUTCDate(subscription.next_renewal) : '',
        status: subscription.status || 'active',
      });

      supabase
        .rpc('get_subscription_credentials', { _subscription_id: subscription.id })
        .then(({ data, error }) => {
          if (error) {
            console.error('[EditSubscriptionModal] Error al descifrar credenciales:', error);
            setCredIssue('rpc_error');
            return;
          }
          const row: any = Array.isArray(data) ? data[0] : data;
          if (row) {
            if (row.decrypt_failed === true) {
              setCredIssue('decrypt_failed');
            } else {
              setCredIssue(null);
            }
            setForm((f) => ({
              ...f,
              credential_email: row.credential_email || '',
              credential_password: row.credential_password || '',
            }));
          }
        });
      
      // Fetch duration_days from database
      const fetchDuration = async () => {
        try {
          const { data, error } = await supabase
            .from('subscriptions')
            .select('duration_days')
            .eq('id', subscription.id)
            .single();
          
          if (error) {
            console.warn('Error fetching duration_days:', error);
            return;
          }
          
          if (data?.duration_days) {
            setDurationDays(data.duration_days);
          }
        } catch (err) {
          console.warn('Error fetching duration:', err);
        }
      };

      const fetchPlanSiblings = async () => {
        if (!subscription.service_id) {
          setPlanSiblings([]);
          return;
        }
        setLoadingSiblings(true);
        try {
          const { data: currentService, error: currentError } = await (supabase.from('services') as any)
            .select('group_name, account_type, tier_name, plan_type')
            .eq('id', subscription.service_id)
            .maybeSingle();

          if (currentError || !currentService?.group_name) {
            setPlanSiblings([]);
            return;
          }

          let query = (supabase.from('services') as any)
            .select('id, name, price, plan_type, tier_name')
            .eq('group_name', currentService.group_name)
            .eq('is_available', true)
            .neq('id', subscription.service_id);

          query = currentService.account_type
            ? query.eq('account_type', currentService.account_type)
            : query.is('account_type', null);

          const { data: siblings, error: siblingsError } = await query;

          if (siblingsError || !siblings) {
            setPlanSiblings([]);
            return;
          }

          const usesTiers = !!currentService.tier_name && siblings.every(s => !!s.tier_name);
          setPlanAxisIsTier(usesTiers);
          setPlanSiblings(siblings as any);
        } catch (err) {
          console.warn('[EditSubscriptionModal] Error fetching plan siblings:', err);
          setPlanSiblings([]);
        } finally {
          setLoadingSiblings(false);
        }
      };

      const fetchReposicionStart = async () => {
        try {
          const { data, error } = await supabase
            .from('subscriptions')
            .select('reposicion_started_at')
            .eq('id', subscription.id)
            .single();

          if (error) {
            console.warn('Error fetching reposicion_started_at:', error);
            return;
          }

          setReposicionStartedAt((data as any)?.reposicion_started_at ?? null);
        } catch (err) {
          console.warn('Error fetching reposicion_started_at:', err);
        }
      };

      const fetchPhone = async () => {
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select('phone, display_name')
            .eq('user_id', subscription.user_id)
            .single();

          if (error) {
            console.warn('Error fetching profile phone:', error);
            return;
          }

          if (data?.phone) {
            setPhone(data.phone);
          }

          if (data?.display_name) {
            setClientDisplayName(data.display_name);
          }
        } catch (err) {
          console.warn('Error fetching profile phone:', err);
        }
      };
      
      const fetchComboItems = async () => {
        try {
          const { data, error } = await supabase.rpc('get_combo_items_credentials', {
            _subscription_id: subscription.id,
          });

          if (error) {
            console.warn('[EditSubscriptionModal] Error fetching combo items:', error);
            setIsCombo(false);
            setComboItems([]);
            return;
          }

          if (data && data.length > 0) {
            setIsCombo(true);
            setComboItems(data.map(item => ({
              id: item.id,
              service_name: item.service_name ?? '',
              credential_email: item.credential_email ?? '',
              credential_password: item.credential_password ?? '',
              profile_name: item.profile_name ?? '',
              profile_pin: item.profile_pin ?? '',
            })));
          } else {
            setIsCombo(false);
            setComboItems([]);
          }
        } catch (err) {
          console.warn('[EditSubscriptionModal] fetchComboItems error:', err);
          setIsCombo(false);
          setComboItems([]);
        }
      };

      fetchDuration();
      fetchReposicionStart();
      fetchPhone();
      fetchComboItems();
      fetchPlanSiblings();
    } else {
      setPhone(null);
      setClientDisplayName(null);
      setReposicionStartedAt(null);
      setIsCombo(false);
      setComboItems([]);
    }
  }, [subscription]);

  const formatRenewalExpiryDate = (dateString: string | null | undefined) => {
    if (!dateString) return '';
    try {
      const date = new Date(dateString);
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  };

  const handleSave = async () => {
    const wasInReposicion = subscription?.status === 'esperando_reposicion';
    const enteringReposicion = form.status === 'esperando_reposicion' && !wasInReposicion;
    const exitingReposicion = wasInReposicion && form.status !== 'esperando_reposicion';

    let reposicionDaysToAdd = 0;
    if (exitingReposicion && reposicionStartedAt) {
      const startedAt = new Date(reposicionStartedAt);
      const now = new Date();
      const msElapsed = now.getTime() - startedAt.getTime();
      reposicionDaysToAdd = Math.max(0, Math.floor(msElapsed / (24 * 60 * 60 * 1000)));
    }

    if (isCombo && comboItems.length > 0) {
      setSaving(true);
      try {
        for (const item of comboItems) {
          const { error: profileError } = await supabase
            .from('combo_subscription_items')
            .update({
              profile_name: item.profile_name || null,
              profile_pin: item.profile_pin || null,
            })
            .eq('id', item.id);
          if (profileError) throw profileError;

          const { error: credError } = await supabase.rpc('set_combo_item_credentials', {
            _item_id: item.id,
            _credential_email: item.credential_email || null,
            _credential_password: item.credential_password || null,
          });
          if (credError) throw credError;
        }
        if (form.status === 'esperando_reposicion') {
          const { error } = await supabase
            .from('subscriptions')
            .update({
              status: form.status,
              reposicion_started_at: enteringReposicion ? new Date().toISOString() : reposicionStartedAt,
            })
            .eq('id', subscription.id);
          if (error) throw error;
        } else if (form.next_renewal) {
          const [y, m, d] = form.next_renewal.split('-').map(Number);
          const baseDate = new Date(Date.UTC(y, m - 1, d, 4, 0, 0, 0));
          if (exitingReposicion && reposicionDaysToAdd > 0) {
            baseDate.setUTCDate(baseDate.getUTCDate() + reposicionDaysToAdd);
          }
          const { error } = await supabase
            .from('subscriptions')
            .update({
              next_renewal: baseDate.toISOString(),
              status: form.status,
              reposicion_started_at: null,
            })
            .eq('id', subscription.id);
          if (error) throw error;
        }

        // Si el admin cancela la suscripción, eliminar su orden del historial
        if (form.status === 'cancelled' && subscription?.user_id && subscription?.service_name) {
          await supabase
            .from('orders')
            .delete()
            .eq('user_id', subscription.user_id)
            .ilike('product_name', `%${subscription.service_name}%`)
            .in('status', ['pending', 'completed', 'processing_credentials']);
        }

        if (exitingReposicion && reposicionDaysToAdd > 0) {
          toast.success(`✅ Suscripción reactivada. Se repusieron ${reposicionDaysToAdd} día(s) por el tiempo en pausa.`);
        } else {
          toast.success('Credenciales del combo actualizadas correctamente');
        }
        onSuccess();
      } catch (err: any) {
        toast.error(err?.message || 'Error guardando cambios');
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!subscription?.id) return;
    setSaving(true);
    try {
      const updatePayload: Record<string, any> = {
        profile_name: form.profile_name || null,
        profile_pin: form.profile_pin || null,
        status: form.status,
      };

      if (form.status === 'esperando_reposicion') {
        updatePayload.reposicion_started_at = enteringReposicion ? new Date().toISOString() : reposicionStartedAt;
      } else {
        updatePayload.reposicion_started_at = null;
        updatePayload.next_renewal = form.next_renewal
          ? (() => {
              const [y, m, d] = form.next_renewal.split('-').map(Number);
              const baseDate = new Date(Date.UTC(y, m - 1, d, 4, 0, 0, 0));
              if (exitingReposicion && reposicionDaysToAdd > 0) {
                baseDate.setUTCDate(baseDate.getUTCDate() + reposicionDaysToAdd);
              }
              return baseDate.toISOString();
            })()
          : null;
      }
      const { error } = await supabase
        .from('subscriptions')
        .update(updatePayload)
        .eq('id', subscription.id);

      if (error) throw error;

      const { error: credError } = await supabase.rpc('set_subscription_credentials', {
        _subscription_id: subscription.id,
        _credential_email: form.credential_email || null,
        _credential_password: form.credential_password || null,
      });
      if (credError) throw credError;

      // Si el admin cancela la suscripción, eliminar su orden del historial
      if (form.status === 'cancelled' && subscription?.user_id && subscription?.service_name) {
        await supabase
          .from('orders')
          .delete()
          .eq('user_id', subscription.user_id)
          .ilike('product_name', `%${subscription.service_name}%`)
          .in('status', ['pending', 'completed', 'processing_credentials']);
      }

      if (exitingReposicion && reposicionDaysToAdd > 0) {
        toast.success(`✅ Suscripción reactivada. Se repusieron ${reposicionDaysToAdd} día(s) por el tiempo en pausa.`);
      } else {
        toast.success('Suscripcion actualizada correctamente');
      }
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || 'Error guardando cambios');
    } finally {
      setSaving(false);
    }
  };

  const formatExpiryDate = (dateString: string | null | undefined) => {
    if (!dateString) return '';
    try {
      const date = new Date(dateString);
      return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
    } catch {
      return '';
    }
  };

  const normalizePhone = (rawPhone: string) => {
    const cleaned = rawPhone.replace(/[\s+\-]/g, '');
    if (cleaned.startsWith('0')) {
      return '58' + cleaned.slice(1);
    }
    return cleaned;
  };

  const handleSendCredentials = () => {
    if (isCombo && comboItems.length > 0) {
      if (!phone) { toast.error('No se encontró el teléfono del cliente'); return; }
      const cleanPhone = normalizePhone(phone);
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido'); return; }
      const expiryDate = formatExpiryDate(subscription.next_renewal);
      let message = '📦 INFORMACIÓN DE SU PEDIDO\n';
      message += '🛒 Combo: ' + subscription.service_name + '\n';
      message += '📅 Expiración: ' + expiryDate + '\n\n';
      for (const item of comboItems) {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Correo: ' + (item.credential_email || 'Pendiente') + '\n';
        message += '🔑 Contraseña: ' + (item.credential_password || 'Pendiente') + '\n';
        message += '👤 Perfil: ' + (item.profile_name || 'Pendiente') + '\n';
        message += '🔢 PIN: ' + (item.profile_pin || 'Pendiente') + '\n\n';
      }
      message += '⚠️ No compartas tus credenciales. De no cumplir se suspenderá la cuenta sin reembolso.';
      const encoded = encodeURIComponent(message);
      window.location.href = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
      return;
    }

    if (!phone) {
      toast.error('No se encontró el teléfono del cliente');
      return;
    }

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      toast.error('No se encontró un teléfono válido');
      return;
    }

    const serviceNameLower = (subscription.service_name || '').toLowerCase();
    const isFullAccount = !serviceNameLower.includes('perfil');
    const tipoServicio = isFullAccount ? 'Cuenta Completa' : 'Perfil';
    const isNetflixFullAccount = isFullAccount && serviceNameLower.includes('netflix');

    const terminosYCondiciones = isNetflixFullAccount
      ? '⚠️ La cuenta completa es únicamente para su hogar. No comparta la clave o el acceso a terceros ya que estaría incumpliendo los términos y condiciones. Si la cuenta sufre fallas o caídas por incumplir estos términos, la cuenta queda sin derecho a reembolso.'
      : '⚠️ Por favor no compartir la clave de no cumplir se le ‼️suspenderá‼️ la cuenta sin derecho a reembolso, perfil extra solo permite la reproducción de un dispositivo a la vez';

    const expiryDate = formatExpiryDate(subscription.next_renewal);
    const message =
      '\u{1F4E6} INFORMACIÓN DE SU PEDIDO🛒\n' +
      '\u{1F6D2} Servicio: ' + (subscription.service_name || '') + '\n' +
      '\u{1F4E7} Correo: ' + (form.credential_email || '') + '\n' +
      '\u{1F511} Contraseña: ' + (form.credential_password || '') + '\n' +
      '\u{1F4FA} Tipo de servicio: ' + tipoServicio + '\n' + 
      '\u{1F4C5} Fecha de expiración: ' + expiryDate + '\n' +
      '\u{1F504} Renovable: Sí\n' +
      '\u{1F464} PERFIL Asignado\n' +
      '\u{1F194} Nombre: ' + (subscription.profile_name || '') + '\n' +
      '\u{1F194} PIN: ' + (subscription.profile_pin || '') + '\n' +
      '\u{1F389} ¡GRACIAS POR TU COMPRA!\n' +
      '\u{1F4DC} Términos y Condiciones:\n' +
      '\u{1F4DC} ' + terminosYCondiciones;

    const encoded = encodeURIComponent(message);
    const whatsappUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;

    const anchor = document.createElement('a');
    anchor.href = whatsappUrl;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleCredentialChangeNotification = async () => {
    if (!subscription?.id) return;

    // For combos: build message from combo_subscription_items
    if (isCombo && comboItems.length > 0) {
      if (!phone) { toast.error('No se encontró el teléfono del cliente'); return; }
      const cleanPhone = normalizePhone(phone);
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido'); return; }
      const expiryDate = formatExpiryDate(subscription.next_renewal);
      let message = '🔐 ACTUALIZACIÓN DE CREDENCIALES\n\n';
      message += '🛒 Combo: ' + subscription.service_name + '\n';
      message += '📅 Expiración: ' + expiryDate + '\n\n';
      for (const item of comboItems) {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Correo: ' + (item.credential_email || 'Pendiente') + '\n';
        message += '🔑 Contraseña: ' + (item.credential_password || 'Pendiente') + '\n';
        message += '👤 Perfil: ' + (item.profile_name || 'Pendiente') + '\n';
        message += '🔢 PIN: ' + (item.profile_pin || 'Pendiente') + '\n\n';
      }
      message += '⚠️ No compartas tus credenciales. De no cumplir se suspenderá la cuenta sin reembolso.';
      const encoded = encodeURIComponent(message);
      const anchor = document.createElement('a');
      anchor.href = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }

    try {
      const { data: credentialChangeData, error: credentialError } = await supabase
        .rpc('get_latest_credential_change', { _subscription_id: subscription.id });

      if (credentialError) throw credentialError;
      const credentialChange = Array.isArray(credentialChangeData) ? credentialChangeData[0] : credentialChangeData;
      if (!credentialChange) {
        toast.error('No se encontró un registro de cambios de credenciales');
        return;
      }

      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('phone')
        .eq('user_id', subscription.user_id)
        .single();

      if (profileError) throw profileError;
      if (!profileData?.phone) {
        toast.error('No se encontró el teléfono del cliente');
        return;
      }

      const cleanPhone = normalizePhone(profileData.phone);
      if (!cleanPhone) {
        toast.error('No se encontró un teléfono válido');
        return;
      }

      const expiryDate = formatExpiryDate(subscription.next_renewal);
      const oldEmail = credentialChange.old_email || '';
      const newEmail = credentialChange.new_email || '';
      const credentialEmail = newEmail || form.credential_email || oldEmail;
      const password = credentialChange.new_password || '';

      let message =
        '\u{1F512} NUEVAS CREDENCIALES \u{1F512}\n\n' +
        'Hola estimado(a), le informamos que las credenciales de su servicio ' +
        (subscription.service_name || '') + ' han sido actualizadas.\n';

      if (oldEmail && newEmail && oldEmail !== newEmail) {
        message +=
          '\u{1F4E7} Correo Viejo: ' + oldEmail + '\n' +
          '\u{1F4E7} Correo Nuevo: ' + newEmail + '\n';
      } else {
        message += '\u{1F4E7} Correo: ' + credentialEmail + '\n';
      }

      message +=
        '\u{1F511} Nueva contraseña: ' + password + '\n' +
        '\u26A0\uFE0F IMPORTANTE: Su nombre de perfil y su PIN siguen siendo los mismos.\n' +
        '\u{1F5A4} INFORMACIÓN DEL PERFIL\n' +
        '\u{1F464} Perfil: ' + (subscription.profile_name || '') + '\n' +
        '\u{1F522} PIN: ' + (subscription.profile_pin || '') + '\n\n' +
        '\u{1F4C5} Fecha de expiración: ' + expiryDate + '.\n\n' +
        '\u{1F504} Para seguir disfrutando de su servicio, renueve antes de la fecha de expiración contactando a su proveedor.\n' +
        '\u2705 ¡Gracias por su comprensión!';

      const encoded = encodeURIComponent(message);
      const whatsappUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
      const anchor = document.createElement('a');
      anchor.href = whatsappUrl;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err: any) {
      toast.error(err?.message || 'Error enviando notificación de cambio de credenciales');
    }
  };

  const handleNotifyCancellation = () => {
    if (!phone) {
      toast.error('No se encontró el teléfono del cliente');
      return;
    }

    const cleanPhone = phone.replace(/[\s()+-.]/g, '');
    let message = '';

    if (isCombo && comboItems.length > 0) {
      message = '🚫 SERVICIO CANCELADO 🚫\n' +
        'Hola ' + (clientDisplayName || subscription.client_label || '') + ',\n' +
        'Su combo ' + (subscription.service_name || '').toUpperCase() + '\n' +
        'ha sido cortado por expiración.\n\n';
      comboItems.forEach((item) => {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Cuenta: ' + (item.credential_email || '-') + '\n\n';
      });
      message += 'Para renovar, póngase en contacto con su proveedor.';
    } else {
      message = '🚫 SERVICIO CANCELADO 🚫\n' +
        'Hola ' + (subscription.profile_name || '') + ',\n' +
        'Su servicio de ' + (subscription.service_name || '').toUpperCase() + '\n' +
        'ha sido cortado por expiración.\n' +
        '📧 Cuenta: ' + (form.credential_email || '') + '\n' +
        'Para renovar, póngase en contacto con su proveedor.';
    }

    const encoded = encodeURIComponent(message);
    const nativeUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;

    window.location.href = nativeUrl;
  };

  const handleNotifyRenewal = () => {
    if (!subscription) return;

    // For combos: include all services in renewal message
    if (isCombo && comboItems.length > 0) {
      if (!phone) { toast.error('No se encontró el teléfono del cliente'); return; }
      const cleanPhone = normalizePhone(phone);
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido'); return; }
      const clientName = clientDisplayName || subscription.client_label || 'Cliente';
      const durationLabel = getDurationLabel(durationDays) || 'N/A';
      const expiryDate = formatRenewalExpiryDate(subscription.next_renewal) || 'N/A';
      let message = '♻️ ¡RENOVACIÓN EXITOSA! ♻️\n\n';
      message += 'Hola ' + clientName + ', tu renovación se ha procesado correctamente.\n\n';
      message += '📌 DETALLE DEL COMBO:\n';
      message += '🎥 Combo: ' + (subscription.service_name || '') + '\n';
      message += '📅 Tiempo: ' + durationLabel + '\n';
      message += '📆 Nueva Exp: ' + expiryDate + '\n\n';
      for (const item of comboItems) {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Correo: ' + (item.credential_email || '') + '\n';
        message += '🔑 Contraseña: ' + (item.credential_password || '') + '\n\n';
      }
      message += '✨ ¡Gracias por tu preferencia!';
      const encoded = encodeURIComponent(message);
      const anchor = document.createElement('a');
      anchor.href = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }

    if (!phone) {
      toast.error('No se encontró el teléfono del cliente');
      return;
    }

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      toast.error('No se encontró un teléfono válido');
      return;
    }

    const clientName = clientDisplayName || subscription.profile_display_name || subscription.client_label || subscription.user_id || 'Cliente';
    const durationLabel = getDurationLabel(durationDays) || 'N/A';
    const expiryDate = formatRenewalExpiryDate(subscription.next_renewal) || 'N/A';

    const message = `♻️ ¡RENOVACIÓN EXITOSA! ♻️

  Hola ${clientName}, tu renovación se ha procesado correctamente.

  📌 DETALLE DEL SERVICIO:
  🎥 Servicio: ${subscription.service_name || ''}
  📧 Correo: ${form.credential_email || ''}
  📅 Tiempo: ${durationLabel}
  📆 Nueva Exp: ${expiryDate}

  ✨ ¡Gracias por tu preferencia!`;

    const encoded = encodeURIComponent(message);
    const whatsappUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
    const anchor = document.createElement('a');
    anchor.href = whatsappUrl;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleChangePlan = async (newServiceId: string, newServiceName: string) => {
    if (!subscription?.id) return;
    setChangingPlanId(newServiceId);
    try {
      const { error } = await supabase
        .from('subscriptions')
        .update({
          service_id: newServiceId,
          service_name: newServiceName,
        })
        .eq('id', subscription.id);

      if (error) throw error;

      toast.success(`Plan actualizado a "${newServiceName}". La fecha de vencimiento no cambió.`);
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || 'Error cambiando el plan');
    } finally {
      setChangingPlanId(null);
    }
  };

  const handleAutoCalculate = async () => {
    if (!subscription?.service_id) {
      toast.error('Esta suscripción no tiene un servicio vinculado; no se puede autocalcular.');
      return;
    }
    const { data: service, error } = await supabase
      .from('services')
      .select('plan_type')
      .eq('id', subscription.service_id)
      .maybeSingle();
    if (error || !service) {
      toast.error('No se pudo obtener el plan del servicio.');
      return;
    }
    const durationDays = planTypeToDays((service as any).plan_type);
    const isFirstApproval = !subscription.last_renewal;
    const currentExpiry = subscription.next_renewal ? new Date(subscription.next_renewal) : null;
    const nextRenewal = calculateNextRenewal({ isFirstApproval, currentExpiry, durationDays });
    setForm((f) => ({ ...f, next_renewal: formatUTCDate(nextRenewal) }));
    toast.success('Fecha recalculada según el plan (' + durationDays + ' días)');
  };

  if (!isOpen || !subscription) return null;

  const getDurationLabel = (days: number | null): string => {
    if (!days) return '';
    switch (days) {
      case 15:
        return '15 Días';
      case 30:
        return '1 Mes';
      case 90:
        return '3 Meses';
      case 180:
        return '6 Meses';
      case 365:
        return '1 Año';
      default:
        return `${days} Días`;
    }
  };

  const durationLabel = getDurationLabel(durationDays);
  const inputClass = "w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary transition";
  const labelClass = "text-xs text-slate-400 mb-1 block";

  const credIssueNotice = credIssue ? (
    <div className="col-span-2 rounded-xl border border-red-500/40 bg-red-500/10 p-4">
      <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-red-300">
        <AlertTriangle className="w-3.5 h-3.5" /> Credenciales no legibles
      </p>
      <p className="mt-2 text-xs leading-relaxed text-red-100/90">
        {credIssue === 'rpc_error'
          ? 'No se pudieron consultar las credenciales guardadas de esta suscripción (fallo de conexión o de permisos al leer los datos cifrados).'
          : 'Las credenciales guardadas de esta suscripción no se pudieron descifrar por un problema técnico reciente con la llave de cifrado.'}
        {' '}Por eso los campos de correo y contraseña de abajo aparecen vacíos.
      </p>
      <p className="mt-2 text-xs leading-relaxed text-red-100/90">
        Si conocés el correo y la contraseña reales de esta cuenta (por WhatsApp con el cliente o por tus propios registros),
        escribilos aquí abajo y guardá para restaurar el acceso normal de esta suscripción.
      </p>
    </div>
  ) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl border border-white/10 bg-[#030712] shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <p className="text-sm font-semibold text-white">Editar Suscripcion</p>
            {isAdmin && durationLabel ? (
              <p className="text-xs text-slate-400">{subscription.service_name} — {durationLabel}</p>
            ) : (
              <p className="text-xs text-slate-400">{subscription.service_name} — {subscription.client_label || subscription.user_id}</p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10 transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-2 gap-4 max-[480px]:grid-cols-1">
            {isCombo ? (
              <>
                {credIssueNotice}
                {comboItems.map((item, idx) => (
                  <div key={item.id} className="col-span-2 rounded-xl p-4" style={{ background: 'linear-gradient(135deg, #332411, #3d2b12)', border: '1px solid #F59E0B' }}>
                    <p className="text-[10.5px] uppercase tracking-wider font-semibold mb-3 flex items-center gap-1.5" style={{ color: '#f0c37a' }}>
                      <Lock className="w-3 h-3" /> Credenciales
                    </p>
                    <div className="space-y-3">
                      <p className="text-xs font-semibold text-primary uppercase tracking-widest">
                        {item.service_name}
                      </p>
                      <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                        <div>
                          <label className={labelClass}>Email de acceso</label>
                          <input className={inputClass} placeholder="email@servicio.com"
                            value={item.credential_email}
                            onChange={e => setComboItems(prev => prev.map((ci, i) =>
                              i === idx ? { ...ci, credential_email: e.target.value } : ci))} />
                        </div>
                        <div>
                          <label className={labelClass}>Contraseña</label>
                          <input className={inputClass} placeholder="••••••••"
                            value={item.credential_password}
                            onChange={e => setComboItems(prev => prev.map((ci, i) =>
                              i === idx ? { ...ci, credential_password: e.target.value } : ci))} />
                        </div>
                        <div>
                          <label className={labelClass}>Nombre del perfil</label>
                          <input className={inputClass} placeholder="Perfil 1"
                            value={item.profile_name}
                            onChange={e => setComboItems(prev => prev.map((ci, i) =>
                              i === idx ? { ...ci, profile_name: e.target.value } : ci))} />
                        </div>
                        <div>
                          <label className={labelClass}>PIN del perfil</label>
                          <input className={inputClass} placeholder="1234"
                            value={item.profile_pin}
                            onChange={e => setComboItems(prev => prev.map((ci, i) =>
                              i === idx ? { ...ci, profile_pin: e.target.value } : ci))} />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
                <div className="col-span-2 rounded-xl p-4" style={{ background: 'linear-gradient(135deg, #0f1f3a, #14284a)', border: '1px solid #3B82F6' }}>
                  <p className="text-[10.5px] uppercase tracking-wider font-semibold mb-3 flex items-center gap-1.5" style={{ color: '#7cb3ff' }}>
                    <CalendarClock className="w-3 h-3" /> Vigencia y estado
                  </p>
                  <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                    <div>
                      <label className={labelClass}>Proxima renovacion</label>
                      {(form.status === 'pending_approval' || form.status === 'procesando_credenciales') ? (
                        <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                          Se calculará automáticamente al aprobar el pago
                        </div>
                      ) : form.status === 'esperando_reposicion' ? (
                        <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200">
                          ⏸ Esperando Reposición · fecha de vencimiento en pausa
                        </div>
                      ) : (
                        <div className="flex gap-2 min-w-0">
                          <input type="date" className={`${inputClass} flex-1 min-w-0`} value={form.next_renewal}
                            onChange={e => setForm(f => ({...f, next_renewal: e.target.value}))} />
                          <button type="button" onClick={handleAutoCalculate}
                            className="shrink-0 px-2.5 py-2 rounded-xl bg-primary/15 border border-primary/30 text-[10px] text-primary hover:bg-primary/25 transition whitespace-nowrap">
                            Recalcular
                          </button>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Estado</label>
                      <select className={inputClass} value={form.status}
                        onChange={e => setForm(f => ({...f, status: e.target.value}))}>
                        <option value="active">Activo</option>
                        <option value="pending_approval">Pago Pendiente</option>
                        <option value="procesando_credenciales">Procesando</option>
                        <option value="esperando_reposicion">Esperando Reposición</option>
                        <option value="expired">Expirado</option>
                        <option value="cancelled">Cancelado</option>
                      </select>
                      {form.status === 'esperando_reposicion' && (
                        <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200">
                          ⏸ Esperando Reposición
                        </span>
                      )}
                      {form.status === 'cancelled' && (
                        <button
                          type="button"
                          onClick={handleNotifyCancellation}
                          className="mt-3 w-full rounded-2xl bg-green-500/10 border border-green-500/20 px-4 py-2 text-sm font-semibold text-green-100 hover:bg-green-500/15 transition"
                        >
                          📲 Notificar cancelación al cliente
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {credIssueNotice}
                <div className="col-span-2 rounded-xl p-4" style={{ background: 'linear-gradient(135deg, #332411, #3d2b12)', border: '1px solid #F59E0B' }}>
                  <p className="text-[10.5px] uppercase tracking-wider font-semibold mb-3 flex items-center gap-1.5" style={{ color: '#f0c37a' }}>
                    <Lock className="w-3 h-3" /> Credenciales
                  </p>
                  <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                    <div>
                      <label className={labelClass}>Email de acceso</label>
                      <input className={inputClass} value={form.credential_email} onChange={e => setForm(f => ({...f, credential_email: e.target.value}))} placeholder="email@servicio.com" />
                    </div>
                    <div>
                      <label className={labelClass}>Contrasena</label>
                      <input className={inputClass} value={form.credential_password} onChange={e => setForm(f => ({...f, credential_password: e.target.value}))} placeholder="••••••••" />
                    </div>
                    {isAdmin && (
                      <div>
                        <label className={labelClass}>ID del servicio</label>
                          <div className="flex items-center gap-2">
                            <input
                                    className={inputClass}
                                            value={`VORTEX-${subscription.id.slice(0, 8).toUpperCase()}`}
                                                    readOnly
                                                            disabled
                                                                  />
                                                                        <button
                                                                                type="button"
                                                                                        onClick={() => {
                                                                                                      navigator.clipboard.writeText(`VORTEX-${subscription.id.slice(0, 8).toUpperCase()}`);
                                                                                                                toast.success('ID copiado');
                                                                                        }}
                                                                                                className="shrink-0 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:bg-white/10 transition"
                                                                                              >
                                                                                                          Copiar
                                                                                                                </button>
                                                                                                                        </div>
                                                                                                                          </div>
                    )}
                    <div>
                      <label className={labelClass}>Nombre del perfil</label>
                      <input className={inputClass} value={form.profile_name} onChange={e => setForm(f => ({...f, profile_name: e.target.value}))} placeholder="Perfil 1" />
                    </div>
                    <div>
                      <label className={labelClass}>PIN del perfil</label>
                      <input className={inputClass} value={form.profile_pin} onChange={e => setForm(f => ({...f, profile_pin: e.target.value}))} placeholder="1234" />
                    </div>
                    {!loadingSiblings && planSiblings.length > 0 && (
                      <div>
                        <label className={labelClass}>
                          {planAxisIsTier ? 'Nivel del plan' : 'Duración del plan'}
                        </label>
                        <select
                          className={inputClass}
                          value=""
                          disabled={changingPlanId !== null}
                          onChange={(e) => {
                            const chosen = planSiblings.find(s => s.id === e.target.value);
                            if (chosen) handleChangePlan(chosen.id, chosen.name);
                          }}
                        >
                          <option value="" disabled>
                            {changingPlanId ? 'Aplicando...' : 'Cambiar a otro plan...'}
                          </option>
                          {planSiblings.map((s) => (
                            <option key={s.id} value={s.id}>
                              {(planAxisIsTier ? s.tier_name : s.plan_type)} — ${Number(s.price).toFixed(2)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
                <div className="col-span-2 rounded-xl p-4" style={{ background: 'linear-gradient(135deg, #0f1f3a, #14284a)', border: '1px solid #3B82F6' }}>
                  <p className="text-[10.5px] uppercase tracking-wider font-semibold mb-3 flex items-center gap-1.5" style={{ color: '#7cb3ff' }}>
                    <CalendarClock className="w-3 h-3" /> Vigencia y estado
                  </p>
                  <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                    <div>
                      <label className={labelClass}>Proxima renovacion</label>
                      {(form.status === 'pending_approval' || form.status === 'procesando_credenciales') ? (
                        <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                          Se calculará automáticamente al aprobar el pago
                        </div>
                      ) : form.status === 'esperando_reposicion' ? (
                        <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200">
                          ⏸ Esperando Reposición · fecha de vencimiento en pausa
                        </div>
                      ) : (
                        <div className="flex gap-2 min-w-0">
                          <input type="date" className={`${inputClass} flex-1 min-w-0`} value={form.next_renewal} onChange={e => setForm(f => ({...f, next_renewal: e.target.value}))} />
                          <button type="button" onClick={handleAutoCalculate}
                            className="shrink-0 px-2.5 py-2 rounded-xl bg-primary/15 border border-primary/30 text-[10px] text-primary hover:bg-primary/25 transition whitespace-nowrap">
                            Recalcular
                          </button>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>Estado</label>
                      <select className={inputClass} value={form.status} onChange={e => setForm(f => ({...f, status: e.target.value}))}>
                        <option value="active">Activo</option>
                        <option value="pending_approval">Pago Pendiente</option>
                        <option value="procesando_credenciales">Procesando</option>
                        <option value="esperando_reposicion">Esperando Reposición</option>
                        <option value="expired">Expirado</option>
                        <option value="cancelled">Cancelado</option>
                      </select>
                      {form.status === 'esperando_reposicion' && (
                        <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200">
                          ⏸ Esperando Reposición
                        </span>
                      )}
                      {form.status === 'cancelled' && (
                        <button
                          type="button"
                          onClick={handleNotifyCancellation}
                          className="mt-3 w-full rounded-2xl bg-green-500/10 border border-green-500/20 px-4 py-2 text-sm font-semibold text-green-100 hover:bg-green-500/15 transition"
                        >
                          📲 Notificar cancelación al cliente
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>



          <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-3">Notificaciones WhatsApp</p>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={handleSendCredentials} className="w-full flex items-center justify-between gap-4 rounded-xl border-[0.5px] border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-left transition hover:bg-emerald-500/15">
                <div className="flex items-center gap-3">
                  <span className="text-xl">📦</span>
                  <div>
                    <p className="text-sm font-semibold text-white">Enviar credenciales</p>
                    <p className="text-xs text-slate-400">Envía los datos de acceso al cliente</p>
                  </div>
                </div>
                <span className="ti-brand-whatsapp text-lg text-emerald-300" aria-hidden="true" />
              </button>

              <button type="button" onClick={handleCredentialChangeNotification} className="w-full flex items-center justify-between gap-4 rounded-xl border-[0.5px] border-amber-400/30 bg-amber-500/10 px-4 py-3 text-left transition hover:bg-amber-500/15">
                <div className="flex items-center gap-3">
                  <span className="text-xl">🔐</span>
                  <div>
                    <p className="text-sm font-semibold text-white">Cambio de credenciales</p>
                    <p className="text-xs text-slate-400">Notifica correo/contraseña actualizada</p>
                  </div>
                </div>
                <span className="ti-brand-whatsapp text-lg text-amber-300" aria-hidden="true" />
              </button>

              <button type="button" onClick={handleNotifyRenewal} className="w-full flex items-center justify-between gap-4 rounded-xl border-[0.5px] border-sky-400/30 bg-sky-500/10 px-4 py-3 text-left transition hover:bg-sky-500/15">
                <div className="flex items-center gap-3">
                  <span className="text-xl">♻️</span>
                  <div>
                    <p className="text-sm font-semibold text-white">Notificar renovación</p>
                    <p className="text-xs text-slate-400">Confirma renovación exitosa al cliente</p>
                  </div>
                </div>
                <span className="ti-brand-whatsapp text-lg text-sky-300" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2">
            <button type="button" onClick={onClose} className="w-full px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-slate-300 hover:bg-white/10 transition">
              Cancelar
            </button>
            <button type="button" onClick={handleSave} disabled={saving} className="w-full px-4 py-2 rounded-xl text-white text-sm font-semibold disabled:opacity-50 transition" style={{ background: 'linear-gradient(135deg, #3B82F6, #1a5fd6)' }}>
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

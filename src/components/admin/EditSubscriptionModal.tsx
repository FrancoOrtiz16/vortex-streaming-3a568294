import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Lock, CalendarClock, Send, AlertTriangle, Loader2, Copy, Eye, EyeOff, RotateCw, Layers } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { formatUTCDate, formatUTCDateLong, getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { getServiceStyles } from '@/lib/serviceStyles';
import { defaultServiceTerms } from '@/lib/serviceTerms';
import ServiceLogo from '@/components/shop/ServiceLogo';
import { calculateNextRenewal, planTypeToDays } from '@/lib/durationManager';
import type { ServiceRowData } from '@/types/serviceRowData';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import { useServices } from '@/hooks/useServices';
import { pickMessagingPhone, CLIENT_PHONE_OWNER_EMAIL } from '@/lib/messagingPhone';
import { isUserReseller } from '@/lib/userRoles';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { isValidWhatsAppFormat, normalizeWhatsAppPhone } from '@/components/reseller/resellerUtils';
import { openWhatsApp } from '@/lib/whatsappChooser';

interface EditSubscriptionModalProps {
  isOpen: boolean;
  subscription: ServiceRowData | null;
  onClose: () => void;
  onSuccess: () => void;
}

type ComboItemForm = {
  id: string;
  service_name: string;
  credential_email: string;
  credential_password: string;
  profile_name: string;
  profile_pin: string;
  status: string;
};

/** Ítems del combo cuyo correo, contraseña, perfil o PIN difieren de cómo estaban al abrir el formulario. */
function getChangedComboItemIds(current: ComboItemForm[], original: ComboItemForm[]): string[] {
  const originalById = new Map(original.map((item) => [item.id, item]));
  return current
    .filter((item) => {
      const before = originalById.get(item.id);
      if (!before) return false;
      return (
        item.credential_email.trim() !== before.credential_email.trim() ||
        item.credential_password.trim() !== before.credential_password.trim() ||
        item.profile_name.trim() !== before.profile_name.trim() ||
        item.profile_pin.trim() !== before.profile_pin.trim()
      );
    })
    .map((item) => item.id);
}

// Estados de una suscripción: los tres primeros son los de todos los días y se
// muestran siempre; el resto aparece con "Más estados".
const STATUS_OPTIONS: Array<{ value: string; label: string; on: string }> = [
  { value: 'active', label: 'Activo', on: 'border-emerald-400/45 bg-emerald-400/[0.1] text-emerald-400' },
  { value: 'pending_approval', label: 'Pago pendiente', on: 'border-amber-400/45 bg-amber-400/[0.1] text-amber-300' },
  { value: 'procesando_credenciales', label: 'Procesando', on: 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]' },
  { value: 'esperando_reposicion', label: 'Reposición', on: 'border-amber-400/45 bg-amber-400/[0.1] text-amber-300' },
  { value: 'expired', label: 'Expirado', on: 'border-red-400/45 bg-red-400/[0.1] text-red-300' },
  { value: 'cancelled', label: 'Cancelado', on: 'border-red-400/45 bg-red-400/[0.1] text-red-300' },
];
const MAIN_STATUSES = ['active', 'pending_approval', 'procesando_credenciales'];
const STATUS_DOT: Record<string, string> = {
  active: 'text-emerald-400 border-emerald-400/30 bg-emerald-400/[0.07]',
  pending_approval: 'text-amber-300 border-amber-400/30 bg-amber-400/[0.07]',
  procesando_credenciales: 'text-[#5aaeff] border-[#1a8cff]/30 bg-[#1a8cff]/[0.07]',
  esperando_reposicion: 'text-amber-300 border-amber-400/30 bg-amber-400/[0.07]',
  expired: 'text-red-300 border-red-400/30 bg-red-400/[0.07]',
  cancelled: 'text-red-300 border-red-400/30 bg-red-400/[0.07]',
};

export function EditSubscriptionModal({
  isOpen,
  subscription,
  onClose,
  onSuccess,
}: EditSubscriptionModalProps) {
  const { isAdmin } = useAuth();
  // Feature en pruebas: el campo de teléfono propio de la suscripción
  // (client_phone) solo se muestra cuando la suscripción que se está
  // editando pertenece a esta cuenta (la "usuario especializado" para
  // cargar clientes sin registro) — no depende de quién esté logueado
  // como admin, sino de a qué cuenta pertenece la suscripción.
  const canEditClientPhone = (subscription?.profile_email ?? '').trim().toLowerCase() === CLIENT_PHONE_OWNER_EMAIL;
  const { services: catalogServices } = useServices({ includeUnavailable: true });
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
  // Mientras esto es true, no se sabe todavía si es un combo o una
  // suscripción normal: se oculta el formulario de credenciales para no
  // pintar primero la vista equivocada mientras get_combo_items_credentials
  // sigue en vuelo (antes se veía siempre la vista normal por un instante,
  // incluso para combos).
  const [comboLoading, setComboLoading] = useState(false);
  const [comboItems, setComboItems] = useState<ComboItemForm[]>([]);
  // Cómo estaban los ítems del combo al abrir el formulario, para saber
  // cuáles cambió el admin (ver getChangedComboItemIds).
  const [originalComboItems, setOriginalComboItems] = useState<ComboItemForm[]>([]);
  // Último cambio de credenciales registrado por ítem (columna
  // combo_subscription_items.credentials_changed_at). Sirve para que el
  // aviso de "Cambio de credenciales" incluya solo el servicio que cambió
  // aunque el admin lo mande después de guardar y volver a abrir.
  const [comboChangedAtById, setComboChangedAtById] = useState<Record<string, string | null>>({});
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
  // La cuenta dueña de la suscripción es un reseller: en ese caso siempre
  // se le escribe a su propio teléfono, nunca al de su cliente final.
  const [ownerIsReseller, setOwnerIsReseller] = useState(false);
  // Teléfono propio de esta suscripción (subscriptions.client_phone) — igual
  // que en el dashboard de resellers, independiente del teléfono de la
  // cuenta (`profiles.phone`, arriba). Existe para clientes que compran sin
  // estar registrados en la web: se cargan bajo una cuenta genérica y este
  // campo es el que identifica y contacta al cliente real.
  const [clientPhone, setClientPhone] = useState('');
  const [clientDisplayName, setClientDisplayName] = useState<string | null>(null);
  const [reposicionStartedAt, setReposicionStartedAt] = useState<string | null>(null);
  const [credIssue, setCredIssue] = useState<null | 'rpc_error' | 'decrypt_failed'>(null);
  // Contraseña que el cliente pidió usar (requires_password), descifrada
  // server-side vía get_subscription_requested_password — nunca se guarda
  // en texto plano ni se selecciona directo de `subscriptions`.
  const [requestedPasswordDecrypted, setRequestedPasswordDecrypted] = useState<string | null>(null);
  // Vista del panel: contraseña visible, estados extra, pestaña del combo y
  // edición del teléfono de aviso.
  const [showPassword, setShowPassword] = useState(false);
  const [moreStatuses, setMoreStatuses] = useState(false);
  const [comboTab, setComboTab] = useState(0);
  const [editPhone, setEditPhone] = useState(false);
  const [providerAccountsPool, setProviderAccountsPool] = useState<Array<{
    id: string;
    service_name: string;
    credential_email: string;
    credential_password: string;
    profiles_available: number;
    force_available: boolean;
    extra_profile_target_service: string | null;
    extra_profile_email_1: string | null;
    extra_profile_email_2: string | null;
  }>>([]);
  const [providerCatalog, setProviderCatalog] = useState<Array<{
    name: string;
    product_name: string;
    service_id: string | null;
    cost_per_account: number;
    contact_phone: string | null;
  }>>([]);

  useEffect(() => {
    if (subscription) {
      setCredIssue(null);
      setComboLoading(true);
      setIsCombo(false);
      setComboItems([]);
      setOriginalComboItems([]);
      setComboChangedAtById({});
      setForm({
        credential_email: subscription.requested_email?.trim() || '',
        credential_password: '',
        profile_name: subscription.profile_name || '',
        profile_pin: subscription.profile_pin || '',
        next_renewal: subscription.next_renewal ? formatUTCDate(subscription.next_renewal) : '',
        status: subscription.status || 'active',
      });

      setRequestedPasswordDecrypted(null);
      setShowPassword(false);
      setMoreStatuses(false);
      setComboTab(0);
      setEditPhone(false);
      supabase
        .rpc('get_subscription_requested_password', { _subscription_id: subscription.id })
        .then(({ data, error }) => {
          if (error) {
            console.error('[EditSubscriptionModal] Error al descifrar la contraseña pedida por el cliente:', error);
            return;
          }
          const requested = (data as string | null) ?? null;
          setRequestedPasswordDecrypted(requested);
          if (requested) {
            setForm((f) => (f.credential_password ? f : { ...f, credential_password: requested }));
          }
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
              // Sin credenciales todavía: se usa lo que pidió el cliente
              // (requires_email / requires_password del servicio).
              credential_email: row.credential_email || subscription.requested_email?.trim() || '',
              credential_password: row.credential_password || f.credential_password || '',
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
            if (subscription.status === 'esperando_reposicion') {
              toast.error('No se pudo verificar desde cuándo está en pausa esta suscripción; si la reactivás ahora, no se repondrán días automáticamente.');
            }
            return;
          }

          setReposicionStartedAt((data as any)?.reposicion_started_at ?? null);
        } catch (err) {
          console.warn('Error fetching reposicion_started_at:', err);
          if (subscription.status === 'esperando_reposicion') {
            toast.error('No se pudo verificar desde cuándo está en pausa esta suscripción; si la reactivás ahora, no se repondrán días automáticamente.');
          }
        }
      };

      const fetchPhone = async () => {
        try {
          void isUserReseller(subscription.user_id).then(setOwnerIsReseller);

          const { data, error } = await supabase
            .from('profiles')
            .select('phone, profile_phone, display_name')
            .eq('user_id', subscription.user_id)
            .single();

          if (error) {
            console.warn('Error fetching profile phone:', error);
            return;
          }

          if (data?.phone || data?.profile_phone) {
            setPhone(data.phone || data.profile_phone);
          }

          if (data?.display_name) {
            setClientDisplayName(data.display_name);
          }
        } catch (err) {
          console.warn('Error fetching profile phone:', err);
        }
      };
      
      const fetchClientPhone = async () => {
        try {
          const { data, error } = await supabase
            .from('subscriptions')
            .select('client_phone')
            .eq('id', subscription.id)
            .single();

          if (error) {
            console.warn('Error fetching client_phone:', error);
            return;
          }

          setClientPhone(data?.client_phone || '');
        } catch (err) {
          console.warn('Error fetching client_phone:', err);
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

            // get_combo_items_credentials no trae status (RPC vieja, sin
            // tocar); se completa con un select liviano aparte sobre la
            // columna sin cifrar, mergeado por id.
            const statusById: Record<string, string> = {};
            try {
              const { data: statusRows } = await supabase
                .from('combo_subscription_items')
                .select('id, status')
                .eq('subscription_id', subscription.id);
              (statusRows || []).forEach((row: { id: string; status: string | null }) => {
                statusById[row.id] = row.status || 'active';
              });
            } catch (err) {
              console.warn('[EditSubscriptionModal] Error fetching combo item status:', err);
            }

            const loadedItems: ComboItemForm[] = data.map(item => ({
              id: item.id,
              service_name: item.service_name ?? '',
              credential_email: item.credential_email ?? '',
              credential_password: item.credential_password ?? '',
              profile_name: item.profile_name ?? '',
              profile_pin: item.profile_pin ?? '',
              status: statusById[item.id] || 'active',
            }));
            setComboItems(loadedItems);
            setOriginalComboItems(loadedItems);

            // Select aparte y tolerante: si la columna todavía no existe en
            // la base (migración 20261004010000 sin correr), el resto del
            // formulario sigue funcionando y el aviso cae al comportamiento
            // anterior (todos los servicios del combo).
            const { data: changedRows, error: changedError } = await supabase
              .from('combo_subscription_items')
              .select('id, credentials_changed_at' as 'id')
              .eq('subscription_id', subscription.id);
            if (changedError) {
              console.warn('[EditSubscriptionModal] credentials_changed_at no disponible:', changedError.message);
            } else {
              const changedAtById: Record<string, string | null> = {};
              ((changedRows || []) as unknown as Array<{ id: string; credentials_changed_at: string | null }>).forEach((row) => {
                changedAtById[row.id] = row.credentials_changed_at;
              });
              setComboChangedAtById(changedAtById);
            }
          } else {
            setIsCombo(false);
            setComboItems([]);
          }
        } catch (err) {
          console.warn('[EditSubscriptionModal] fetchComboItems error:', err);
          setIsCombo(false);
          setComboItems([]);
        } finally {
          setComboLoading(false);
        }
      };

      const fetchProviderAccountsPool = async () => {
        try {
          const [stockRes, decryptedRes] = await Promise.all([
            supabase.rpc('get_provider_stock'),
            supabase.rpc('get_provider_accounts_decrypted'),
          ]);
          if (stockRes.error || decryptedRes.error) {
            console.warn('[EditSubscriptionModal] Error fetching provider accounts pool:', stockRes.error || decryptedRes.error);
            setProviderAccountsPool([]);
            return;
          }
          const stockById = new Map((stockRes.data ?? []).map((s: any) => [s.id, s]));
          const merged = (decryptedRes.data ?? [])
            .filter((acc: any) => acc.is_active)
            .map((acc: any) => {
              const stock: any = stockById.get(acc.id);
              return {
                id: acc.id as string,
                service_name: acc.service_name as string,
                credential_email: (acc.credential_email ?? '') as string,
                credential_password: (acc.credential_password ?? '') as string,
                profiles_available: Number(stock?.profiles_available ?? 0),
                force_available: Boolean(acc.force_available),
                extra_profile_target_service: (stock?.extra_profile_target_service ?? null) as string | null,
                extra_profile_email_1: (stock?.extra_profile_email_1 ?? null) as string | null,
                extra_profile_email_2: (stock?.extra_profile_email_2 ?? null) as string | null,
              };
            });
          setProviderAccountsPool(merged);
        } catch (err) {
          console.warn('[EditSubscriptionModal] fetchProviderAccountsPool error:', err);
          setProviderAccountsPool([]);
        }
      };

      const fetchProviderCatalog = async () => {
        try {
          let { data, error } = await supabase
            .from('providers')
            .select('name, product_name, service_id, cost_per_account, contact_phone')
            .eq('is_active', true);
          // `contact_phone` puede no existir todavía si la migración no se
          // corrió a mano en el editor SQL — se reintenta sin ella.
          if (error && isSchemaCacheMissingColumnError(error)) {
            const fallback = await supabase
              .from('providers')
              .select('name, product_name, service_id, cost_per_account')
              .eq('is_active', true);
            data = (fallback.data ?? []).map((row: any) => ({ ...row, contact_phone: null }));
            error = fallback.error;
          }
          if (error) {
            console.warn('[EditSubscriptionModal] Error fetching provider catalog:', error);
            setProviderCatalog([]);
            return;
          }
          setProviderCatalog((data as any[]) ?? []);
        } catch (err) {
          console.warn('[EditSubscriptionModal] fetchProviderCatalog error:', err);
          setProviderCatalog([]);
        }
      };

      fetchDuration();
      fetchReposicionStart();
      fetchPhone();
      fetchClientPhone();
      fetchComboItems();
      fetchPlanSiblings();
      fetchProviderAccountsPool();
      fetchProviderCatalog();
    } else {
      setPhone(null);
      setOwnerIsReseller(false);
      setClientPhone('');
      setClientDisplayName(null);
      setReposicionStartedAt(null);
      setComboLoading(false);
      setIsCombo(false);
      setComboItems([]);
      setOriginalComboItems([]);
      setComboChangedAtById({});
      setProviderAccountsPool([]);
      setProviderCatalog([]);
    }
  }, [subscription]);

  const handleSave = async () => {
    const wasInReposicion = subscription?.status === 'esperando_reposicion';
    const enteringReposicion = form.status === 'esperando_reposicion' && !wasInReposicion;
    const exitingReposicion = wasInReposicion && form.status !== 'esperando_reposicion';

    let reposicionDaysToAdd = 0;
    if (exitingReposicion && reposicionStartedAt) {
      // Si la columna vino sin offset (timestamp sin zona horaria), el motor de JS la
      // interpreta como hora local del navegador en vez de UTC, lo que puede desfasar
      // el cálculo de horas transcurridas y truncar los días repuestos a 0.
      const hasTimezone = /Z$|[+-]\d{2}:?\d{2}$/.test(reposicionStartedAt);
      const startedAt = new Date(hasTimezone ? reposicionStartedAt : `${reposicionStartedAt}Z`);
      const now = new Date();
      const msElapsed = now.getTime() - startedAt.getTime();
      reposicionDaysToAdd = Math.max(0, Math.ceil(msElapsed / (24 * 60 * 60 * 1000)));
    }

    const trimmedClientPhone = clientPhone.trim();
    if (trimmedClientPhone && !isValidWhatsAppFormat(trimmedClientPhone)) {
      toast.error(
        'El teléfono del cliente debe incluir el símbolo + y el código de país, sin espacios ni guiones. Ejemplo: +584241234567',
      );
      return;
    }

    if (isCombo && comboItems.length > 0) {
      setSaving(true);
      try {
        // Cancelar/expirar el combo entero termina TODOS sus ítems: se
        // propaga antes del loop por ítem para que, si el admin además
        // eligió un estado puntual distinto para alguno en el mismo
        // guardado, ese valor explícito sea el que quede al final.
        const cancellingCombo = form.status === 'cancelled' || form.status === 'expired';
        const changedComboItemIds = getChangedComboItemIds(comboItems, originalComboItems);

        for (const item of comboItems) {
          // Cancelar/expirar el combo entero manda sobre el status puntual
          // que traía cada ítem al abrir el formulario — si no, este mismo
          // UPDATE (que sigue corriendo para guardar profile_name/pin/
          // credenciales) los volvía a dejar en su status viejo ('active')
          // justo después de que el cascade de arriba los hubiera cerrado.
          const { error: profileError } = await supabase
            .from('combo_subscription_items')
            .update({
              profile_name: item.profile_name || null,
              profile_pin: item.profile_pin || null,
              status: cancellingCombo ? form.status : (item.status || 'active'),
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

        // Marca qué servicios del combo cambiaron en este guardado (mismo
        // timestamp para todos), para que el aviso de cambio de credenciales
        // incluya solo esos. Si falla (columna sin crear), no frena el
        // guardado: las credenciales ya quedaron guardadas arriba.
        if (changedComboItemIds.length > 0) {
          const { error: changedAtError } = await supabase
            .from('combo_subscription_items')
            .update({ credentials_changed_at: new Date().toISOString() } as never)
            .in('id', changedComboItemIds);
          if (changedAtError) {
            console.warn('[EditSubscriptionModal] No se pudo registrar credentials_changed_at:', changedAtError.message);
          }
        }

        const { error: phoneError } = await supabase
          .from('subscriptions')
          .update({ client_phone: trimmedClientPhone || null })
          .eq('id', subscription.id);
        if (phoneError) throw phoneError;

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

        // Si el admin cancela la suscripción, eliminar su orden del historial.
        // Coincidencia EXACTA de product_name (antes era ilike '%name%', que
        // también borraba el pedido de otra suscripción del mismo usuario
        // cuyo nombre contuviera este como substring, ej. 'Netflix' dentro
        // de 'Netflix Premium 4K'). Sigue quedando la limitación de que
        // `orders` no guarda a qué subscription_id pertenece cada pedido —
        // si el usuario tiene DOS suscripciones con el nombre EXACTO igual,
        // esto puede seguir borrando el pedido equivocado; resolverlo del
        // todo requiere agregar `orders.subscription_id` con una migración.
        if (form.status === 'cancelled' && subscription?.user_id && subscription?.service_name) {
          await supabase
            .from('orders')
            .delete()
            .eq('user_id', subscription.user_id)
            .eq('product_name', subscription.service_name)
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
        client_phone: trimmedClientPhone || null,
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

      // Si el admin cancela la suscripción, eliminar su orden del historial.
      // Coincidencia EXACTA (ver comentario gemelo en la rama de combo más
      // arriba sobre por qué se dejó de usar ilike '%name%').
      if (form.status === 'cancelled' && subscription?.user_id && subscription?.service_name) {
        await supabase
          .from('orders')
          .delete()
          .eq('user_id', subscription.user_id)
          .eq('product_name', subscription.service_name)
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

  const formatExpiryDateLong = formatUTCDateLong;

  const normalizePhone = (rawPhone: string) => {
    const cleaned = rawPhone.replace(/[\s+\-]/g, '');
    if (cleaned.startsWith('0')) {
      return '58' + cleaned.slice(1);
    }
    return cleaned;
  };

  // Teléfono a usar para mandar WhatsApp — regla compartida con el listado
  // de suscripciones (src/lib/messagingPhone.ts): client_phone solo manda
  // para la cuenta especializada de clientes sin registro; si la cuenta es
  // de un reseller, siempre se le escribe a su propio teléfono.
  const getMessagingPhone = (): string | null => {
    const chosen = pickMessagingPhone({
      ownerEmail: subscription?.profile_email,
      ownerIsReseller,
      clientPhone,
      accountPhone: phone,
    });
    if (!chosen) return null;
    if (chosen === clientPhone.trim()) {
      return isValidWhatsAppFormat(chosen) ? normalizeWhatsAppPhone(chosen) : null;
    }
    return normalizePhone(chosen) || null;
  };

  const handleSendCredentials = () => {
    if (isCombo && comboItems.length > 0) {
      const cleanPhone = getMessagingPhone();
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido del cliente'); return; }
      const expiryDate = formatExpiryDateLong(subscription.next_renewal);
      let message = '📦 INFORMACIÓN DE SU PEDIDO\n';
      message += '🛒 Combo: ' + subscription.service_name + '\n';
      message += '📅 Fecha de expiración: ' + expiryDate + '\n\n';
      for (const item of comboItems) {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Correo: ' + (item.credential_email || 'Pendiente') + '\n';
        message += '🔑 Contraseña: ' + (item.credential_password || 'Pendiente') + '\n';
        message += '👤 Perfil: ' + (item.profile_name || 'Pendiente') + '\n';
        message += '🔢 PIN: ' + (item.profile_pin || 'Pendiente') + '\n\n';
      }
      // Términos de cada servicio del combo que tenga los suyos (Inventario);
      // si ninguno tiene, el aviso general de siempre.
      const comboTerms = Array.from(new Set(comboItems
        .map((item) => catalogServices.find((svc) => svc.name === item.service_name)?.terms?.trim())
        .filter((t): t is string => Boolean(t))));
      message += comboTerms.length > 0
        ? '📜 Términos y Condiciones:\n' + comboTerms.join('\n\n')
        : '⚠️ No compartas tus credenciales. De no cumplir se suspenderá la cuenta sin reembolso.';
      const encoded = encodeURIComponent(message);
      openWhatsApp('whatsapp://send?phone=' + cleanPhone + '&text=' + encoded);
      return;
    }

    const cleanPhone = getMessagingPhone();
    if (!cleanPhone) {
      toast.error('No se encontró un teléfono válido del cliente');
      return;
    }

    const serviceNameLower = (subscription.service_name || '').toLowerCase();
    const isFullAccount = !serviceNameLower.includes('perfil');
    const tipoServicio = isFullAccount ? 'Cuenta Completa' : 'Perfil';
    const isCanva = serviceNameLower.includes('canva');
    // Términos del servicio (Admin → Inventario); sin texto propio, el de
    // siempre para ese tipo de servicio (ver serviceTerms.ts).
    const termsService = catalogServices.find((svc) => svc.id === subscription.service_id)
      ?? catalogServices.find((svc) => svc.name === subscription.service_name);
    const serviceTerms = termsService?.terms?.trim()
      || defaultServiceTerms(subscription.service_name || '', isFullAccount ? 'Cuenta completa' : 'Perfil');

    if (isCanva) {
      const expiryDateLong = formatExpiryDateLong(subscription.next_renewal);
      const message =
        '*✅ ¡TU PEDIDO HA SIDO COMPLETADO! ✅*\n' +
        '📦 *DETALLES DE TU PEDIDO*\n' +
        '🛒 *Servicio:* ' + (subscription.service_name || '') + '\n' +
        '📧 *Correo:* ' + (form.credential_email || '') + '\n' +
        '🔑 *Contraseña:* ' + (form.credential_password || '') + '\n' +
        '📺 *Tipo de servicio:* ' + tipoServicio + '\n' +
        '📅 *Fecha de expiración:* ' + expiryDateLong + '\n' +
        '🔄 *Renovable:* Sí\n' +
        '🎉 *¡GRACIAS POR TU COMPRA!*\n' +
        '📜 *Términos y Condiciones:*\n' +
        serviceTerms;

      const encoded = encodeURIComponent(message);
      const whatsappUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;

      const anchor = document.createElement('a');
      anchor.href = whatsappUrl;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }

    const terminosYCondiciones = serviceTerms;

    const expiryDate = formatExpiryDateLong(subscription.next_renewal);
    const message =
      '\u{1F4E6} INFORMACIÓN DE SU PEDIDO\n' +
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
      const cleanPhone = getMessagingPhone();
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido del cliente'); return; }
      // Solo los servicios del combo que cambiaron, en este orden:
      // 1) los que el admin editó en este formulario y todavía no guardó
      //    (o guardó sin cerrar), comparando contra cómo estaban al abrir;
      // 2) si no hay, los del último guardado (mismo credentials_changed_at
      //    más reciente);
      // 3) si tampoco hay registro (cambios viejos o columna sin crear),
      //    todos, como antes.
      const editedIds = new Set(getChangedComboItemIds(comboItems, originalComboItems));
      const latestChangedAt = Object.values(comboChangedAtById)
        .filter((value): value is string => Boolean(value))
        .sort()
        .pop();
      let itemsToNotify = comboItems.filter((item) => editedIds.has(item.id));
      if (itemsToNotify.length === 0 && latestChangedAt) {
        itemsToNotify = comboItems.filter((item) => comboChangedAtById[item.id] === latestChangedAt);
      }
      if (itemsToNotify.length === 0) itemsToNotify = comboItems;

      const expiryDate = formatExpiryDateLong(subscription.next_renewal);
      let message = '🔐 ACTUALIZACIÓN DE CREDENCIALES\n\n';
      message += '🛒 Combo: ' + subscription.service_name + '\n';
      message += '📅 Fecha de expiración: ' + expiryDate + '\n\n';
      for (const item of itemsToNotify) {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Correo: ' + (item.credential_email || 'Pendiente') + '\n';
        message += '🔑 Contraseña: ' + (item.credential_password || 'Pendiente') + '\n';
        message += '👤 Perfil: ' + (item.profile_name || 'Pendiente') + '\n';
        message += '🔢 PIN: ' + (item.profile_pin || 'Pendiente') + '\n\n';
      }
      message += '⚠️ No compartas tus credenciales. De no cumplir se suspenderá la cuenta sin reembolso.';
      const anchor = document.createElement('a');
      const encoded = encodeURIComponent(message);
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

      const cleanPhone = getMessagingPhone();
      if (!cleanPhone) {
        toast.error('No se encontró un teléfono válido del cliente');
        return;
      }

      const expiryDate = formatExpiryDateLong(subscription.next_renewal);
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
    const cleanPhone = getMessagingPhone();
    if (!cleanPhone) {
      toast.error('No se encontró un teléfono válido del cliente');
      return;
    }

    const isExpired = form.status === 'expired';
    const header = isExpired ? '⏰ SERVICIO VENCIDO ⏰' : '🚫 SERVICIO CANCELADO 🚫';
    const reasonLine = isExpired ? 'venció y ya no está activo.' : 'ha sido cortado por expiración.';
    let message = '';

    if (isCombo && comboItems.length > 0) {
      message = header + '\n' +
        'Hola ' + (clientDisplayName || subscription.client_label || '') + ',\n' +
        'Su combo ' + (subscription.service_name || '').toUpperCase() + '\n' +
        reasonLine + '\n\n';
      comboItems.forEach((item) => {
        message += '▶️ ' + item.service_name + '\n';
        message += '📧 Cuenta: ' + (item.credential_email || '-') + '\n\n';
      });
      message += 'Para renovar, póngase en contacto con su proveedor.';
    } else {
      message = header + '\n' +
        'Hola ' + (subscription.profile_name || '') + ',\n' +
        'Su servicio de ' + (subscription.service_name || '').toUpperCase() + '\n' +
        reasonLine + '\n' +
        '📧 Cuenta: ' + (form.credential_email || '') + '\n' +
        'Para renovar, póngase en contacto con su proveedor.';
    }

    const encoded = encodeURIComponent(message);
    const nativeUrl = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;

    openWhatsApp(nativeUrl);
  };

  const handleNotifyRenewal = () => {
    if (!subscription) return;

    // For combos: include all services in renewal message
    if (isCombo && comboItems.length > 0) {
      const cleanPhone = getMessagingPhone();
      if (!cleanPhone) { toast.error('No se encontró un teléfono válido del cliente'); return; }
      const clientName = clientDisplayName || subscription.client_label || 'Cliente';
      const durationLabel = getDurationLabel(durationDays) || 'N/A';
      const expiryDate = formatExpiryDateLong(subscription.next_renewal) || 'N/A';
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
      const anchor = document.createElement('a');
      const encoded = encodeURIComponent(message);
      anchor.href = 'whatsapp://send?phone=' + cleanPhone + '&text=' + encoded;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }

    const cleanPhone = getMessagingPhone();
    if (!cleanPhone) {
      toast.error('No se encontró un teléfono válido del cliente');
      return;
    }

    const clientName = clientDisplayName || subscription.profile_display_name || subscription.client_label || subscription.user_id || 'Cliente';
    const durationLabel = getDurationLabel(durationDays) || 'N/A';
    const expiryDate = formatExpiryDateLong(subscription.next_renewal) || 'N/A';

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

  const handleChangePlan = async (newServiceId: string, newServiceName: string, newPrice: number) => {
    if (!subscription?.id) return;
    setChangingPlanId(newServiceId);
    try {
      const { error } = await supabase
        .from('subscriptions')
        .update({
          service_id: newServiceId,
          service_name: newServiceName,
          // Sin esto, custom_price se quedaba con el precio del plan viejo
          // (a veces con descuento aplicado en la compra original), y
          // calculateSubscriptionProfit seguía restando el costo del plan
          // NUEVO a ese precio viejo — mostrando ganancia negativa/errónea
          // indefinidamente hasta que alguien lo corrigiera a mano.
          custom_price: newPrice,
        } as any)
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
    // Una renovación pendiente (renewal_requested_at) también extiende desde
    // el vencimiento vigente, aunque todavía no tenga last_renewal (primera
    // renovación de una suscripción comprada en la tienda).
    const isFirstApproval = !subscription.last_renewal && !subscription.renewal_requested_at;
    const currentExpiry = subscription.next_renewal ? new Date(subscription.next_renewal) : null;
    const nextRenewal = calculateNextRenewal({ isFirstApproval, currentExpiry, durationDays });
    setForm((f) => ({ ...f, next_renewal: formatUTCDate(nextRenewal) }));
    toast.success('Fecha recalculada según el plan (' + durationDays + ' días)');
  };

  // Combos: el correo/contraseña que pidió el cliente entra en cada servicio
  // que lo requiere (solo si está vacío). Tiene que ir antes del return de
  // abajo: los hooks no pueden quedar después de un return condicional.
  useEffect(() => {
    if (!isCombo || comboLoading) return;
    const requestedEmail = subscription?.requested_email?.trim() || '';
    if (!requestedEmail && !requestedPasswordDecrypted) return;
    setComboItems((prev) => {
      let changed = false;
      const next = prev.map((ci) => {
        const svc = catalogServices.find((s) => s.name === ci.service_name);
        let item = ci;
        if (svc?.requires_email && requestedEmail && !item.credential_email) {
          item = { ...item, credential_email: requestedEmail };
          changed = true;
        }
        if (svc?.requires_password && requestedPasswordDecrypted && !item.credential_password) {
          item = { ...item, credential_password: requestedPasswordDecrypted };
          changed = true;
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [isCombo, comboLoading, catalogServices, requestedPasswordDecrypted, subscription?.requested_email]);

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

  const normalizeServiceText = (value: string) =>
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();

  const matchesProviderService = (accountServiceName: string, targetServiceName: string) => {
    const a = normalizeServiceText(accountServiceName);
    const b = normalizeServiceText(targetServiceName || '');
    if (!a || !b) return false;
    return a.includes(b) || b.includes(a);
  };

  // Si la cuenta elegida presta cupo extra al servicio que se está entregando,
  // esta asignación ocupa uno de esos 2 cupos extra — se llena solo con el
  // correo que puso el cliente en el checkout (sea suscripción suelta o
  // dentro de un combo), sin que el admin tenga que ir a tipearlo aparte.

  const maybeFillExtraProfileSlot = async (acc: typeof providerAccountsPool[number] & { isOverflow?: boolean }) => {
    if (!acc.isOverflow) return;

    const slotField = !acc.extra_profile_email_1 ? 'extra_profile_email_1' : (!acc.extra_profile_email_2 ? 'extra_profile_email_2' : null);
    if (!slotField) return; // los 2 cupos extra ya están llenos

    const clientEmail = subscription?.requested_email?.trim();
    if (!clientEmail) return; // sin correo del cliente todavía; se puede cargar a mano en Stock

    const { error } = await supabase.from('provider_accounts').update({ [slotField]: clientEmail }).eq('id', acc.id);
    if (error) {
      console.warn('[EditSubscriptionModal] No se pudo llenar el cupo extra de perfil:', error);
      return;
    }
    toast.success(`Cupo extra de ${acc.credential_email} asignado a ${clientEmail}`);
    setProviderAccountsPool((prev) => prev.map((p) => (p.id === acc.id ? { ...p, [slotField]: clientEmail } : p)));
  };

  // Selector para no tener que tipear el email/contraseña a mano: elige una
  // cuenta de provider_accounts con cupo (Nivel 2 del manejo de stock) y
  // autocompleta los campos de abajo con sus datos reales.
  const renderProviderAccountPicker = (
    targetServiceName: string,
    onPick: (email: string, password: string) => void,
  ) => {
    const directMatches = providerAccountsPool
      .filter((acc) => matchesProviderService(acc.service_name, targetServiceName))
      .map((acc) => ({ ...acc, isOverflow: false }));

    // Cuentas de OTRO servicio que prestan cupo extra a este (ej. la cuenta
    // de "Netflix Perfil" de elizabeth puede prestarle 2 cupos a "Perfil
    // Extra") — se ofrecen como opción adicional mientras les quede algún
    // cupo libre.
    const directIds = new Set(directMatches.map((acc) => acc.id));
    const overflowMatches = providerAccountsPool
      .filter((acc) =>
        !directIds.has(acc.id) &&
        acc.extra_profile_target_service &&
        matchesProviderService(acc.extra_profile_target_service, targetServiceName) &&
        (!acc.extra_profile_email_1 || !acc.extra_profile_email_2))
      .map((acc) => ({ ...acc, isOverflow: true }));

    const freeExtraSlots = (acc: typeof providerAccountsPool[number]) =>
      (acc.extra_profile_email_1 ? 0 : 1) + (acc.extra_profile_email_2 ? 0 : 1);

    const matches = [...directMatches, ...overflowMatches]
      .sort((a, b) => (b.isOverflow ? freeExtraSlots(b) : b.profiles_available) - (a.isOverflow ? freeExtraSlots(a) : a.profiles_available));

    if (matches.length === 0) return null;

    const withRoom = matches.filter((acc) =>
      acc.isOverflow ? freeExtraSlots(acc) > 0 : acc.profiles_available > 0 || acc.force_available).length;

    return (
      <div className="full flex items-center gap-2.5 rounded-xl border border-dashed border-[#283042] px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-white">Usar una cuenta de proveedor</p>
          <p className="text-xs text-[#647086]">
            {withRoom > 0
              ? `${withRoom} cuenta${withRoom === 1 ? '' : 's'} con perfiles libres`
              : `${matches.length} cuenta${matches.length === 1 ? '' : 's'}, sin perfiles libres`}
          </p>
        </div>
        <select
          className="!h-[34px] !w-[104px] shrink-0 cursor-pointer !px-2.5 !text-[12.5px] font-semibold"
          defaultValue=""
          aria-label="Elegir cuenta de proveedor"
          onChange={(e) => {
            const acc = matches.find((m) => m.id === e.target.value);
            if (acc) {
              onPick(acc.credential_email, acc.credential_password);
              maybeFillExtraProfileSlot(acc);
            }
            e.target.value = '';
          }}
        >
          <option value="" disabled>Elegir</option>
          {matches.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.credential_email} —{' '}
              {acc.isOverflow
                ? `cupo extra: ${freeExtraSlots(acc)} libres`
                : acc.profiles_available > 0 || acc.force_available
                ? `${acc.profiles_available} disponibles`
                : 'Agotado'}
            </option>
          ))}
        </select>
      </div>
    );
  };

  // Cuando no hay cuenta en stock (o igual querés comparar), muestra cuál
  // proveedor del catálogo (Proveedores) te conviene más para comprar esta
  // cuenta, según el precio real que cobra cada uno.
  const renderCheapestProviderHint = (targetServiceName: string, targetServiceId?: string | null) => {
    const matches = providerCatalog.filter(
      (p) =>
        (targetServiceId && p.service_id === targetServiceId) ||
        matchesProviderService(p.product_name, targetServiceName),
    );
    if (matches.length === 0) return null;

    const cheapest = [...matches].sort((a, b) => a.cost_per_account - b.cost_per_account)[0];

    return (
      <p className="full text-xs leading-relaxed text-[#647086]">
        💡 Más barato para comprar: <span className="font-semibold text-emerald-400">{cheapest.name}</span> — {cheapest.product_name} a{' '}
        <span className="font-semibold text-white">${cheapest.cost_per_account.toFixed(2)}</span>
        {cheapest.contact_phone && <span> · {cheapest.contact_phone}</span>}
      </p>
    );
  };

  const copyValue = (value: string, label: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copiado`),
      () => toast.error('No se pudo copiar'),
    );
  };

  const clientTag = (
    <span className="rounded-full border border-amber-400/30 bg-amber-400/[0.1] px-1.5 py-px text-[10.5px] font-semibold text-amber-300">del cliente</span>
  );

  /** Correo con botón de copiar. */
  const emailInput = (value: string, onChange: (v: string) => void) => (
    <div className="relative">
      <input className={`${inputClass} !pr-10`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="email@servicio.com" autoComplete="off" />
      <button type="button" onClick={() => copyValue(value, 'Correo')} aria-label="Copiar correo" className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white">
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  /** Contraseña oculta por defecto (sin type=password, para que el navegador
   * no la autocomplete con la del admin), con mostrar/ocultar y copiar. */
  const passwordInput = (value: string, onChange: (v: string) => void) => (
    <div className="relative">
      <input
        className={`${inputClass} !pr-[68px] ${showPassword ? '' : '[-webkit-text-security:disc]'}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Contraseña"
        autoComplete="off"
        spellCheck={false}
      />
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
        <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} className="grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white">
          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={() => copyValue(value, 'Contraseña')} aria-label="Copiar contraseña" className="grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white">
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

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

  const showAllStatuses = moreStatuses || !MAIN_STATUSES.includes(form.status);
  const vigenciaFields = (
    <>
      <div className="full">
        <label className={labelClass}>Estado</label>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1.5">
          {(showAllStatuses ? STATUS_OPTIONS : STATUS_OPTIONS.filter((o) => MAIN_STATUSES.includes(o.value))).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setForm((f) => ({ ...f, status: opt.value }))}
              aria-pressed={form.status === opt.value}
              className={`h-9 rounded-[10px] border px-1 text-[12.5px] font-semibold transition ${
                form.status === opt.value ? opt.on : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {!showAllStatuses && (
          <button type="button" onClick={() => setMoreStatuses(true)} className="mt-2 text-xs font-semibold text-[#5aaeff] hover:underline">
            Más estados <span className="font-medium text-[#647086]">(reposición, expirado, cancelado)</span>
          </button>
        )}
        {(form.status === 'cancelled' || form.status === 'expired') && (
          <button
            type="button"
            onClick={handleNotifyCancellation}
            className="mt-3 w-full rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] px-4 py-2 text-[13px] font-semibold text-emerald-300 hover:bg-emerald-400/[0.12] transition"
          >
            {form.status === 'expired' ? '📲 Notificar vencimiento al cliente' : '📲 Notificar cancelación al cliente'}
          </button>
        )}
      </div>
      <div className={!isCombo && !loadingSiblings && planSiblings.length > 0 ? '' : 'full'}>
        <label className={labelClass}>Próxima renovación</label>
        {(form.status === 'pending_approval' || form.status === 'procesando_credenciales') ? (
          subscription.renewal_requested_at || subscription.last_renewal ? (
            <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              🔄 Renovación pendiente · vence el {formatUTCDate(subscription.next_renewal || '')}.
              Apruébala con el botón <strong>Aprobar Renovación</strong> para sumarle los días del plan
              a los que aún le quedan. Si cambias el estado a mano desde acá, la fecha no se extiende.
            </div>
          ) : (
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
              Se calculará automáticamente al aprobar el pago
            </div>
          )
        ) : form.status === 'esperando_reposicion' ? (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200">
            ⏸ Esperando reposición · fecha de vencimiento en pausa
          </div>
        ) : (
          <div className="relative">
            <input type="date" className={`${inputClass} !pr-10`} value={form.next_renewal}
              onChange={e => setForm(f => ({...f, next_renewal: e.target.value}))} />
            <button type="button" onClick={handleAutoCalculate} title="Recalcular según el plan" aria-label="Recalcular fecha"
              className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-[#5aaeff] hover:bg-[#1a8cff]/15">
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
      {!isCombo && !loadingSiblings && planSiblings.length > 0 && (
        <div>
          <label className={labelClass}>{planAxisIsTier ? 'Nivel del plan' : 'Plan'}</label>
          <select
            className={inputClass}
            value=""
            disabled={changingPlanId !== null}
            onChange={(e) => {
              const chosen = planSiblings.find(s => s.id === e.target.value);
              if (chosen) handleChangePlan(chosen.id, chosen.name, Number(chosen.price) || 0);
            }}
          >
            <option value="" disabled>
              {changingPlanId ? 'Aplicando...' : `${durationLabel || 'Actual'} · cambiar`}
            </option>
            {planSiblings.map((s) => (
              <option key={s.id} value={s.id}>
                {(planAxisIsTier ? s.tier_name : s.plan_type)} — ${Number(s.price).toFixed(2)}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );

  // Encabezado: servicio con su logo, cliente y plan; debajo estado, vencimiento e ID.
  const catalogMatch = catalogServices.find((svc) => svc.id === subscription.service_id)
    ?? catalogServices.find((svc) => svc.name === subscription.service_name);
  const serviceStyle = getServiceStyles(subscription.service_name);
  const clientLabel = clientDisplayName || subscription.client_label || '';
  const daysLeft = subscription.next_renewal ? getDaysUntilExpiry(subscription.next_renewal) : null;
  const renewalDate = subscription.next_renewal
    ? new Date(subscription.next_renewal).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : '';
  const savedStatus = STATUS_OPTIONS.find((o) => o.value === subscription.status);
  const serviceId = `VORTEX-${subscription.id.slice(0, 8).toUpperCase()}`;
  const chipClass = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';

  const drawerTitle = (
    <div className="flex items-center gap-3">
      <span
        className="grid h-[46px] w-[46px] shrink-0 place-items-center overflow-hidden rounded-[13px] border font-display text-[13px] font-bold"
        style={{ background: serviceStyle.background, borderColor: serviceStyle.border, color: serviceStyle.accent }}
      >
        {catalogMatch?.image_url ? (
          <ServiceLogo src={catalogMatch.image_url} alt="" accent={serviceStyle.accent} className="max-h-[70%] max-w-[78%] object-contain" />
        ) : (
          subscription.service_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
        )}
      </span>
      <div className="min-w-0">
        <div className="truncate">{subscription.service_name}</div>
        <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">
          {[clientLabel, durationLabel].filter(Boolean).join(' · ') || 'Editar suscripción'}
        </p>
      </div>
    </div>
  );

  const drawerContext = (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {savedStatus && (
        <span className={`${chipClass} font-semibold ${STATUS_DOT[savedStatus.value] ?? 'border-[#283042] text-[#cbd5e1]'}`}>● {savedStatus.label}</span>
      )}
      {daysLeft !== null && daysLeft > -999 && subscription.status !== 'esperando_reposicion' && (
        <span className={`${chipClass} ${daysLeft < 0 ? 'border-red-400/30 bg-red-400/[0.07] text-red-300' : daysLeft <= 7 ? 'border-amber-400/30 bg-amber-400/[0.07] text-amber-300' : 'border-[#283042] text-[#cbd5e1]'}`}>
          {daysLeft < 0 ? `Venció hace ${Math.abs(daysLeft)} d` : daysLeft === 0 ? 'Vence hoy' : `Vence en ${daysLeft} día${daysLeft === 1 ? '' : 's'}`}
          {renewalDate && <span className="text-[#98a1b3]">· {renewalDate}</span>}
        </span>
      )}
      {isAdmin && (
        <button type="button" onClick={() => copyValue(serviceId, 'ID')} className={`${chipClass} border-[#283042] font-mono text-[11.5px] text-[#cbd5e1] hover:bg-white/[0.06]`} title="Copiar ID">
          {serviceId} <Copy className="h-3 w-3" />
        </button>
      )}
    </div>
  );

  return (
    <AdminDrawer
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={drawerTitle}
      context={drawerContext}
      footer={
        <>
          <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
          <button type="button" onClick={onClose} className="admin-btn">Cancelar</button>
        </>
      }
    >
      {comboLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando credenciales...
        </div>
      ) : isCombo ? (
        <>
          {credIssueNotice}
          {comboItems.length > 0 && (() => {
            const idx = Math.min(comboTab, comboItems.length - 1);
            const item = comboItems[idx];
            const catalogService = catalogServices.find((s) => s.name === item.service_name);
            const itemRequiresClientEmail = Boolean(catalogService?.requires_email);
            const itemRequiresClientPassword = Boolean(catalogService?.requires_password);
            const updateItem = (patch: Partial<typeof item>) =>
              setComboItems(prev => prev.map((ci, i) => (i === idx ? { ...ci, ...patch } : ci)));
            return (
            <DrawerSection icon={Layers} title="Acceso por servicio" aside={`${comboItems.length} servicios`}>
              <div className="full -mt-1 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {comboItems.map((ci, i) => (
                  <button
                    key={ci.id}
                    type="button"
                    onClick={() => setComboTab(i)}
                    className={`h-8 shrink-0 rounded-full border px-3 text-[12.5px] font-semibold transition ${
                      i === idx ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-[#283042] text-[#cbd5e1] hover:bg-white/[0.05]'
                    }`}
                  >
                    {ci.service_name}
                  </button>
                ))}
              </div>
              {itemRequiresClientEmail && !subscription?.requested_email && (
                <div className="full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                  <strong>{item.service_name}</strong> requiere el correo del cliente y todavía no se registró ninguno.
                </div>
              )}
              {itemRequiresClientPassword && !requestedPasswordDecrypted && (
                <div className="full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                  <strong>{item.service_name}</strong> requiere la contraseña del cliente y todavía no se registró ninguna.
                </div>
              )}
              {renderProviderAccountPicker(item.service_name, (email, password) => {
                updateItem({ credential_email: email, credential_password: password });
              })}
              <DrawerField full label={<>Email de acceso {itemRequiresClientEmail && subscription?.requested_email && item.credential_email.trim() === subscription.requested_email.trim() && clientTag}</>}>
                {emailInput(item.credential_email, (v) => updateItem({ credential_email: v }))}
              </DrawerField>
              <DrawerField full label={<>Contraseña {itemRequiresClientPassword && requestedPasswordDecrypted && item.credential_password === requestedPasswordDecrypted && clientTag}</>}>
                {passwordInput(item.credential_password, (v) => updateItem({ credential_password: v }))}
              </DrawerField>
              <DrawerField label="Nombre del perfil">
                <input className={inputClass} placeholder="Perfil 1" value={item.profile_name} onChange={e => updateItem({ profile_name: e.target.value })} />
              </DrawerField>
              <DrawerField label="PIN">
                <input className={inputClass} placeholder="1234" value={item.profile_pin} onChange={e => updateItem({ profile_pin: e.target.value })} />
              </DrawerField>
              <DrawerField full label="Estado de este servicio">
                <select className={inputClass} value={item.status} onChange={e => updateItem({ status: e.target.value })}>
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-[#647086]">Solo afecta a {item.service_name}, no al resto del combo.</p>
              </DrawerField>
              {renderCheapestProviderHint(item.service_name)}
            </DrawerSection>
            );
          })()}
          <DrawerSection icon={CalendarClock} title="Vigencia y estado">
            {vigenciaFields}
          </DrawerSection>
        </>
      ) : (
        <>
          {credIssueNotice}
          <DrawerSection icon={Lock} title="Acceso">
            {renderProviderAccountPicker(subscription.service_name, (email, password) => {
              setForm(f => ({ ...f, credential_email: email, credential_password: password }));
            })}
            <DrawerField full label={<>Email de acceso {subscription?.requested_email && form.credential_email.trim() === subscription.requested_email.trim() && clientTag}</>}>
              {emailInput(form.credential_email, (v) => setForm(f => ({ ...f, credential_email: v })))}
            </DrawerField>
            <DrawerField full label={<>Contraseña {requestedPasswordDecrypted && form.credential_password === requestedPasswordDecrypted && clientTag}</>}>
              {passwordInput(form.credential_password, (v) => setForm(f => ({ ...f, credential_password: v })))}
            </DrawerField>
            <DrawerField label="Nombre del perfil">
              <input className={inputClass} value={form.profile_name} onChange={e => setForm(f => ({...f, profile_name: e.target.value}))} placeholder="Perfil 1" />
            </DrawerField>
            <DrawerField label="PIN">
              <input className={inputClass} value={form.profile_pin} onChange={e => setForm(f => ({...f, profile_pin: e.target.value}))} placeholder="1234" />
            </DrawerField>
            {renderCheapestProviderHint(subscription.service_name, subscription.service_id)}
          </DrawerSection>
          <DrawerSection icon={CalendarClock} title="Vigencia y estado">
            {vigenciaFields}
          </DrawerSection>
        </>
      )}

      <DrawerSection icon={Send} title="WhatsApp" aside={getMessagingPhone() || 'Sin teléfono'}>
        <div className="full grid gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))]">
          {[
            { onClick: handleSendCredentials, emoji: '📦', title: 'Credenciales', hint: 'Enviar acceso' },
            { onClick: handleCredentialChangeNotification, emoji: '🔐', title: 'Cambio de clave', hint: 'Avisar cambio' },
            { onClick: handleNotifyRenewal, emoji: '♻️', title: 'Renovación', hint: 'Confirmar' },
          ].map((action) => (
            <button
              key={action.title}
              type="button"
              onClick={action.onClick}
              className="flex items-center gap-3 rounded-xl border border-[#283042] bg-white/[0.02] px-3 py-2.5 text-left transition hover:bg-white/[0.06] sm:flex-col sm:items-center sm:gap-1 sm:px-2 sm:text-center"
            >
              <span className="text-lg leading-none">{action.emoji}</span>
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold text-white">{action.title}</span>
                <span className="block text-[11px] text-[#647086]">{action.hint}</span>
              </span>
            </button>
          ))}
        </div>
        {canEditClientPhone && (
          <div className="full">
            {editPhone || !clientPhone ? (
              <>
                <label className={labelClass}>Teléfono de WhatsApp del cliente</label>
                <input className={inputClass} placeholder="+584241234567" value={clientPhone} onChange={e => setClientPhone(e.target.value)} />
                <p className="mt-1 text-xs text-[#647086]">
                  Para clientes que compraron sin registrarse: los mensajes de esta suscripción se le mandan a este número. Vacío = el teléfono de la cuenta registrada.
                </p>
              </>
            ) : (
              <button type="button" onClick={() => setEditPhone(true)} className="text-xs font-semibold text-[#5aaeff] hover:underline">
                Cambiar teléfono de aviso
              </button>
            )}
          </div>
        )}
      </DrawerSection>
    </AdminDrawer>
  );
}

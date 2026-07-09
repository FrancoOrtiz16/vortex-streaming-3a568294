import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { format, isValid, parseISO, addDays, differenceInCalendarDays } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { NavLink } from '@/components/NavLink';
import type { Database } from '@/integrations/supabase/types';
import { addToCart } from '@/store/cartStore';
import { getDaysUntilExpiry, parseUTCDate, getTodayUTC } from '@/lib/trafficLightUtils';

export const resellerDashboardRoute = '/reseller';

export function ResellerDashboardSidebarLink() {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadRole = async () => {
      if (!user?.id) {
        setIsReseller(false);
        return;
      }

      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);

      if (!isMounted) return;
      if (error) {
        setIsReseller(false);
        return;
      }

      const roles = (data ?? []) as Array<{ role: string }>;
      setIsReseller(roles.some((row) => row.role === 'reseller'));
    };

    void loadRole();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  if (!isReseller) {
    return null;
  }

  return (
    <NavLink
      to={resellerDashboardRoute}
      className="block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-primary"
      activeClassName="bg-secondary text-primary"
    >
      Mi Panel
    </NavLink>
  );
}

type ResellerSubscription = Database['public']['Tables']['subscriptions']['Row'] & { client_phone?: string | null };

type PendingCredentialChange = {
  id: string;
  subscription_id: string;
  old_email?: string | null;
  credential_email?: string | null;
  credential_password?: string | null;
  profile_name?: string | null;
  profile_pin?: string | null;
  next_renewal?: string | null;
} & Record<string, any>;

const formatRenewal = (renewal: string | null) => {
  if (!renewal) {
    return '-';
  }

  try {
    const parsed = parseUTCDate(renewal);
    return `${String(parsed.getUTCDate()).padStart(2, '0')}/${String(parsed.getUTCMonth() + 1).padStart(2, '0')}/${parsed.getUTCFullYear()}`;
  } catch {
    return '-';
  }
};

const formatRenewalLong = (renewal: string | null) => {
  if (!renewal) return '-';

  try {
    const parsed = parseUTCDate(renewal);
    return `${parsed.getUTCDate()} de ${new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'UTC' }).format(parsed)} de ${parsed.getUTCFullYear()}`;
  } catch {
    return '-';
  }
};

const getDaysBadge = (days: number | null) => {
  if (days === null) return null;
  const baseClasses = 'inline-flex rounded-full px-3 py-1 text-xs font-semibold';
  if (days > 7) {
    return <span className={`${baseClasses} bg-emerald-500/15 text-emerald-200 border border-emerald-500/20`}>{days} día{days === 1 ? '' : 's'}</span>;
  }
  if (days >= 1) {
    return <span className={`${baseClasses} bg-[#FFC966] text-[#412402]`}>{days} día{days === 1 ? '' : 's'}</span>;
  }
  return <span className={`${baseClasses} bg-destructive/15 text-destructive border border-destructive/30`}>{days} día{days === 1 ? '' : 's'}</span>;
};

const isSoonRenewal = (renewal: string | null) => {
  if (!renewal) return false;

  try {
    const parsed = parseUTCDate(renewal);
    const today = getTodayUTC();
    const lastDay = addDays(today, 7);
    return parsed >= today && parsed <= lastDay;
  } catch {
    return false;
  }
};

const statusBadge = (status: string) => {
  const normalized = status?.toLowerCase();
  switch (normalized) {
    case 'active':
      return 'bg-[#5DCAA5] text-[#04342C]';
    case 'pending':
      return 'bg-sky-600/10 border border-sky-600/30 text-sky-300';
    case 'expired':
      return 'bg-slate-700/30 text-slate-100 border border-slate-600';
    case 'cancelled':
      return 'bg-destructive/20 text-destructive border border-destructive/30';
    default:
      return 'bg-muted/20 text-muted-foreground border border-border';
  }
};

const statusLabel = (status: string) => {
  const normalized = status?.toLowerCase();
  switch (normalized) {
    case 'active':
      return 'Activo';
    case 'pending':
      return 'Pendiente';
    case 'expired':
      return 'Expirado';
    case 'cancelled':
      return 'Cancelado';
    default:
      return status || 'Desconocido';
  }
};

const ResellerDashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const [subscriptions, setSubscriptions] = useState<ResellerSubscription[]>([]);
  const [isReseller, setIsReseller] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const [openCredentialPanels, setOpenCredentialPanels] = useState<string[]>([]);
  const [editFields, setEditFields] = useState<Record<string, { name: string; phone: string; pin: string; saving?: boolean }>>({});
  const [pendingChanges, setPendingChanges] = useState<Record<string, PendingCredentialChange>>({});
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'all' | 'soon' | 'pending' | 'expired' | 'cancelled'>('all');
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    setLoadError(null);

    const [rolesRes, subsRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', user.id),
      supabase
        .from('subscriptions')
        .select(
          'id, profile_name, profile_pin, service_name, status, next_renewal, duration_days, user_id, client_phone',
        )
        .eq('user_id', user.id)
        .order('next_renewal', { ascending: true }),
    ]);

    if (rolesRes.error || subsRes.error) {
      setLoadError('No se pudo cargar el panel. Intenta de nuevo más tarde.');
      setIsReseller(false);
      setSubscriptions([]);
      setPendingChanges({});
      setLoading(false);
      return;
    }

    const roles = (rolesRes.data ?? []) as Array<{ role: string }>;
    const resellerRole = roles.some((row) => row.role === 'reseller');
    setIsReseller(resellerRole);

    if (!resellerRole) {
      setSubscriptions([]);
      setPendingChanges({});
      setLoading(false);
      return;
    }

    let subscriptionsData = ((subsRes.data as unknown) as ResellerSubscription[]) || [];

    const subscriptionIds = subscriptionsData.map((subscription) => subscription.id).filter(Boolean);

    if (subscriptionIds.length > 0) {
      const { data: credsData, error: credsError } = await supabase.rpc(
        'get_subscriptions_credentials_batch',
        { _subscription_ids: subscriptionIds },
      );

      if (!credsError && credsData) {
        const credsMap = (credsData as any[]).reduce((acc, row) => {
          acc[row.id] = row;
          return acc;
        }, {} as Record<string, { credential_email: string | null; credential_password: string | null }>);

        subscriptionsData = subscriptionsData.map((sub) => ({
          ...sub,
          credential_email: credsMap[sub.id]?.credential_email ?? sub.credential_email,
          credential_password: credsMap[sub.id]?.credential_password ?? sub.credential_password,
        }));
      }
    }

    setSubscriptions(subscriptionsData);

    if (subscriptionIds.length > 0) {
      const { data: changesData, error: changesError } = await supabase.rpc(
        'get_pending_credential_changes',
        { _subscription_ids: subscriptionIds },
      );

      if (!changesError && changesData) {
        const pendingMap = (changesData as PendingCredentialChange[]).reduce(
          (acc, change) => {
            if (!acc[change.subscription_id]) {
              acc[change.subscription_id] = change;
            }
            return acc;
          },
          {} as Record<string, PendingCredentialChange>,
        );
        setPendingChanges(pendingMap);
      } else {
        setPendingChanges({});
      }
    } else {
      setPendingChanges({});
    }

    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || authLoading) {
      return;
    }

    void loadDashboardData();
  }, [user?.id, authLoading, loadDashboardData]);

  // Realtime updates: reflect changes made by admin or other actors
  useEffect(() => {
    const channel = supabase.channel('reseller-subscriptions-realtime');

    const handleSubscriptionChange = (payload: any) => {
      const { eventType, new: newRow, old: oldRow } = payload;
      setSubscriptions((prev) => {
        const next = [...prev];
        if (eventType === 'INSERT' && newRow) {
          // insert at front
          return [newRow as ResellerSubscription, ...next];
        }
        if (eventType === 'UPDATE' && newRow) {
          const idx = next.findIndex((r) => r.id === newRow.id);
          if (idx >= 0) {
            next[idx] = newRow as ResellerSubscription;
            return next;
          }
          return [newRow as ResellerSubscription, ...next];
        }
        if (eventType === 'DELETE' && oldRow) {
          return next.filter((r) => r.id !== oldRow.id);
        }
        return prev;
      });
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionChange)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const subscriptionIds = subscriptions.map((subscription) => subscription.id).filter(Boolean);
    if (subscriptionIds.length === 0) return undefined;

    const channel = supabase.channel('reseller-credential-changes-realtime');
    const quotedIds = subscriptionIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(',');
    const filter = `subscription_id=in.(${quotedIds})`;

    const handleCredentialChangeInsert = (payload: any) => {
      const change = payload.new as PendingCredentialChange;
      if (!change?.subscription_id) return;

      setPendingChanges((prev) => ({ ...prev, [change.subscription_id]: change }));

      const subscription = subscriptions.find((sub) => sub.id === change.subscription_id);
      const serviceName = subscription?.service_name || 'tu servicio';
      toast.success(`🔐 Se actualizaron las credenciales de ${serviceName}`);
    };

    channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'credential_changes', filter }, handleCredentialChangeInsert)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [subscriptions]);

  const activeCount = useMemo(() => subscriptions.filter((s) => s.status === 'active').length, [subscriptions]);

  const soonCount = useMemo(
    () => subscriptions.filter((s) => s.status === 'active' && isSoonRenewal(s.next_renewal)).length,
    [subscriptions],
  );

  const pendingCount = useMemo(() => subscriptions.filter((s) => s.status === 'pending').length, [subscriptions]);

  const totalCount = useMemo(() => subscriptions.length, [subscriptions]);

  const totalServices = useMemo(
    () => new Set(subscriptions.map((subscription) => subscription.service_name || '')).size,
    [subscriptions],
  );

  const filteredSubscriptions = useMemo(() => {
    const matched = subscriptions.filter((s) => {
      switch (activeTab) {
        case 'soon':
          return s.status === 'active' && isSoonRenewal(s.next_renewal);
        case 'pending':
          return s.status === 'pending';
        case 'expired':
          return s.status === 'expired';
        case 'cancelled':
          return s.status === 'cancelled';
        default:
          return true;
      }
    });
    return matched;
  }, [subscriptions, activeTab]);

  const groupedByProfile = useMemo(() => {
    const map: Record<string, ResellerSubscription[]> = {};
    filteredSubscriptions.forEach((s) => {
      const key = s.profile_name || 'Sin nombre';
      if (!map[key]) map[key] = [];
      map[key].push(s);
    });
    return map;
  }, [filteredSubscriptions]);

  const getDaysRemaining = (renewal: string | null) => {
    if (!renewal) return null;
    return getDaysUntilExpiry(renewal);
  };

  const getProfileInitials = (profileName?: string | null) => {
    const name = (profileName || 'SN').trim();
    const initials = name
      .split(' ')
      .filter(Boolean)
      .map((word) => word[0].toUpperCase())
      .join('');
    return initials.slice(0, 2) || name.slice(0, 2).toUpperCase();
  };

  const toggleGroup = (profileName: string) => {
    setExpandedGroups((prev) => (prev.includes(profileName) ? prev.filter((name) => name !== profileName) : [...prev, profileName]));
  };

  const toggleCredentialPanel = (id: string) => {
    setOpenCredentialPanels((prev) => (prev.includes(id) ? prev.filter((panelId) => panelId !== id) : [...prev, id]));
  };

  const copyToClipboard = async (value: string, label: string) => {
    if (!value) {
      toast.error(`No hay ${label.toLowerCase()} para copiar.`);
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiada`);
    } catch (error) {
      console.error('[ResellerDashboard] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    }
  };

  const getDaysText = (days: number | null) => {
    if (days === null) return '';
    if (days === 0) return 'vence hoy';
    if (days === 1) return 'vence mañana';
    if (days === 2 || days === 3) return `vence en ${days} días`;
    return '';
  };

  const isValidWhatsAppFormat = (phone: string): boolean => {
    return /^\+[1-9]\d{7,14}$/.test(phone.trim());
  };

  const handleSendWhatsApp = async (subscription: ResellerSubscription) => {
    const phone = subscription.client_phone?.trim();
    if (!phone) {
      toast.error('Añade el número del cliente primero');
      return;
    }

    const pendingChange = pendingChanges[subscription.id];
    const daysRemaining = getDaysRemaining(subscription.next_renewal);
    const serviceName = subscription.service_name?.toUpperCase() ?? 'SERVICIO';
    const profileName = subscription.profile_name || 'Cliente';
    const profilePin = subscription.profile_pin || '-';
    const email = pendingChange?.credential_email ?? subscription.credential_email ?? '-';
    const password = pendingChange?.credential_password ?? subscription.credential_password ?? '-';

    let message = '';
    let isCredentialMessage = false;

    if (pendingChange) {
      isCredentialMessage = true;
      const oldEmailLine = pendingChange.old_email ? `📧 Correo Viejo: ${pendingChange.old_email}\n` : '';
      const nextRenewalText = formatRenewalLong(pendingChange.next_renewal ?? subscription.next_renewal);

      message = `🔐 NUEVAS CREDENCIALES 🔐\n\nHola estimado(a), le informamos que las credenciales de su servicio ${serviceName} han sido actualizadas.\n${oldEmailLine}📧 Correo Nuevo: ${email}\n🔑 Nueva contraseña: ${password}\n⚠️ IMPORTANTE: Su nombre de perfil y su PIN siguen siendo los mismos.\n🆔 INFORMACIÓN DEL PERFIL\n👤 Perfil: ${profileName}\n🔢 PIN: ${profilePin}\n\n🗓️ Fecha de expiración: ${nextRenewalText}.\n\n🔄 Para seguir disfrutando de su servicio, renueve antes de la fecha de expiración contactando a su proveedor.\n✅ *¡Gracias por su comprensión!*`;
    } else if (subscription.status === 'active' && daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 3) {
      const daysText = getDaysText(daysRemaining);
      const renewalDate = formatRenewal(subscription.next_renewal);
      message = `✨ ¡Hola ${profileName}! ✨

💖 Te recordamos con cariño que tu suscripción de *${subscription.service_name}* ${daysText}.

📧 Correo: ${email}
📆 Fecha de expiración: ${renewalDate}
👤 Perfil: ${profileName}

¡Pero no te preocupes! La diversión no tiene por qué detenerse. 🥳🎉

No dejes a medias tus series favoritas, renueva y sigue disfrutando. 🎬🍿

¡Muchas gracias por tu preferencia y por ser parte de nuestra familia! 🎀🌈`;
    } else if (subscription.status === 'active' && Number(subscription.duration_days) === 30) {
      const renewalDate = formatRenewal(subscription.next_renewal);
      message = `_❤️Muchas gracias por su confianza, a continuación les dejaré sus datos; con lo cual podrá ingresar a su PANTALLA   *${subscription.service_name}*_*❤️\n*Correo:* ${email}\n🥳 *Contraseña:* ${password}\n🌀  _Su pantalla que va a usar se encuentran identificada como:_   \n👤 Perfil: ${profileName}\n✅ _Pin:_ *${profilePin}*\n🕒_Su fecha de renovación será el dia: *${renewalDate}*\n-----------------------------------------\n _*TÉRMINOS Y CONDICIONES*_\n 🤝🏻  _*Ten en cuenta que estás adquiriendo 1 PANTALLA, Por ende solo la puedes utilizar en 1 DISPOSITIVO en caso de dectectar 2 dispositivos se suspende el servicio perdiendo la garantía*._ ✅  \n      ❤️ _Disfruta en familia_ ❤️\n*#No olvides Recomendarnos🙏🏻*`;
    } else {
      message = `Hola, te escribimos de Vortex Streaming.`;
    }

    const encodedMessage = encodeURIComponent(message);
    window.location.href = `whatsapp://send?phone=${encodeURIComponent(phone)}&text=${encodedMessage}`;

    if (isCredentialMessage && pendingChange?.id) {
      const { error } = await (supabase as any)
        .from('credential_changes')
        .update({ notified_at: new Date().toISOString() })
        .eq('id', pendingChange.id);

      if (!error) {
        setPendingChanges((prev) => {
          const next = { ...prev };
          delete next[subscription.id];
          return next;
        });
      }
    }
  };

  const handleInlineChange = (id: string, field: 'name' | 'pin' | 'phone', value: string) => {
    setEditFields((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || { name: '', pin: '', phone: '' }),
        [field]: value,
      },
    }));
  };

  const handleInlineSave = async (id: string) => {
    const data = editFields[id];
    if (!data) return;
    setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: true } }));
    const newProfileName = data.name;
    const newProfilePin = data.pin;
    const newClientPhone = data.phone;

    if (newClientPhone && !isValidWhatsAppFormat(newClientPhone)) {
      toast.error(
        'El número de WhatsApp debe incluir el símbolo + y el código de país, sin espacios ni guiones. Ejemplo: +584241234567'
      );
      setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: false } }));
      return;
    }

    const { error } = await supabase
      .from('subscriptions')
      .update({
        profile_name: newProfileName,
        profile_pin: newProfilePin,
        client_phone: newClientPhone,
      })
      .eq('id', id);
    if (error) {
      console.error('[ResellerDashboard] Inline update error:', error);
      setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: false } }));
      toast.error('No se pudo guardar los cambios.');
      return;
    }

    setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: false } }));
    toast.success('Cambios guardados');

    // Refrescar la lista de suscripciones para reflejar los cambios de forma segura
    try {
      await loadDashboardData();
    } catch (err) {
      console.error('[ResellerDashboard] Error reloading dashboard data after inline save:', err);
    }
  };

  const setActiveFilter = (tab: 'all' | 'soon' | 'pending' | 'expired' | 'cancelled') => {
    setActiveTab(tab);
    setExpandedGroups([]);
    setOpenCredentialPanels([]);
  };

  const renewToCart = async (subscription: ResellerSubscription) => {
    if (!subscription?.service_name) return;
    try {
      const clean = subscription.service_name.trim();
      const { data: services } = await supabase
        .from('services')
        .select('id, name, price, image_url, description, category, badge, plan_type')
        .ilike('name', `%${clean}%`)
        .limit(1);

      const found = (services && services[0]) as any | undefined;
      if (!found) {
        console.error('[ResellerDashboard] Servicio no encontrado en catálogo:', subscription.service_name);
        return;
      }

      const product = {
        id: found.id,
        name: found.name,
        description: found.description || `Renovación de servicio ${found.name}`,
        price: Number(found.price || 0),
        category: found.category || 'streaming',
        image: found.image_url || '/logo192.png',
        badge: found.badge || undefined,
        renewal: true,
        subscription_id: subscription.id,
        renewal_note: `Renovación de servicio: ${subscription.service_name}`,
        expires_at: subscription.next_renewal ?? undefined,
        cart_key: `renewal-${subscription.id}`,
      } as any;

      addToCart(product);
      navigate('/cart');
    } catch (err) {
      console.error('[ResellerDashboard] Renew to cart error:', err);
    }
  };
  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <div className="flex-1 flex items-center justify-center bg-background px-4 py-20 text-white">
          <div className="rounded-3xl border border-border bg-[#09090f] px-8 py-10 text-center shadow-lg shadow-black/20">
            <p className="text-lg font-semibold">Cargando panel de reseller...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <div className="flex-1 flex items-center justify-center bg-background px-4 py-20 text-white">
          <div className="rounded-3xl border border-border bg-[#09090f] px-8 py-10 text-center shadow-lg shadow-black/20">
            <p className="text-lg font-semibold">Debes iniciar sesión para acceder a este panel.</p>
            <Link to="/auth" className="mt-4 inline-flex rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90">
              Iniciar sesión
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isReseller) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <div className="flex-1 flex items-center justify-center bg-background px-4 py-20 text-white">
          <div className="rounded-3xl border border-border bg-[#09090f] px-8 py-10 text-center shadow-lg shadow-black/20">
            <p className="text-lg font-semibold">No tienes permiso para acceder a este panel.</p>
            <p className="mt-2 text-sm text-muted-foreground">Este espacio está reservado para usuarios con rol de reseller.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 bg-background px-4 py-8 text-white sm:px-6 lg:px-8 pt-24">
      <div className="mx-auto max-w-7xl space-y-8">
        <section className="rounded-3xl bg-[#0f1116] p-6 sm:p-8 shadow-lg shadow-black/20 border-l-[3px] border-primary">
          <div className="space-y-3 sm:flex sm:items-end sm:justify-between sm:gap-6 sm:space-y-0">
            <div>
              <p className="text-sm uppercase tracking-[0.35em] text-primary">RESELLER</p>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">Mi Panel de Reseller</h1>
              <p className="mt-2 max-w-full text-sm text-muted-foreground sm:text-base">Gestiona tus clientes y suscripciones</p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-3xl bg-[#0f1116] p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Suscripciones Activas</p>
            <p className="mt-4 text-4xl font-semibold text-white">{activeCount}</p>
          </div>
          <div className="rounded-3xl bg-[#0f1116] p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-[#FFC966]">Vence Pronto</p>
            <p className="mt-4 text-4xl font-semibold text-[#FFC966]">{soonCount}</p>
          </div>
          <div className="rounded-3xl bg-[#0f1116] p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-sky-400">Confirmaciones Pendientes</p>
            <p className="mt-4 text-4xl font-semibold text-sky-400">{pendingCount}</p>
          </div>
          <div className="rounded-3xl bg-[#0f1116] p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Total</p>
            <p className="mt-4 text-4xl font-semibold text-white">{totalCount}</p>
          </div>
        </section>

        <section className="rounded-3xl bg-[#0f1116] p-4 sm:p-6 shadow-lg">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-white">Suscripciones</h2>
              <p className="mt-1 text-sm text-muted-foreground">Listado de suscripciones asignadas a tu cuenta de reseller.</p>
            </div>
            <div className="mt-3 sm:mt-0 flex flex-wrap gap-2 items-center">
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'all' ? 'bg-primary text-primary-foreground' : 'bg-transparent text-muted-foreground border border-white/8'}`}>
                TODAS ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('soon')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'soon' ? 'bg-primary text-primary-foreground' : 'bg-transparent text-muted-foreground border border-white/8'}`}>
                VENCE PRONTO ({soonCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('pending')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'pending' ? 'bg-primary text-primary-foreground' : 'bg-transparent text-muted-foreground border border-white/8'}`}>
                CONFIRMACIONES PENDIENTES ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('expired')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'expired' ? 'bg-primary text-primary-foreground' : 'bg-transparent text-muted-foreground border border-white/8'}`}>
                EXPIRADOS ({subscriptions.filter((s) => s.status === 'expired').length})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('cancelled')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'cancelled' ? 'bg-primary text-primary-foreground' : 'bg-transparent text-muted-foreground border border-white/8'}`}>
                CANCELADOS ({subscriptions.filter((s) => s.status === 'cancelled').length})
              </button>
            </div>
          </div>

          {loadError ? (
            <div className="rounded-3xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
              {loadError}
            </div>
          ) : Object.keys(groupedByProfile).length === 0 ? (
            <div className="rounded-3xl border border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
              No hay suscripciones que coincidan con el filtro seleccionado.
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(groupedByProfile).map(([profileName, subs]) => {
                const groupOpen = expandedGroups.includes(profileName);
                const hasSoon = subs.some((sub) => sub.status === 'active' && isSoonRenewal(sub.next_renewal));

                return (
                  <div key={profileName} className="overflow-hidden rounded-3xl bg-[#0b1220] shadow-sm">
                    <button
                      type="button"
                      onClick={() => toggleGroup(profileName)}
                      className="w-full block px-4 py-4 text-left"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className={`flex h-12 w-12 items-center justify-center rounded-full bg-slate-800 text-lg font-semibold text-white ${hasSoon ? 'border-[1.5px] border-[#FFC966]' : ''}`}>
                            {getProfileInitials(profileName)}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white">{profileName}</p>
                            <p className="text-xs text-muted-foreground">{subs.length} suscripción{subs.length === 1 ? '' : 'es'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {hasSoon && (
                            <span className="inline-flex rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">VENCE PRONTO</span>
                          )}
                          <span className={`inline-flex items-center justify-center transition-transform ${groupOpen ? 'rotate-180' : 'rotate-0'}`}>
                            <svg className="h-4 w-4 text-muted-foreground" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                              <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.08 1.04l-4.25 4.25a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                            </svg>
                          </span>
                        </div>
                      </div>
                    </button>

                    {groupOpen && (
                      <div className="border-t border-border bg-[#071224] px-4 py-4 space-y-4">
                        {subs.map((subscription) => {
                          const credentialOpen = openCredentialPanels.includes(subscription.id);
                          const days = getDaysRemaining(subscription.next_renewal);
                          const ef = editFields[subscription.id] || {
                            name: subscription.profile_name ?? '',
                            phone: subscription.client_phone ?? '',
                            pin: subscription.profile_pin ?? '',
                          };

                          return (
                            <div key={subscription.id} className="rounded-2xl border border-border bg-[#071024] p-4">
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-white">{subscription.service_name}</p>
                                    {pendingChanges[subscription.id] && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[#5DCAA5] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#173404]">
                                        <span aria-hidden="true">🔐</span>
                                        Credenciales actualizadas
                                      </span>
                                    )}
                                    {isSoonRenewal(subscription.next_renewal) && (
                                      <span className="inline-flex rounded-full bg-[#FFC966] px-2 py-1 text-xs font-semibold text-[#412402]">VENCE PRONTO</span>
                                    )}
                                  </div>
                                  <p className="text-xs text-muted-foreground">Vence: {formatRenewal(subscription.next_renewal)}</p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {getDaysBadge(days)}
                                  <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(subscription.status)}`}>
                                    {statusLabel(subscription.status)}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="border border-white/12 bg-transparent text-white hover:bg-white/5"
                                    onClick={() => toggleCredentialPanel(subscription.id)}
                                  >
                                    {credentialOpen ? 'Ocultar' : 'Ver'}
                                  </Button>
                                </div>
                              </div>

                              {credentialOpen && (
                                <div className="mt-4 rounded-3xl border border-border bg-[#0c1726] p-4">
                                  <div className="grid gap-4 lg:grid-cols-2">
                                    <div className="space-y-4">
                                      <p className="text-[10px] font-semibold uppercase tracking-[0.35em] text-[#5FA0FF]">SOLO LECTURA</p>
                                      <div className="space-y-3">
                                        <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                                          <div className="flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                              <p className="text-xs text-muted-foreground">Email de acceso</p>
                                              <p className="text-sm text-white break-words">{subscription.credential_email || '-'}</p>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => copyToClipboard(subscription.credential_email || '', 'Email de acceso')}
                                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                              aria-label="Copiar email de acceso"
                                            >
                                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                <path d="M8 7H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3" />
                                                <path d="M16 3h5v5" />
                                                <path d="M8 11h8V3H8v8z" />
                                              </svg>
                                            </button>
                                          </div>
                                        </div>
                                        <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                                          <div className="flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                              <p className="text-xs text-muted-foreground">Contraseña</p>
                                              <p className="text-sm text-white break-words">{subscription.credential_password || '-'}</p>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => copyToClipboard(subscription.credential_password || '', 'Contraseña')}
                                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                              aria-label="Copiar contraseña"
                                            >
                                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                <path d="M8 7H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3" />
                                                <path d="M16 3h5v5" />
                                                <path d="M8 11h8V3H8v8z" />
                                              </svg>
                                            </button>
                                          </div>
                                        </div>
                                        <div>
                                          <p className="text-xs text-muted-foreground">Próxima renovación</p>
                                          <p className="text-sm text-white">{formatRenewal(subscription.next_renewal)}</p>
                                        </div>
                                        <div>
                                          <p className="text-xs text-muted-foreground">Estado</p>
                                          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(subscription.status)}`}>
                                            {statusLabel(subscription.status)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="space-y-4">
                                      <p className="text-[10px] font-semibold uppercase tracking-[0.35em] text-[#FFC966]">EDITABLE</p>
                                      <div>
                                        <label className="block text-xs text-muted-foreground">Nombre del cliente</label>
                                        <Input
                                          value={ef.name}
                                          onChange={(e) => handleInlineChange(subscription.id, 'name', e.target.value)}
                                          className="mt-2 border border-[#FFC966]/30 bg-[#0b172a] text-white placeholder:text-slate-400 focus-visible:ring-[#FFC966]/50"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-xs text-muted-foreground">WhatsApp del cliente</label>
                                        <Input
                                          value={ef.phone}
                                          onChange={(e) => handleInlineChange(subscription.id, 'phone', e.target.value)}
                                          placeholder="+584XXXXXXXXX"
                                          className="mt-2 border border-[#FFC966]/30 bg-[#0b172a] text-white placeholder:text-slate-400 focus-visible:ring-[#FFC966]/50"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-xs text-muted-foreground">PIN del perfil</label>
                                        <Input
                                          value={ef.pin}
                                          onChange={(e) => handleInlineChange(subscription.id, 'pin', e.target.value)}
                                          className="mt-2 border border-[#FFC966]/30 bg-[#0b172a] text-white placeholder:text-slate-400 focus-visible:ring-[#FFC966]/50"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                                    <Button
                                      size="sm"
                                      className="inline-flex justify-center rounded-md bg-[#2F6FFF] px-3 py-2 text-sm font-semibold text-white hover:bg-[#2659e6]"
                                      onClick={() => handleInlineSave(subscription.id)}
                                      disabled={!!ef.saving}
                                    >
                                      {ef.saving ? 'Guardando...' : 'Guardar cambios'}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="inline-flex justify-center rounded-md border border-white/15 bg-transparent px-3 py-2 text-sm font-semibold text-white hover:bg-white/5"
                                      onClick={() => renewToCart(subscription)}
                                    >
                                      Renovar servicio
                                    </Button>
                                    <Button
                                      size="sm"
                                      className="inline-flex items-center justify-center rounded-md bg-[#1FCB65] px-3 py-2 text-sm font-semibold text-[#04342C] hover:bg-[#18b455]"
                                      onClick={() => handleSendWhatsApp(subscription)}
                                    >
                                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                        <path d="M16.5 3.5c-6.075 0-11 4.925-11 11 0 1.933.5 3.734 1.367 5.287L3 21l1.77-4.778A10.94 10.94 0 0012.5 22.5C18.575 22.5 23.5 17.575 23.5 11.5S18.575 3.5 12.5 3.5zm0 18a8.44 8.44 0 01-7.5-4.2l-.54-.9-1.625.43.43-1.58-.9-.54A8.44 8.44 0 014.5 11.5c0-4.694 3.806-8.5 8.5-8.5s8.5 3.806 8.5 8.5-3.806 8.5-8.5 8.5zm4.36-5.71c-.24-.12-1.42-.7-1.64-.78-.22-.08-.38-.12-.54.12s-.62.78-.76.94c-.14.16-.28.18-.52.06-.24-.12-1.01-.37-1.93-1.18-.71-.62-1.19-1.39-1.33-1.63-.14-.24-.015-.37.1-.49.1-.1.24-.26.36-.4.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.3-.74-1.78-.19-.46-.39-.4-.54-.4h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2 0 1.18.86 2.32.98 2.48.12.16 1.7 2.6 4.12 3.64.58.25 1.03.4 1.38.52.58.18 1.11.15 1.53.09.47-.07 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.46-.28z" />
                                      </svg>
                                      Enviar WhatsApp
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      </main>
    </div>
  );
};

export default ResellerDashboard;

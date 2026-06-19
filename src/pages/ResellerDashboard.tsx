import { useCallback, useEffect, useMemo, useState, Fragment } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { format, isValid, parseISO, addDays, differenceInCalendarDays } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NavLink } from '@/components/NavLink';
import type { Database } from '@/integrations/supabase/types';
import { addToCart } from '@/store/cartStore';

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

type ResellerSubscription = Database['public']['Tables']['subscriptions']['Row'];

const formatRenewal = (renewal: string | null) => {
  if (!renewal) {
    return '-';
  }

  const parsed = parseISO(renewal);
  if (!isValid(parsed)) {
    return '-';
  }

  return format(parsed, 'dd/MM/yyyy');
};

const isSoonRenewal = (renewal: string | null) => {
  if (!renewal) return false;
  const parsed = parseISO(renewal);
  if (!isValid(parsed)) return false;

  const today = new Date();
  const lastDay = addDays(today, 7);
  return parsed >= today && parsed <= lastDay;
};

const statusBadge = (status: string) => {
  const normalized = status?.toLowerCase();
  switch (normalized) {
    case 'active':
      return 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200';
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
      return 'Vencido';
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
  const [selectedSubscription, setSelectedSubscription] = useState<ResellerSubscription | null>(null);
  const [editName, setEditName] = useState('');
  const [editPin, setEditPin] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [expandedSubscriptionIds, setExpandedSubscriptionIds] = useState<string[]>([]);
  const [editFields, setEditFields] = useState<Record<string, { name: string; pin: string; saving?: boolean }>>({});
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
        .select('id, profile_name, profile_pin, service_name, status, next_renewal, user_id, credential_email, credential_password')
        .eq('user_id', user.id)
        .order('next_renewal', { ascending: true }),
    ]);

    if (rolesRes.error || subsRes.error) {
      setLoadError('No se pudo cargar el panel. Intenta de nuevo más tarde.');
      setIsReseller(false);
      setSubscriptions([]);
      setLoading(false);
      return;
    }

    const roles = (rolesRes.data ?? []) as Array<{ role: string }>;
    const resellerRole = roles.some((row) => row.role === 'reseller');
    setIsReseller(resellerRole);

    if (!resellerRole) {
      setSubscriptions([]);
      setLoading(false);
      return;
    }

    setSubscriptions((subsRes.data as ResellerSubscription[]) || []);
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
    switch (activeTab) {
      case 'soon':
        return subscriptions.filter((s) => s.status === 'active' && isSoonRenewal(s.next_renewal));
      case 'pending':
        return subscriptions.filter((s) => s.status === 'pending');
      case 'expired':
        return subscriptions.filter((s) => s.status === 'expired');
      case 'cancelled':
        return subscriptions.filter((s) => s.status === 'cancelled');
      default:
        return subscriptions;
    }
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
    const parsed = parseISO(renewal);
    if (!isValid(parsed)) return null;
    return differenceInCalendarDays(parsed, new Date());
  };

  const handleOpenEdit = (subscription: ResellerSubscription) => {
    setSelectedSubscription(subscription);
    setEditName(subscription.profile_name ?? '');
    setEditPin(subscription.profile_pin ?? '');
    setModalOpen(true);
  };

  const toggleExpand = (id: string, subscription?: ResellerSubscription) => {
    setExpandedSubscriptionIds((prev) => {
      const exists = prev.includes(id);
      if (exists) return prev.filter((p) => p !== id);
      // initialize edit fields for this subscription
      if (subscription) {
        setEditFields((ef) => ({ ...ef, [id]: { name: subscription.profile_name ?? '', pin: subscription.profile_pin ?? '' } }));
      }
      return [...prev, id];
    });
  };

  const handleInlineChange = (id: string, field: 'name' | 'pin', value: string) => {
    setEditFields((prev) => ({ ...prev, [id]: { ...(prev[id] || { name: '', pin: '' }), [field]: value } }));
  };

  const handleInlineSave = async (id: string) => {
    const data = editFields[id];
    if (!data) return;
    setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: true } }));
    const { error } = await supabase.from('subscriptions').update({ profile_name: data.name, profile_pin: data.pin }).eq('id', id);
    if (error) {
      console.error('[ResellerDashboard] Inline update error:', error);
      setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: false } }));
      return;
    }
    setSubscriptions((current) => current.map((s) => (s.id === id ? { ...s, profile_name: data.name, profile_pin: data.pin } : s)));
    setEditFields((prev) => ({ ...prev, [id]: { ...prev[id], saving: false } }));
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

  const handleCloseModal = () => {
    setModalOpen(false);
    setSelectedSubscription(null);
    setEditName('');
    setEditPin('');
  };

  const handleSave = async () => {
    if (!selectedSubscription) return;

    setSaving(true);

    const { error } = await supabase
      .from('subscriptions')
      .update({ profile_name: editName, profile_pin: editPin })
      .eq('id', selectedSubscription.id);

    if (error) {
      console.error('[ResellerDashboard] Error updating subscription:', error);
      setSaving(false);
      return;
    }

    setSubscriptions((current) =>
      current.map((subscription) =>
        subscription.id === selectedSubscription.id
          ? { ...subscription, profile_name: editName, profile_pin: editPin }
          : subscription,
      ),
    );

    setSelectedSubscription((current) =>
      current ? { ...current, profile_name: editName, profile_pin: editPin } : null,
    );
    setSaving(false);
    setModalOpen(false);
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
        <section className="rounded-3xl border border-border bg-[#09090f]/95 p-6 sm:p-8 shadow-lg shadow-black/20">
          <div className="space-y-3 sm:flex sm:items-end sm:justify-between sm:gap-6 sm:space-y-0">
            <div>
              <p className="text-sm uppercase tracking-[0.3em] text-primary">Reseller</p>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">Mi Panel de Reseller</h1>
              <p className="mt-2 max-w-full text-sm text-muted-foreground sm:text-base">Gestiona tus clientes y suscripciones</p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-4">
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Suscripciones Activas</p>
            <p className="mt-4 text-4xl font-semibold text-white">{activeCount}</p>
          </div>
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-amber-400">Vence Pronto</p>
            <p className="mt-4 text-4xl font-semibold text-white">{soonCount}</p>
          </div>
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-sky-400">Confirmaciones Pendientes</p>
            <p className="mt-4 text-4xl font-semibold text-white">{pendingCount}</p>
          </div>
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Total</p>
            <p className="mt-4 text-4xl font-semibold text-white">{totalCount}</p>
          </div>
        </section>

        <section className="rounded-3xl border border-border bg-[#09090f]/95 p-4 sm:p-6 shadow-lg">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-white">Suscripciones</h2>
              <p className="mt-1 text-sm text-muted-foreground">Listado de suscripciones asignadas a tu cuenta de reseller.</p>
            </div>
            <div className="mt-3 sm:mt-0 flex gap-2 items-center">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'all' ? 'bg-secondary text-primary' : 'bg-transparent text-muted-foreground border border-border'}`}>
                TODAS ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('soon')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'soon' ? 'bg-amber-500/10 text-amber-300 border border-amber-500/30' : 'bg-transparent text-muted-foreground border border-border'}`}>
                VENCE PRONTO ({soonCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pending')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'pending' ? 'bg-sky-600/10 text-sky-300 border border-sky-600/30' : 'bg-transparent text-muted-foreground border border-border'}`}>
                CONFIRMACIONES PENDIENTES ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('expired')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'expired' ? 'bg-slate-700/20 text-slate-200 border border-slate-700/30' : 'bg-transparent text-muted-foreground border border-border'}`}>
                EXPIRADOS ({subscriptions.filter((s) => s.status === 'expired').length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cancelled')}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${activeTab === 'cancelled' ? 'bg-destructive/10 text-destructive border border-destructive/30' : 'bg-transparent text-muted-foreground border border-border'}`}>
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
              No tienes suscripciones disponibles en este momento.
            </div>
          ) : (
            <>
              <div className="space-y-4 sm:hidden">
                {Object.entries(groupedByProfile).map(([profileName, subs]) => (
                  <div key={profileName} className="overflow-hidden rounded-3xl border border-border bg-[#09090f]/95 shadow-sm">
                    <div className="w-full px-4 py-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-white">{profileName}</p>
                          <p className="text-xs text-muted-foreground">{subs.length} servicios</p>
                        </div>
                        <span className="text-sm font-semibold text-muted-foreground">Ver servicios</span>
                      </div>
                    </div>
                    <div className="border-t border-border bg-slate-950/80 px-4 py-4 space-y-3">
                      {subs.map((subscription) => {
                        const expanded = expandedSubscriptionIds.includes(subscription.id);
                        const ef = editFields[subscription.id] || { name: subscription.profile_name ?? '', pin: subscription.profile_pin ?? '' };
                        const maskEmail = (e?: string | null) => {
                          if (!e) return '-';
                          return e.length <= 3 ? `${e}***` : `${e.slice(0, 3)}***`;
                        };

                        return (
                          <div key={subscription.id} className="py-2">
                            <div className="flex items-center justify-between gap-4">
                              <div>
                                <p className="text-sm font-medium text-white">{subscription.service_name}</p>
                                <p className="text-xs text-muted-foreground">Vence: {formatRenewal(subscription.next_renewal)}</p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button type="button" onClick={() => toggleExpand(subscription.id, subscription)} className="text-sm text-muted-foreground">{expanded ? 'Ocultar' : 'Detalles'}</button>
                                {isSoonRenewal(subscription.next_renewal) && (
                                  <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-300">VENCE PRONTO</span>
                                )}
                                <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(subscription.status)}`}>
                                  {statusLabel(subscription.status)}
                                </span>
                                <Button variant="secondary" size="sm" onClick={() => handleOpenEdit(subscription)}>Editar</Button>
                              </div>
                            </div>

                            {expanded && (
                              <div className="mt-3 rounded-lg border border-border bg-[#071024]/80 p-3 text-sm">
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div>
                                    <p className="text-xs text-muted-foreground">Servicio</p>
                                    <p className="text-sm text-white">{subscription.service_name}</p>
                                  </div>
                                  <div>
                                    <p className="text-xs text-muted-foreground">Estado</p>
                                    <p className="text-sm text-white inline-flex items-center gap-2"><span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadge(subscription.status)}`}>{statusLabel(subscription.status)}</span></p>
                                  </div>
                                  <div>
                                    <p className="text-xs text-muted-foreground">Próxima renovación</p>
                                    <p className="text-sm text-white">{formatRenewal(subscription.next_renewal)}</p>
                                  </div>
                                  <div>
                                    <p className="text-xs text-muted-foreground">Correo (credencial)</p>
                                    <p className="text-sm text-white">{maskEmail(subscription.credential_email)}</p>
                                  </div>
                                  <div>
                                    <p className="text-xs text-muted-foreground">Contraseña (credencial)</p>
                                    <p className="text-sm text-white">{'••••••••'}</p>
                                  </div>
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                  <div className="sm:col-span-2">
                                    <label className="block text-xs text-muted-foreground">Nombre del cliente</label>
                                    <Input value={ef.name} onChange={(e) => handleInlineChange(subscription.id, 'name', e.target.value)} />
                                  </div>
                                  <div>
                                    <label className="block text-xs text-muted-foreground">PIN</label>
                                    <Input value={ef.pin} onChange={(e) => handleInlineChange(subscription.id, 'pin', e.target.value)} />
                                  </div>
                                </div>

                                <div className="mt-3 flex items-center gap-2">
                                  <Button size="sm" onClick={() => handleInlineSave(subscription.id)} disabled={!!ef.saving}>{ef.saving ? 'Guardando...' : 'Guardar'}</Button>
                                  <Button size="sm" variant="ghost" onClick={() => renewToCart(subscription)}>🔄 Renovar servicio</Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="min-w-full divide-y divide-border text-left text-sm">
                  <thead>
                    <tr>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Cliente</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Servicio</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Vence</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Días</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Estado</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {Object.entries(groupedByProfile).map(([profileName, subs]) => (
                      <Fragment key={profileName}>
                        <tr className="bg-[#071024]">
                          <td colSpan={6} className="px-4 py-3 font-medium text-white">{profileName} — {subs.length} servicio(s)</td>
                        </tr>
                        {subs.map((subscription) => {
                          const expanded = expandedSubscriptionIds.includes(subscription.id);
                          const ef = editFields[subscription.id] || { name: subscription.profile_name ?? '', pin: subscription.profile_pin ?? '' };
                          const maskEmail = (e?: string | null) => {
                            if (!e) return '-';
                            return e.length <= 3 ? `${e}***` : `${e.slice(0, 3)}***`;
                          };

                          return (
                            <Fragment key={subscription.id}>
                              <tr className="hover:bg-white/5 transition-colors">
                                <td className="px-4 py-4 text-sm text-white">{subscription.profile_name || 'Sin nombre'}</td>
                                <td className="px-4 py-4 text-sm text-white flex items-center justify-between">
                                  <span>{subscription.service_name}</span>
                                  <button type="button" onClick={() => toggleExpand(subscription.id, subscription)} className="text-sm text-muted-foreground">{expanded ? 'Ocultar' : 'Detalles'}</button>
                                </td>
                                <td className="px-4 py-4 text-sm text-muted-foreground">{formatRenewal(subscription.next_renewal)}</td>
                                <td className="px-4 py-4 text-sm text-muted-foreground">{(() => {
                                  const days = getDaysRemaining(subscription.next_renewal);
                                  return days === null ? '-' : `${days} día(s)`;
                                })()}</td>
                                <td className="px-4 py-4">
                                  <div className="flex items-center gap-2">
                                    {isSoonRenewal(subscription.next_renewal) && (
                                      <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-300">VENCE PRONTO</span>
                                    )}
                                    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(subscription.status)}`}>
                                      {statusLabel(subscription.status)}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-4">
                                  <div className="flex items-center gap-2">
                                    <Button variant="secondary" size="sm" onClick={() => handleOpenEdit(subscription)}>Editar</Button>
                                    <Button size="sm" variant="ghost" onClick={() => renewToCart(subscription)}>🔄 Renovar servicio</Button>
                                  </div>
                                </td>
                              </tr>

                              {expanded && (
                                <tr className="bg-[#071024]/70">
                                  <td colSpan={6} className="px-4 py-3">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                      <div>
                                        <p className="text-xs text-muted-foreground">Servicio</p>
                                        <p className="text-sm text-white">{subscription.service_name}</p>
                                      </div>
                                      <div>
                                        <p className="text-xs text-muted-foreground">Estado</p>
                                        <p className="text-sm text-white inline-flex items-center gap-2"><span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadge(subscription.status)}`}>{statusLabel(subscription.status)}</span></p>
                                      </div>
                                      <div>
                                        <p className="text-xs text-muted-foreground">Próxima renovación</p>
                                        <p className="text-sm text-white">{formatRenewal(subscription.next_renewal)}</p>
                                      </div>
                                      <div>
                                        <p className="text-xs text-muted-foreground">Correo (credencial)</p>
                                        <p className="text-sm text-white">{maskEmail(subscription.credential_email)}</p>
                                      </div>
                                      <div>
                                        <p className="text-xs text-muted-foreground">Contraseña (credencial)</p>
                                        <p className="text-sm text-white">{'••••••••'}</p>
                                      </div>
                                      <div className="sm:col-span-3">
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                                          <div className="sm:col-span-2">
                                            <label className="block text-xs text-muted-foreground">Nombre del cliente</label>
                                            <Input value={ef.name} onChange={(e) => handleInlineChange(subscription.id, 'name', e.target.value)} />
                                          </div>
                                          <div>
                                            <label className="block text-xs text-muted-foreground">PIN</label>
                                            <Input value={ef.pin} onChange={(e) => handleInlineChange(subscription.id, 'pin', e.target.value)} />
                                          </div>
                                          <div className="flex items-end gap-2">
                                            <Button size="sm" onClick={() => handleInlineSave(subscription.id)} disabled={!!ef.saving}>{ef.saving ? 'Guardando...' : 'Guardar'}</Button>
                                            <Button size="sm" variant="ghost" onClick={() => renewToCart(subscription)}>🔄 Renovar servicio</Button>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="glass border border-border sm:rounded-2xl max-w-xl">
          <DialogHeader>
            <DialogTitle>Editar datos del cliente</DialogTitle>
            <DialogDescription>Solo puedes actualizar el nombre del cliente y el pin.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4">
            <div>
              <label className="block text-sm font-medium text-white">Nombre del cliente</label>
              <Input
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
                placeholder="Nombre del cliente"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-white">PIN</label>
              <Input
                value={editPin}
                onChange={(event) => setEditPin(event.target.value)}
                placeholder="PIN del cliente"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={handleCloseModal} type="button">
              Cancelar
            </Button>
            <Button variant="default" onClick={handleSave} disabled={saving} type="button">
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </main>
    </div>
  );
};

export default ResellerDashboard;

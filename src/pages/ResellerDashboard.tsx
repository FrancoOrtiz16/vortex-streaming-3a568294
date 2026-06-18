import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, isValid, parseISO, addDays } from 'date-fns';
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
      return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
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
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    setLoadError(null);

    const [rolesRes, subsRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', user.id),
      supabase
        .from('subscriptions')
        .select('id, profile_name, profile_pin, service_name, status, next_renewal, user_id')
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

  const activeCount = useMemo(
    () => subscriptions.filter((subscription) => subscription.status === 'active').length,
    [subscriptions],
  );

  const soonCount = useMemo(
    () =>
      subscriptions.filter(
        (subscription) =>
          subscription.status === 'active' && isSoonRenewal(subscription.next_renewal),
      ).length,
    [subscriptions],
  );

  const totalServices = useMemo(
    () => new Set(subscriptions.map((subscription) => subscription.service_name || '')).size,
    [subscriptions],
  );

  const handleOpenEdit = (subscription: ResellerSubscription) => {
    setSelectedSubscription(subscription);
    setEditName(subscription.profile_name ?? '');
    setEditPin(subscription.profile_pin ?? '');
    setModalOpen(true);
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

        <section className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Suscripciones activas</p>
            <p className="mt-4 text-4xl font-semibold text-white">{activeCount}</p>
          </div>
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Vencen pronto</p>
            <p className="mt-4 text-4xl font-semibold text-white">{soonCount}</p>
          </div>
          <div className="rounded-3xl border border-border bg-[#09090f]/95 p-6 shadow-sm">
            <p className="text-sm uppercase tracking-[0.3em] text-muted-foreground">Total servicios</p>
            <p className="mt-4 text-4xl font-semibold text-white">{totalServices}</p>
          </div>
        </section>

        <section className="rounded-3xl border border-border bg-[#09090f]/95 p-4 sm:p-6 shadow-lg">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-white">Suscripciones</h2>
              <p className="mt-1 text-sm text-muted-foreground">Listado de suscripciones asignadas a tu cuenta de reseller.</p>
            </div>
          </div>

          {loadError ? (
            <div className="rounded-3xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
              {loadError}
            </div>
          ) : subscriptions.length === 0 ? (
            <div className="rounded-3xl border border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
              No tienes suscripciones disponibles en este momento.
            </div>
          ) : (
            <>
              <div className="space-y-4 sm:hidden">
                {subscriptions.map((subscription) => {
                  const isExpanded = expandedSubscriptionIds.includes(subscription.id);
                  return (
                    <div key={subscription.id} className="overflow-hidden rounded-3xl border border-border bg-[#09090f]/95 shadow-sm">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSubscriptionIds((current) =>
                            current.includes(subscription.id)
                              ? current.filter((id) => id !== subscription.id)
                              : [...current, subscription.id],
                          )
                        }
                        className="w-full px-4 py-4 text-left"
                        aria-expanded={isExpanded}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-white">{subscription.profile_name || 'Sin nombre'}</p>
                            <span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusBadge(subscription.status)}`}>
                              {statusLabel(subscription.status)}
                            </span>
                          </div>
                          <span className="text-sm font-semibold text-muted-foreground">
                            {isExpanded ? 'Ocultar' : 'Ver detalles'}
                          </span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-border bg-slate-950/80 px-4 py-4 space-y-3">
                          <div>
                            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Servicio</p>
                            <p className="mt-1 text-sm text-white">{subscription.service_name}</p>
                          </div>
                          <div>
                            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Vence</p>
                            <p className="mt-1 text-sm text-white">{formatRenewal(subscription.next_renewal)}</p>
                          </div>
                          <div className="pt-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              className="w-full"
                              onClick={() => handleOpenEdit(subscription)}
                            >
                              Editar
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="min-w-full divide-y divide-border text-left text-sm">
                  <thead>
                    <tr>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Cliente</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Servicio</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Vence</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Estado</th>
                      <th className="px-4 py-3 font-medium text-muted-foreground">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {subscriptions.map((subscription) => (
                      <tr key={subscription.id} className="hover:bg-white/5 transition-colors">
                        <td className="px-4 py-4 text-sm text-white">{subscription.profile_name || 'Sin nombre'}</td>
                        <td className="px-4 py-4 text-sm text-white">{subscription.service_name}</td>
                        <td className="px-4 py-4 text-sm text-muted-foreground">{formatRenewal(subscription.next_renewal)}</td>
                        <td className="px-4 py-4">
                          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(subscription.status)}`}>
                            {statusLabel(subscription.status)}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenEdit(subscription)}
                          >
                            Editar
                          </Button>
                        </td>
                      </tr>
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

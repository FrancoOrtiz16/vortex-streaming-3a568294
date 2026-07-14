import { useEffect, useMemo, useState } from 'react';
import { Search, Loader2, Zap, Download } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { ManualSubscriptionModal } from './ManualSubscriptionModal';
import { EditSubscriptionModal } from './EditSubscriptionModal';
import { UserSubscriptionGroupComponent, type UserGroup } from './UserSubscriptionGroupComponent';
import { useReceiptModal } from '@/hooks/useReceiptModal';
import { useSubscriptionsAdminData } from '@/hooks/useSubscriptionsAdminData';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { approvePayment } from '@/services/orderService';
import { exportSubscriptionsToExcel } from '@/lib/subscriptionExcelExport';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { useAuth } from '@/hooks/useAuth';
import { calculateSubscriptionProfit, findProviderCostForSubscription } from '@/lib/subscriptionCostUtils';
import { useOrderSync } from '@/hooks/useOrderSync';
import type { ServiceRowData } from './ServiceRow';
/**
 * AdminSubscriptionsNew — Vista en tabla con filas independientes (Sandboxing).
 * Cada ServiceRow gestiona su propio estado. Si una fila falla, el resto sigue.
 * Características:
 * - Sincronización automática de órdenes a suscripciones
 * - Creación manual de suscripciones
 * - Semáforo automático por vencimiento
 */
export default function AdminSubscriptionsNew() {
  const [approvingSubIds, setApprovingSubIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled'>('all');
  const [pendingRenewalScope, setPendingRenewalScope] = useState<'all' | 'renewals'>('all');
  const MANUAL_MODAL_KEY = 'admin_manual_subscription_modal_open_v1';
  const [showManualModal, setShowManualModal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(MANUAL_MODAL_KEY) === 'true';
  });
  const [exportingExcel, setExportingExcel] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<ServiceRowData | null>(null);
  const receiptModal = useReceiptModal();
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});
  const data = useSubscriptionsAdminData(receiptModal.fetchReceiptAvailability);


  const activeSubscriptionCountByEmail = useMemo(() => {
    const counts: Record<string, number> = {};
    data.rows.forEach((row) => {
      const email = row.credential_email?.trim().toLowerCase();
      if (!email) return;
      if (row.status === 'active' || row.status === 'confirmed') {
        counts[email] = (counts[email] || 0) + 1;
      }
    });
    return counts;
  }, [data.rows]);

  const rowsWithProfit = useMemo(() => {
    return data.rows.map((row) => ({
      ...row,
      profit: calculateSubscriptionProfit(row, data.providerCosts, data.resellerPrices, data.services),
    }));
  }, [data.rows, data.providerCosts, data.resellerPrices, data.services]);

  const { syncing, handleSyncOrders } = useOrderSync(data.fetchAll);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(MANUAL_MODAL_KEY, String(showManualModal));
  }, [showManualModal]);


  const pendingCount = useMemo(
    () => data.rows.filter((r) => r.status === 'pending_approval' || r.status === 'procesando_credenciales').length,
    [data.rows]
  );

  const activeSubscriptionsCount = useMemo(
    () => data.rows.filter((r) => r.status === 'active' || r.status === 'confirmed').length,
    [data.rows]
  );

  const dueSoonCount = useMemo(() => {
    return data.rows.filter((r) => {
      if (r.status !== 'active' && r.status !== 'confirmed') return false;
      if (!r.next_renewal) return false;
      const days = getDaysUntilExpiry(r.next_renewal);
      return days !== null && days <= 7;
    }).length;
  }, [data.rows]);

  const expiredCount = useMemo(
    () => data.rows.filter((r) => r.status === 'expired').length,
    [data.rows]
  );

  const cancelledCount = useMemo(
    () => data.rows.filter((r) => r.status === 'cancelled').length,
    [data.rows]
  );

  const uniqueServicesCount = useMemo(
    () => new Set(data.rows.map((r) => r.service_name)).size,
    [data.rows]
  );

  const statusBadgeClasses = (status?: string | null) => {
    if (status === 'pending_approval' || status === 'procesando_credenciales') {
      return 'bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }
    if (status === 'expired') {
      return 'bg-destructive/15 border border-destructive/30 text-destructive';
    }
    return 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200';
  };

  const formatDate = (value?: string | null) => {
    if (!value) return 'N/A';
    return new Date(value).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' });
  };

  const getInitials = (label: string) => {
    const words = label.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'US';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  };

  const isActiveSubscription = (status?: string | null) => {
    return status === 'active' || status === 'confirmed';
  };

  const { isAdmin } = useAuth();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rowsWithProfit;
    if (filter === 'pending') {
      list = list.filter((r) => r.status === 'pending_approval' || r.status === 'procesando_credenciales');
      if (pendingRenewalScope === 'renewals') {
        list = list.filter((r) => {
          const serviceName = (r.service_name || '').toLowerCase();
          return serviceName.includes('renovación') || serviceName.includes('renovacion');
        });
      }
    }
    if (filter === 'dueSoon') {
      list = list.filter((r) => {
        if (r.status === 'expired' || r.status === 'cancelled') return false;
        if (!r.next_renewal) return false;
        const days = getDaysUntilExpiry(r.next_renewal);
        return days !== null && days <= 7;
      });
    }
    if (filter === 'expired') {
      list = list.filter((r) => r.status === 'expired');
    }
    if (filter === 'cancelled') {
      list = list.filter((r) => r.status === 'cancelled');
    }
    if (q) {
      list = list.filter((r) => {
        const email = r.profile_email || '';
        return (
          r.client_label.toLowerCase().includes(q) ||
          email.toLowerCase().includes(q) ||
          r.service_name.toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [rowsWithProfit, search, filter]);

  const groupedUsers = useMemo(() => {
    const groups = new Map<string, Omit<UserGroup, 'subscriptions' | 'activeSubscriptionCount' | 'anyExpiringSoon' | 'initials'>>();

    filtered.forEach((row) => {
      const existing = groups.get(row.user_id);
      const displayName = row.profile_display_name || row.client_label;
      const email = row.profile_email ?? null;
      if (!existing) {
        groups.set(row.user_id, {
          user_id: row.user_id,
          display_name: displayName,
          email,
        });
      }
    });

    return Array.from(groups.values()).map((group) => {
      const subscriptions = filtered
        .filter((row) => row.user_id === group.user_id)
        .sort((a, b) => (a.service_name || '').localeCompare(b.service_name || ''));
      const activeSubscriptionCount = subscriptions.filter((sub) => isActiveSubscription(sub.status)).length;
      const anyExpiringSoon = subscriptions.some((sub) => {
        if (!sub.next_renewal) return false;
        const days = getDaysUntilExpiry(sub.next_renewal);
        return days !== null && days <= 5;
      });
      return {
        ...group,
        subscriptions,
        activeSubscriptionCount,
        anyExpiringSoon,
        initials: getInitials(group.display_name),
      };
    }).sort((a, b) => a.display_name.localeCompare(b.display_name));
  }, [filtered]);

  const toggleUserExpanded = (userId: string) => {
    setExpandedUsers((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const expandAllUsers = () => {
    const expanded: Record<string, boolean> = {};
    groupedUsers.forEach((group) => {
      expanded[group.user_id] = true;
    });
    setExpandedUsers(expanded);
  };

  const collapseAllUsers = () => {
    setExpandedUsers({});
  };

  const handleEditSubscription = (sub: ServiceRowData) => {
    setEditingSubscription(sub);
  };

  const handleDeleteSubscription = async (subId: string) => {
    if (!window.confirm('¿Eliminar esta suscripción? Esta acción no se puede deshacer.')) return;

    try {
      const { error } = await supabase.from('subscriptions').delete().eq('id', subId);
      if (error) throw error;

      data.setRows((prev) => prev.filter((row) => row.id !== subId));
      toast.success('✅ Suscripción eliminada');
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] delete subscription error:', err);
      toast.error(err?.message || 'Error eliminando suscripción');
    }
  };

  const handleApprovePayment = async (subId: string) => {
    // Guard contra doble click: si ya se está aprobando este id, ignorar.
    if (approvingSubIds.has(subId)) return;
    setApprovingSubIds((prev) => {
      const next = new Set(prev);
      next.add(subId);
      return next;
    });
    try {
      const result = await approvePayment(subId);
      if (result?.error) {
        const errorMsg = typeof result.error === 'string' ? result.error : (result.error as any)?.message || 'Error aprobando pago';
        throw new Error(errorMsg);
      }
      toast.success('Pago aprobado correctamente');
      data.fetchAll();
    } catch (err: any) {
      toast.error(err?.message || 'Error aprobando pago');
    } finally {
      setApprovingSubIds((prev) => {
        const next = new Set(prev);
        next.delete(subId);
        return next;
      });
    }
  };

  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      await exportSubscriptionsToExcel(
        filtered.map((row) => ({
          id: row.id,
          client_label: row.client_label || 'Cliente sin nombre',
          user_id: row.user_id,
          service_name: row.service_name,
          credential_email: row.credential_email,
          credential_password: row.credential_password,
          profile_name: row.profile_name || row.client_label || null,
          next_renewal: row.next_renewal || null,
          created_at: row.last_renewal || null,
          status: row.status,
          price: 0,
        })),
        `suscripciones-streaming-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success('Reporte exportado a Excel');
    } catch (error) {
      console.error('[AdminSubscriptionsNew] export error:', error);
      toast.error('No se pudo exportar el reporte a Excel');
    } finally {
      setExportingExcel(false);
    }
  };

  if (data.loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5 md:space-y-6">
      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground mb-2">Admin</p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Gestión de suscripciones</h1>
          {data.fetchError ? (
            <div className="mt-3 rounded-3xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              <strong>Error:</strong> {data.fetchError}
            </div>
          ) : null}
          <p className="text-xs sm:text-sm text-slate-400 mt-2">
            Sincronización automática de ventas + Creación manual + Semáforo de vencimiento
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type='button'
            onClick={handleSyncOrders}
            disabled={syncing}
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
            title="Sincronizar órdenes completadas con suscripciones"
          >
            {syncing ? (
              <Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin" />
            ) : (
              <Zap className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            )}
            {syncing ? 'Sincronizando...' : 'Sincronizar Órdenes'}
          </button>
          <button
            type='button'
            onClick={handleExportExcel}
            disabled={exportingExcel || filtered.length === 0}
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
            title="Exportar el listado actual a Excel"
          >
            {exportingExcel ? <Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin" /> : <Download className="w-3.5 sm:w-4 h-3.5 sm:h-4" />}
            {exportingExcel ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Suscripciones totales</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{activeSubscriptionsCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Pendientes</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{pendingCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Vencen en 7 días</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{dueSoonCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Servicios distintos</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{uniqueServicesCount}</p>
        </div>
      </div>

      <div className="relative w-full md:max-w-md">
        <Search className="absolute left-3 sm:left-4 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cliente o servicio..."
          className="w-full rounded-3xl border border-border bg-secondary/70 py-2 sm:py-3 pl-10 sm:pl-12 pr-3 sm:pr-4 text-xs sm:text-sm text-white outline-none focus:border-primary transition"
        />
      </div>

      <div className="flex justify-end mb-2">
        <button
          type="button"
          onClick={() => setShowManualModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-semibold transition"
        >
          <span>+ Nueva suscripción manual</span>
        </button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2 overflow-x-auto pb-2 md:pb-0">
          <button
            type="button"
            onClick={expandAllUsers}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Expandir todo
          </button>
          <button
            type="button"
            onClick={collapseAllUsers}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Contraer todo
          </button>
        </div>
        <div className="flex flex-col gap-3 sm:gap-2 sm:flex-row sm:items-center">
          {filter === 'pending' && (
            <div className="inline-flex rounded-3xl border border-white/10 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setPendingRenewalScope('all')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'all'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Todos los pendientes
              </button>
              <button
                type="button"
                onClick={() => setPendingRenewalScope('renewals')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'renewals'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Solo renovaciones
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 sm:gap-2 overflow-x-auto pb-2 md:pb-0">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.3)]'
                  : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              Todas ({data.rows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('dueSoon')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'dueSoon'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                  : 'bg-amber-500/10 border border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
              }`}
            >
              Vence pronto ({dueSoonCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center gap-1.5 sm:gap-2 flex-shrink-0 whitespace-nowrap ${
                filter === 'pending'
                  ? 'bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                  : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              Confirmaciones Pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('expired')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'expired'
                  ? 'bg-gray-600 text-white shadow-[0_0_20px_rgba(75,85,99,0.35)]'
                  : 'bg-gray-500/10 border border-gray-500/30 text-gray-300 hover:bg-gray-500/20'
              }`}
            >
              Expirados ({expiredCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('cancelled')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'cancelled'
                  ? 'bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.35)]'
                  : 'bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20'
              }`}
            >
              Cancelados ({cancelledCount})
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {groupedUsers.map((group) => (
          <UserSubscriptionGroupComponent
            key={group.user_id}
            group={group}
            isOpen={Boolean(expandedUsers[group.user_id])}
            onToggleExpand={toggleUserExpanded}
            statusBadgeClasses={statusBadgeClasses}
            formatDate={formatDate}
            openReceiptModal={receiptModal.openReceiptModal}
            onEditSubscription={handleEditSubscription}
            onDeleteSubscription={handleDeleteSubscription}
            onApprovePayment={handleApprovePayment}
            isAdmin={isAdmin}
            approvingSubIds={approvingSubIds}
          />
        ))}
        {groupedUsers.length === 0 && (
          <div className="text-center py-6 sm:py-8 text-xs sm:text-sm text-muted-foreground rounded-2xl border border-white/10 bg-black/40">
            No se encontraron suscripciones.
          </div>
        )}
      </div>

      {/* Modal de Nueva Suscripción Manual */}
      <ManualSubscriptionModal
        isOpen={showManualModal}
        onClose={() => setShowManualModal(false)}
        onSuccess={() => {
          setShowManualModal(false);
          data.fetchAll();
        }}
        services={data.services}
      />

      <EditSubscriptionModal
        isOpen={editingSubscription !== null}
        subscription={editingSubscription}
        onClose={() => setEditingSubscription(null)}
        onSuccess={() => {
          setEditingSubscription(null);
          data.fetchAll();
        }}
      />

      <ReceiptPreviewModal
        isOpen={receiptModal.receiptModalOpen}
        loading={receiptModal.receiptModalLoading}
        error={receiptModal.receiptModalError}
        receiptUrl={receiptModal.selectedReceiptUrl}
        ownerLabel={receiptModal.receiptOwnerLabel}
        deleting={receiptModal.deletingReceipt}
        onClose={receiptModal.closeReceiptModal}
        onDelete={receiptModal.handleDeleteReceipt}
      />
    </div>
  );
}
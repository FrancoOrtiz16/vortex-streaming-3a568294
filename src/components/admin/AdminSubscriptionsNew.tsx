import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Zap, Download } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ManualSubscriptionModal } from './ManualSubscriptionModal';
import { EditSubscriptionModal } from './EditSubscriptionModal';
import { TransferSubscriptionModal } from './TransferSubscriptionModal';
import { UserSubscriptionGroupComponent, type UserGroup } from './UserSubscriptionGroupComponent';
import { useReceiptModal } from '@/hooks/useReceiptModal';
import { useSubscriptionsAdminData } from '@/hooks/useSubscriptionsAdminData';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { SubscriptionKpiCards } from './SubscriptionKpiCards';
import { SubscriptionFiltersBar } from './SubscriptionFiltersBar';
import { approvePayment } from '@/services/orderService';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { useAuth } from '@/hooks/useAuth';
import { calculateSubscriptionProfit, findProviderCostForSubscription } from '@/lib/subscriptionCostUtils';
import { useOrderSync } from '@/hooks/useOrderSync';
import type { ServiceRowData } from '@/types/serviceRowData';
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
  const deletingSubIdsRef = useRef<Set<string>>(new Set());
  // Atajos desde el inicio y la cabecera del panel: ?q= (buscador),
  // ?filtro=vence (vencen pronto) y ?nueva=1 (crear suscripción manual).
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [filter, setFilter] = useState<'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled' | 'waitingReplacement'>(() =>
    searchParams.get('filtro') === 'vence' ? 'dueSoon' : searchParams.get('filtro') === 'pagos' ? 'pending' : 'all',
  );
  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setSearch(q);
    const f = searchParams.get('filtro');
    if (f === 'vence') setFilter('dueSoon');
    if (f === 'pagos') setFilter('pending');
    if (searchParams.get('nueva') === '1') {
      setShowManualModal(true);
      const next = new URLSearchParams(searchParams);
      next.delete('nueva');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [pendingRenewalScope, setPendingRenewalScope] = useState<'all' | 'renewals'>('all');
  const MANUAL_MODAL_KEY = 'admin_manual_subscription_modal_open_v1';
  const [showManualModal, setShowManualModal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(MANUAL_MODAL_KEY) === 'true';
  });
  const [exportingExcel, setExportingExcel] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<ServiceRowData | null>(null);
  const [transferringSubscription, setTransferringSubscription] = useState<ServiceRowData | null>(null);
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
    return data.rows.map((row) => {
      const resolvedAccountEmail = data.decryptedEmailBySubId[row.id] ?? null;
      const profit = calculateSubscriptionProfit(
        row,
        data.providerCosts,
        data.resellerPrices,
        data.services,
        data.comboItems,
        resolvedAccountEmail
      );
      return { ...row, profit };
    });
  }, [data.rows, data.providerCosts, data.resellerPrices, data.services, data.comboItems, data.decryptedEmailBySubId]);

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

  const waitingReplacementCount = useMemo(
    () => data.rows.filter((r) => r.status === 'esperando_reposicion').length,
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
    // UTC, no America/Caracas: el resto del admin (Excel, resellerUtils)
    // ya formatea fechas en UTC — usar una zona distinta acá podía mostrar
    // un día distinto para la misma suscripción según la pantalla.
    return new Date(value).toLocaleDateString('es-VE', { timeZone: 'UTC' });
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
    if (filter === 'waitingReplacement') {
      list = list.filter((r) => r.status === 'esperando_reposicion');
    }
    if (q) {
      list = list.filter((r) => {
        const email = r.profile_email || '';
        const credentialEmail = data.decryptedEmailBySubId[r.id] || '';
        // Un combo no tiene credential_email propio: sus correos viven en
        // combo_subscription_items, uno por cada servicio incluido.
        const comboEmails = data.comboCredentialEmailsBySubId[r.id] || [];
        return (
          r.client_label.toLowerCase().includes(q) ||
          email.toLowerCase().includes(q) ||
          credentialEmail.toLowerCase().includes(q) ||
          comboEmails.some((comboEmail) => comboEmail.toLowerCase().includes(q)) ||
          r.service_name.toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [rowsWithProfit, search, filter, data.decryptedEmailBySubId, data.comboCredentialEmailsBySubId]);

  const groupedUsers = useMemo(() => {
    // Agrupar en un solo paso (antes se recorría `filtered` completo una
    // vez por usuario único vía .filter(), O(n·usuarios) — con la tabla de
    // suscripciones creciendo, cada tecla tipeada en el buscador se pone
    // más lento sin necesidad).
    const groups = new Map<string, Omit<UserGroup, 'activeSubscriptionCount' | 'anyExpiringSoon' | 'initials'>>();

    filtered.forEach((row) => {
      const existing = groups.get(row.user_id);
      if (existing) {
        existing.subscriptions.push(row);
        return;
      }
      groups.set(row.user_id, {
        user_id: row.user_id,
        display_name: row.profile_display_name || row.client_label,
        email: row.profile_email ?? null,
        subscriptions: [row],
      });
    });

    return Array.from(groups.values()).map((group) => {
      const subscriptions = [...group.subscriptions].sort((a, b) => (a.service_name || '').localeCompare(b.service_name || ''));
      const activeSubscriptionCount = subscriptions.filter((sub) => isActiveSubscription(sub.status)).length;
      const anyExpiringSoon = subscriptions.some((sub) => {
        if (sub.status === 'expired' || sub.status === 'cancelled') return false;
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

  const handleTransferSubscription = (sub: ServiceRowData) => {
    setTransferringSubscription(sub);
  };

  const handleDeleteSubscription = async (subId: string) => {
    // Guard contra doble click/doble confirm mientras la primera request
    // sigue en vuelo (mismo criterio que handleApprovePayment más abajo).
    if (deletingSubIdsRef.current.has(subId)) return;
    if (!window.confirm('¿Eliminar esta suscripción? Esta acción no se puede deshacer.')) return;
    deletingSubIdsRef.current.add(subId);

    try {
      // combo_subscription_items no tiene ON DELETE CASCADE hacia
      // subscriptions (ver supabase/migrations) — sin este paso, borrar un
      // combo dejaba sus ítems huérfanos, marcando el cupo del proveedor
      // como ocupado para siempre sin ninguna pantalla que los mostrara.
      const { error: comboItemsError } = await supabase
        .from('combo_subscription_items')
        .delete()
        .eq('subscription_id', subId);
      if (comboItemsError) throw comboItemsError;

      const { error } = await supabase.from('subscriptions').delete().eq('id', subId);
      if (error) throw error;

      data.setRows((prev) => prev.filter((row) => row.id !== subId));
      toast.success('✅ Suscripción eliminada');
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] delete subscription error:', err);
      toast.error(err?.message || 'Error eliminando suscripción');
    } finally {
      deletingSubIdsRef.current.delete(subId);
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
      // Import dinámico: exceljs es una librería pesada que solo hace
      // falta cuando se clickea este botón, no en cada carga de la
      // pantalla de Suscripciones.
      const { exportSubscriptionsToExcel } = await import('@/lib/subscriptionExcelExport');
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
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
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
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-[linear-gradient(135deg,#22C55E,#158a44)] text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
            title="Exportar el listado actual a Excel"
          >
            {exportingExcel ? <Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin" /> : <Download className="w-3.5 sm:w-4 h-3.5 sm:h-4" />}
            {exportingExcel ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>
      </div>

      <SubscriptionKpiCards
        activeSubscriptionsCount={activeSubscriptionsCount}
        pendingCount={pendingCount}
        dueSoonCount={dueSoonCount}
        uniqueServicesCount={uniqueServicesCount}
      />

      <div className="flex justify-end mb-2">
        <button
          type="button"
          onClick={() => setShowManualModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] text-primary-foreground text-xs sm:text-sm font-semibold transition"
        >
          <span>+ Nueva suscripción manual</span>
        </button>
      </div>

      <SubscriptionFiltersBar
        search={search}
        onSearchChange={setSearch}
        filter={filter}
        onFilterChange={setFilter}
        pendingRenewalScope={pendingRenewalScope}
        onPendingRenewalScopeChange={setPendingRenewalScope}
        totalCount={data.rows.length}
        dueSoonCount={dueSoonCount}
        pendingCount={pendingCount}
        expiredCount={expiredCount}
        cancelledCount={cancelledCount}
        waitingReplacementCount={waitingReplacementCount}
        onExpandAll={expandAllUsers}
        onCollapseAll={collapseAllUsers}
      />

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
            onTransferSubscription={handleTransferSubscription}
            isAdmin={isAdmin}
            approvingSubIds={approvingSubIds}
            promoCodeTextById={data.promoCodeTextById}
            recentApprovalBySubId={data.recentApprovalBySubId}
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

      <TransferSubscriptionModal
        isOpen={transferringSubscription !== null}
        subscription={transferringSubscription}
        onClose={() => setTransferringSubscription(null)}
        onSuccess={() => {
          setTransferringSubscription(null);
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
import { useEffect, useState } from 'react';
import { fetchAdminMessage, renderAdminMessage } from '@/lib/adminMessageTemplates';
import { Check, ChevronDown, Eye, Pencil, Trash2, MessageCircle, ArrowRightLeft, Loader2 } from 'lucide-react';
import { getServiceStyles } from '@/lib/serviceStyles';
import { toast } from 'sonner';
import { getDaysUntilExpiry, formatUTCDateLong, isFrozenSubscriptionStatus } from '@/lib/trafficLightUtils';
import { supabase } from '@/integrations/supabase/client';
import { isUserReseller } from '@/lib/userRoles';
import { pickMessagingPhone, usesSubscriptionContact } from '@/lib/messagingPhone';
import type { ServiceRowData } from '@/types/serviceRowData';
import { isRecentApproval, RECENT_APPROVAL_HOURS, RECENT_APPROVAL_MS, type RecentApproval } from '@/lib/recentApproval';
import { formatComboAccounts } from '@/lib/comboCredentialChanges';
import { fetchComboAccess } from '@/lib/comboAccess';

export type UserGroup = {
  user_id: string;
  display_name: string;
  email: string | null;
  subscriptions: ServiceRowData[];
  activeSubscriptionCount: number;
  anyExpiringSoon: boolean;
  initials: string;
  /** Días al vencimiento más cercano (sin contar expiradas, canceladas ni
   * congeladas); null si ninguna tiene fecha. Ordena la lista y arma la
   * etiqueta "Vence en N días". */
  soonestDays: number | null;
  /** Pagos o renovaciones esperando aprobación. */
  pendingCount: number;
};

export interface SubscriptionReminderContext {
  is_reseller: boolean;
  is_combo: boolean;
  owner_name: string | null;
  owner_email: string | null;
  owner_phone: string | null;
  client_phone: string | null;
  profile_name: string | null;
  next_renewal: string | null;
  status: string;
  service_name: string;
  access: { service_name: string; credential_email: string }[];
  templates: Partial<Record<'renewal_reminder' | 'expired', string>>;
}

interface UserSubscriptionGroupProps {
  group: UserGroup;
  isOpen: boolean;
  onToggleExpand: (userId: string) => void;
  /** Ya no se usa: el estado se muestra en español con sus propios colores. */
  statusBadgeClasses?: (status?: string | null) => string;
  formatDate: (value?: string | null) => string;
  openReceiptModal?: (subscriptionId?: string, userId?: string, label?: string) => void;
  onEditSubscription: (sub: ServiceRowData) => void;
  onDeleteSubscription?: (subId: string) => void;
  onApprovePayment?: (subId: string) => void;
  onTransferSubscription?: (sub: ServiceRowData) => void;
  loadSupportReminder?: (subscriptionId: string) => Promise<SubscriptionReminderContext>;
  onReviewComboMargin?: (sub: ServiceRowData) => void;
  isAdmin: boolean;
  approvingSubIds?: Set<string>;
  /** promo_code_id → código (para mostrar qué código promocional se usó, si aplica). */
  promoCodeTextById?: Record<string, string>;
  /** Última aprobación de cada suscripción, para la marca "Aprobado" / "Renovado" de las últimas 24 h. */
  recentApprovalBySubId?: Record<string, RecentApproval>;
}

export function UserSubscriptionGroupComponent({
  group,
  isOpen,
  onToggleExpand,
  formatDate,
  openReceiptModal,
  onEditSubscription,
  onDeleteSubscription,
  onApprovePayment,
  onTransferSubscription,
  onReviewComboMargin,
  loadSupportReminder,
  isAdmin,
  approvingSubIds,
  promoCodeTextById,
  recentApprovalBySubId,
}: UserSubscriptionGroupProps) {
  const avatarPalette = ['#2F6FED', '#8B5CF6', '#EF4444', '#F59E0B', '#22C55E'];
  const avatarSeed = `${group.user_id || ''}${group.display_name || ''}`;
  const avatarIndex = Array.from(avatarSeed).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarPalette.length;
  const avatarBackgroundColor = avatarPalette[avatarIndex];
  const [, updateClock] = useState(0);
  const now = Date.now();
  const recentApprovalOf = (subId: string) => {
    const approval = recentApprovalBySubId?.[subId];
    return isRecentApproval(approval, now) ? approval : null;
  };
  const recentApprovals = group.subscriptions.flatMap((sub) => {
    const approval = recentApprovalOf(sub.id);
    return approval ? [approval] : [];
  });
  const recentApprovalCount = recentApprovals.length;
  const nextExpiration = recentApprovals.reduce((earliest, approval) =>
    Math.min(earliest, Date.parse(approval.at) + RECENT_APPROVAL_MS), Infinity);
  useEffect(() => {
    if (!Number.isFinite(nextExpiration)) return;
    const timer = setTimeout(() => updateClock((tick) => tick + 1), Math.max(0, nextExpiration - Date.now()));
    return () => clearTimeout(timer);
  }, [nextExpiration]);

  // La tabla y las tarjetas usan el mismo aviso por suscripción.
  const notifyWhatsApp = async (sub: ServiceRowData) => {
    let accessEmails: string[];
    let support: SubscriptionReminderContext | undefined;
    let isReseller: boolean;
    try {
      if (loadSupportReminder) {
        support = await loadSupportReminder(sub.id);
        accessEmails = support.is_combo ? formatComboAccounts(support.access)
          : support.access.map((item) => item.credential_email).filter(Boolean);
        isReseller = support.is_reseller;
      } else {
        if (sub.is_combo) {
          accessEmails = formatComboAccounts(await fetchComboAccess(sub.id));
        } else {
          const { data, error } = await supabase.rpc('get_subscription_credentials', { _subscription_id: sub.id });
          if (error) throw error;
          const row = Array.isArray(data) ? data[0] : data;
          accessEmails = row?.credential_email ? [row.credential_email] : [];
        }
        isReseller = await isUserReseller(group.user_id);
      }
    } catch {
      toast.error('No se pudieron consultar los datos para el recordatorio.');
      return;
    }

    const ownerEmail = support ? support.owner_email : group.email;
    const clientName = usesSubscriptionContact(ownerEmail)
      ? (support ? support.profile_name : sub.profile_name)?.trim() || 'Cliente'
      : (support ? support.owner_name : group.display_name) || ownerEmail || 'Cliente';
    const serviceName = (support ? support.service_name : sub.service_name) || 'tu servicio';
    const status = support ? support.status : sub.status;
    const isWaitingReplacement = status === 'esperando_reposicion';
    const nextRenewal = support ? support.next_renewal : sub.next_renewal;
    const destinationPath = isReseller ? '/reseller' : '/dashboard';
    const daysLeft = nextRenewal
      ? getDaysUntilExpiry(nextRenewal)
      : null;

    const expiryDate = nextRenewal
      ? formatUTCDateLong(nextRenewal)
      : 'proximamente';

    // Si la suscripción está en pausa por reposición, no incluir fecha de expiración
    const accountLines = accessEmails.length ? accessEmails.map((email) => `🔸 ${email}`).join('\n') : '🔸 Sin correo registrado';
    const credentialLine = isWaitingReplacement ? accountLines
      : `${accountLines}${accessEmails.length > 1 ? '\n' : ' | '}🗓️ Exp: ${expiryDate}`;

    const when = isWaitingReplacement ? 'está en espera de reposición'
      : daysLeft === null ? 'está por vencer'
        : daysLeft <= 0 ? (daysLeft === 0 ? 'vence hoy' : 'ya venció')
          : daysLeft === 1 ? 'vence mañana' : `vence en ${daysLeft} días`;
    let message: string;
    try {
      const type = !isWaitingReplacement && (status === 'expired' || (daysLeft !== null && daysLeft < 0))
        ? 'expired' : 'renewal_reminder';
      const values = {
        combo_access: (support ? support.is_combo : sub.is_combo) ? 'true' : '', cliente: clientName, servicio: serviceName,
        fecha: isWaitingReplacement ? '' : expiryDate, vencimiento: when, correo: accessEmails.join('\n'), cuentas: credentialLine,
        enlace: `https://vortexstreaming.online${destinationPath}`,
      };
      message = support ? renderAdminMessage(type, support.templates[type], values) : await fetchAdminMessage(type, values);
    } catch {
      toast.error('No se pudo cargar la plantilla del recordatorio.');
      return;
    }

    // Regla compartida con EditSubscriptionModal
    // (src/lib/messagingPhone.ts): client_phone solo manda
    // para la cuenta especializada; a un reseller siempre se
    // le escribe a su propio teléfono, no al de su cliente.
    const rawPhone = pickMessagingPhone({
      ownerEmail,
      ownerIsReseller: isReseller,
      clientPhone: support ? support.client_phone : sub.client_phone,
      accountPhone: support ? support.owner_phone : sub.phone || sub.profile_phone,
    });
    const encoded = encodeURIComponent(message);

    const normalizePhone = (raw: string): string => {
      let p = raw.replace(/[\s\-().+]/g, '');
      if (p.startsWith('04') || p.startsWith('02')) {
        p = '58' + p.slice(1);
      }
      if (p.startsWith('4') && p.length === 10) {
        p = '58' + p;
      }
      return p;
    };

    const buildUrl = () => {
      if (!rawPhone) {
        return 'whatsapp://send?text=' + encoded;
      }
      const phone = normalizePhone(rawPhone);
      return 'whatsapp://send?phone=' + phone + '&text=' + encoded;
    };

    if (support && (!rawPhone || !/^\d{7,15}$/.test(normalizePhone(rawPhone)))) {
      toast.error('El cliente no tiene un teléfono válido para WhatsApp.');
      return;
    }
    const url = buildUrl();
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => document.body.removeChild(a), 500);
  };

  // Datos de cada fila, compartidos por la tabla (computadora) y las
  // tarjetas (celular).
  const rowInfo = (sub: ServiceRowData) => {
    const isWaitingReplacement = sub.status === 'esperando_reposicion';
    const isFrozen = isFrozenSubscriptionStatus(sub.status);
    // Renovación pendiente: la fila ya existía y el cliente pagó
    // por adelantado. NO es una compra nueva — al aprobar se
    // suman los días del plan sobre el vencimiento vigente.
    const isPendingRenewal =
      sub.status === 'pending_approval' && Boolean(sub.renewal_requested_at || sub.last_renewal);
    const days = (!isFrozen || isPendingRenewal) && sub.next_renewal
      ? getDaysUntilExpiry(sub.next_renewal)
      : null;
    const isTerminal = sub.status === 'cancelled' || sub.status === 'expired';
    const isSoon = !isTerminal && days !== null && days <= 5;
    const isPending = sub.status === 'pending_approval' || sub.status === 'procesando_credenciales';
    const statusLabel = isWaitingReplacement
      ? 'Esperando reposición'
      : sub.status === 'procesando_credenciales' ? 'Credenciales pendientes'
      : isPending
        ? 'Pago pendiente'
        : sub.status === 'active'
          ? 'Activa'
          : sub.status === 'confirmed'
            ? 'Confirmada'
            : sub.status === 'expired'
              ? 'Expirada'
              : sub.status === 'cancelled'
                ? 'Cancelada'
                : (sub.status?.replace(/_/g, ' ') || 'Desconocido');
    const statusClass = isPending || isWaitingReplacement
      ? 'bg-amber-400/[0.12] text-amber-300'
      : isTerminal
        ? 'bg-white/[0.06] text-[#647086]'
        : 'bg-emerald-400/[0.12] text-emerald-400';
    return { isWaitingReplacement, isFrozen, isPendingRenewal, days, isTerminal, isSoon, isPending, statusLabel, statusClass };
  };
  type RowInfo = ReturnType<typeof rowInfo>;

  const daysBadge = (info: RowInfo) => {
    if (info.isFrozen && !info.isPendingRenewal) return <span className="text-xs text-[#647086]">—</span>;
    if (info.days === null) return <span className="text-xs text-[#647086]">Sin fecha</span>;
    if (info.isTerminal) return <span className="font-display text-[13px] font-bold text-[#647086]">{info.days} d</span>;
    if (info.days <= 0) return <span className="font-display text-[13px] font-bold text-rose-400">{info.days === 0 ? 'Hoy' : 'Vencida'}</span>;
    return (
      <span className={`font-display text-[13px] font-bold ${info.days <= 7 ? 'text-amber-400' : 'text-emerald-400'}`}>
        {info.days} {info.days === 1 ? 'día' : 'días'}
      </span>
    );
  };

  const serviceTile = (name: string) => {
    const { accent } = getServiceStyles(name);
    const letters = (name || 'SV').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    return (
      <span
        className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] font-display text-[11px] font-bold"
        style={{ background: `${accent}2e`, color: accent }}
      >
        {letters}
      </span>
    );
  };

  const serviceBadges = (sub: ServiceRowData, info: RowInfo) => {
    const approval = recentApprovalOf(sub.id);
    const approvedAt = approval
      ? new Date(approval.at).toLocaleString('es-VE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Caracas' })
      : '';
    return (
      <>
        {approval && (
          <span
            title={`${approval.kind === 'renewed' ? 'Renovación aprobada' : 'Pago aprobado'} el ${approvedAt}. La marca se quita sola a las ${RECENT_APPROVAL_HOURS} h.`}
            className="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[9px] font-semibold uppercase text-emerald-200"
          >
            {approval.kind === 'renewed' ? '✅ Renovado' : '✅ Aprobado'}
          </span>
        )}
        {info.isPendingRenewal && (
          <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[9px] font-semibold uppercase text-sky-200">
            Renovación
          </span>
        )}
        {sub.promo_code_id && (
          <span
            title={promoCodeTextById?.[sub.promo_code_id] ? `Código: ${promoCodeTextById[sub.promo_code_id]}` : undefined}
            className="rounded-full border border-fuchsia-400/30 bg-fuchsia-500/15 px-2 py-0.5 text-[9px] font-semibold uppercase text-fuchsia-200"
          >
            🎁 {promoCodeTextById?.[sub.promo_code_id] || 'Código promo'}
            {typeof sub.discount_percentage === 'number' ? ` (${sub.discount_percentage}%)` : ''}
          </span>
        )}
        {sub.is_trial && (
          <span
            title="No cuenta como venta hasta que se renueve pagada"
            className="rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2 py-0.5 text-[9px] font-semibold uppercase text-cyan-200"
          >
            🎓 Prueba gratuita
          </span>
        )}
      </>
    );
  };

  const profitLine = (sub: ServiceRowData, info: RowInfo) => {
    if (!isAdmin) return null;
    const showPending = !info.isTerminal && !info.isPending;
    const review = isAdmin && sub.is_combo && onReviewComboMargin && (showPending || typeof sub.profit === 'number') && (
        <button
          type="button"
          className="text-left text-[11px] font-medium text-sky-400 hover:underline"
          onClick={() => onReviewComboMargin(sub)}
        >
          Revisar costos
        </button>
      );
    if (typeof sub.profit === 'number') {
      const cents = Math.round(Math.abs(sub.profit) * 100);
      const sign = cents === 0 ? '' : sub.profit > 0 ? '+' : '-';
      const color = cents === 0 ? 'text-muted-foreground' : sub.profit > 0 ? 'text-emerald-400' : 'text-destructive';
      return (
        <>
          <span className={`block text-[11px] font-semibold ${color}`}>
            {sub.profit_is_estimated ? 'Ganancia estimada' : 'Ganancia'} {sign}${(cents / 100).toFixed(2)}
          </span>
          {review}
        </>
      );
    }
    if (!showPending || (!sub.is_combo && !sub.service_id)) return null;
    const pendingLabel = sub.profit_revenue_pending ? 'Conversión a USD pendiente' : 'Ganancia pendiente';
    return (
      <>
        <span className="block text-[11px] font-medium text-muted-foreground">
          {sub.is_combo ? pendingLabel : 'Ganancia sin clasificar'}
        </span>
        {review}
      </>
    );
  };

  // Botón principal según el caso: aprobar el pago o avisar por WhatsApp.
  const primaryAction = (sub: ServiceRowData, info: RowInfo, wide = false) => {
    if (sub.status === 'procesando_credenciales' && !isAdmin) {
      return <button type="button" className="admin-btn primary" onClick={() => onEditSubscription(sub)}>Asignar credenciales</button>;
    }
    if (info.isPending && onApprovePayment) {
      const approve = onApprovePayment;
      const approving = approvingSubIds?.has(sub.id) ?? false;
      const awaitingCredentials = sub.status === 'procesando_credenciales';
      return (
        <button
          type="button"
          onClick={() => !approving && approve(sub.id)}
          disabled={approving}
          aria-busy={approving}
          title={awaitingCredentials ? 'Confirmar entrega de credenciales' : 'Aprobar pago y activar suscripción'}
          className={`inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-emerald-400/35 bg-emerald-400/[0.14] px-3 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/25 disabled:cursor-not-allowed disabled:opacity-50 ${wide ? 'flex-1' : ''}`}
        >
          {approving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {approving ? 'Guardando…' : awaitingCredentials ? 'Marcar entregado'
            : !isAdmin ? 'Revisar pago' : ((info.isPendingRenewal || sub.last_renewal) ? 'Aprobar renovación' : 'Aprobar pago')}
        </button>
      );
    }
    const canNotify = loadSupportReminder ? ['active', 'confirmed', 'esperando_reposicion', 'expired'].includes(sub.status ?? '') : info.isSoon;
    if (canNotify) {
      return (
        <button
          type="button"
          onClick={() => notifyWhatsApp(sub)}
          title="Notificar por WhatsApp"
          className={`inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-amber-400/35 bg-amber-400/[0.12] px-3 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20 ${wide ? 'flex-1' : ''}`}
        >
          <MessageCircle className="h-3.5 w-3.5" />
          Avisar
        </button>
      );
    }
    return wide ? <span className="flex-1" /> : null;
  };

  const iconBtn = 'grid h-8 w-8 shrink-0 place-items-center rounded-[9px] border border-[#283042] bg-white/[0.03] text-slate-300 transition hover:bg-white/[0.08] hover:text-white';
  const iconActions = (sub: ServiceRowData) => (
    <>
      {openReceiptModal && <button type="button" onClick={() => openReceiptModal(sub.id, sub.user_id, sub.client_label)} className={iconBtn} title="Ver comprobante" aria-label="Ver comprobante">
        <Eye className="h-4 w-4" />
      </button>}
      <button type="button" onClick={() => onEditSubscription(sub)} className={iconBtn} title={isAdmin ? "Editar" : "Ver detalles"} aria-label={isAdmin ? "Editar" : "Ver detalles"}>
        <Pencil className="h-4 w-4" />
      </button>
      {onTransferSubscription && <button type="button" onClick={() => onTransferSubscription(sub)} className={iconBtn} title="Transferir a otro usuario" aria-label="Transferir a otro usuario">
        <ArrowRightLeft className="h-4 w-4" />
      </button>}
      {onDeleteSubscription && <button
        type="button"
        onClick={() => onDeleteSubscription(sub.id)}
        className={`${iconBtn} hover:border-rose-400/40 hover:text-rose-400`}
        title="Eliminar"
        aria-label="Eliminar"
      >
        <Trash2 className="h-4 w-4" />
      </button>}
    </>
  );

  const comboAccessButton = (sub: ServiceRowData) => (
    <button
      type="button"
      onClick={() => onEditSubscription(sub)}
      className="text-xs font-medium text-sky-300 hover:underline"
      aria-label={`Ver accesos de ${sub.service_name}`}
    >
      {sub.combo_access_count ? `Ver ${sub.combo_access_count} ${sub.combo_access_count === 1 ? 'acceso' : 'accesos'}` : 'Ver accesos del combo'}
    </button>
  );

  const soon = group.soonestDays;

  return (
    <div className="overflow-hidden rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]">
      {/* Toda la fila abre y cierra el cliente. */}
      <button
        type="button"
        onClick={() => onToggleExpand(group.user_id)}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-white/[0.02] sm:px-4"
      >
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white"
          style={{ backgroundColor: avatarBackgroundColor }}
        >
          {group.initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">{group.display_name}</span>
          <span className="block truncate text-xs text-[#647086]">{group.email || 'No disponible'}</span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {group.pendingCount > 0 && (
            <span className="whitespace-nowrap rounded-full bg-amber-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
              {group.pendingCount} {group.pendingCount === 1 ? 'pago por aprobar' : 'pagos por aprobar'}
            </span>
          )}
          {recentApprovalCount > 0 && (
            <span
              title={`Aprobadas o renovadas en las últimas ${RECENT_APPROVAL_HOURS} h: revisá sus credenciales`}
              className="hidden whitespace-nowrap rounded-full bg-emerald-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400 sm:inline"
            >
              ✅ {recentApprovalCount} {recentApprovalCount === 1 ? 'recién aprobada' : 'recién aprobadas'}
            </span>
          )}
          {soon !== null && soon <= 7 && (
            <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${soon <= 0 ? 'bg-rose-400/[0.12] text-rose-400' : 'bg-amber-400/[0.12] text-amber-400'}`}>
              {soon <= 0 ? 'Vence hoy' : `Vence en ${soon} ${soon === 1 ? 'día' : 'días'}`}
            </span>
          )}
          <span className="hidden whitespace-nowrap rounded-full bg-white/5 px-2.5 py-0.5 text-[11px] font-semibold text-[#98a1b3] sm:inline">
            {group.activeSubscriptionCount} {group.activeSubscriptionCount === 1 ? 'servicio' : 'servicios'}
          </span>
          <ChevronDown className={`h-4 w-4 text-[#647086] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {isOpen && (
        <div className="border-t border-[#1c2230]">
          {/* Computadora: tabla */}
          <div className="hidden max-h-[70vh] overflow-y-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.12em] text-[#647086]">
                  <th className="px-4 py-2.5 font-semibold">Servicio</th>
                  <th className="px-4 py-2.5 font-semibold">Estado</th>
                  <th className="px-4 py-2.5 font-semibold">Renovación</th>
                  <th className="px-4 py-2.5 font-semibold">Credenciales</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {group.subscriptions.map((sub) => {
                  const info = rowInfo(sub);
                  return (
                    <tr key={sub.id} className={`border-t border-[#1c2230] ${info.isTerminal ? 'opacity-70' : ''}`}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {serviceTile(sub.service_name)}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-semibold text-white" title={isAdmin && sub.service_id ? `ID del servicio: ${sub.service_id}` : undefined}>
                                {sub.service_name}
                              </span>
                              {serviceBadges(sub, info)}
                            </div>
                            {profitLine(sub, info)}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${info.statusClass}`}>{info.statusLabel}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-xs text-[#98a1b3]">{info.isFrozen && !info.isPendingRenewal ? '—' : formatDate(sub.next_renewal)}</div>
                        {daysBadge(info)}
                        {info.isPendingRenewal && (
                          <span className="block text-[10px] text-sky-300/80">Vencimiento actual — al aprobar se suman los días del plan</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#98a1b3]">
                        {sub.is_combo ? comboAccessButton(sub) : (sub.has_credential_password || sub.credential_password) ? '••••••••' : 'No disponible'}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {primaryAction(sub, info)}
                          {iconActions(sub)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Celular: una tarjeta por servicio */}
          <div className="md:hidden">
            {group.subscriptions.map((sub) => {
              const info = rowInfo(sub);
              return (
                <div key={sub.id} className={`border-t border-[#1c2230] px-3.5 py-3 first:border-t-0 ${info.isTerminal ? 'opacity-70' : ''}`}>
                  <div className="flex items-center gap-2.5">
                    {serviceTile(sub.service_name)}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-white">{sub.service_name}</p>
                      {profitLine(sub, info)}
                    </div>
                    <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${info.statusClass}`}>{info.statusLabel}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">{serviceBadges(sub, info)}</div>
                  {sub.is_combo && <div className="mt-1.5">{comboAccessButton(sub)}</div>}
                  <div className="my-2 flex items-center justify-between text-xs text-[#98a1b3]">
                    <span>{info.isFrozen && !info.isPendingRenewal ? 'Sin fecha' : `Renueva ${formatDate(sub.next_renewal)}`}</span>
                    {daysBadge(info)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {primaryAction(sub, info, true)}
                    {iconActions(sub)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

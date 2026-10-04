import { ChevronDown, Eye, Pencil, Trash2, MessageCircle, ArrowRightLeft } from 'lucide-react';
import { toast } from 'sonner';
import { getDaysUntilExpiry, formatUTCDateLong, isFrozenSubscriptionStatus } from '@/lib/trafficLightUtils';
import { supabase } from '@/integrations/supabase/client';
import { isUserReseller } from '@/lib/userRoles';
import { pickMessagingPhone } from '@/lib/messagingPhone';
import type { ServiceRowData } from '@/types/serviceRowData';
import { isRecentApproval, RECENT_APPROVAL_HOURS, type RecentApproval } from '@/lib/recentApproval';

export type UserGroup = {
  user_id: string;
  display_name: string;
  email: string | null;
  subscriptions: ServiceRowData[];
  activeSubscriptionCount: number;
  anyExpiringSoon: boolean;
  initials: string;
};

interface UserSubscriptionGroupProps {
  group: UserGroup;
  isOpen: boolean;
  onToggleExpand: (userId: string) => void;
  statusBadgeClasses: (status?: string | null) => string;
  formatDate: (value?: string | null) => string;
  openReceiptModal: (subscriptionId?: string, userId?: string, label?: string) => void;
  onEditSubscription: (sub: ServiceRowData) => void;
  onDeleteSubscription: (subId: string) => void;
  onApprovePayment: (subId: string) => void;
  onTransferSubscription: (sub: ServiceRowData) => void;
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
  statusBadgeClasses,
  formatDate,
  openReceiptModal,
  onEditSubscription,
  onDeleteSubscription,
  onApprovePayment,
  onTransferSubscription,
  isAdmin,
  approvingSubIds,
  promoCodeTextById,
  recentApprovalBySubId,
}: UserSubscriptionGroupProps) {
  const avatarPalette = ['#2F6FED', '#8B5CF6', '#EF4444', '#F59E0B', '#22C55E'];
  const avatarSeed = `${group.user_id || ''}${group.display_name || ''}`;
  const avatarIndex = Array.from(avatarSeed).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarPalette.length;
  const avatarBackgroundColor = avatarPalette[avatarIndex];
  // Se evalúa al renderizar (no solo al cargar), así la marca también se va
  // si el panel quedó abierto más de 24 h desde la aprobación.
  const now = Date.now();
  const recentApprovalOf = (subId: string) => {
    const approval = recentApprovalBySubId?.[subId];
    return isRecentApproval(approval, now) ? approval : null;
  };
  const recentApprovalCount = group.subscriptions.filter((sub) => recentApprovalOf(sub.id)).length;

  return (
    <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)]">
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center md:gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-semibold text-white flex-shrink-0"
              style={{ backgroundColor: avatarBackgroundColor }}
            >
              {group.initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{group.display_name}</p>
              <p className="text-xs text-slate-400 truncate">{group.email || 'No disponible'}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 md:gap-2">
          <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300">{group.activeSubscriptionCount} suscripciones</span>
          {recentApprovalCount > 0 && (
            <span
              title={`Aprobadas o renovadas en las últimas ${RECENT_APPROVAL_HOURS} h: revisá sus credenciales`}
              className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-200"
            >
              ✅ {recentApprovalCount} {recentApprovalCount === 1 ? 'recién aprobada' : 'recién aprobadas'}
            </span>
          )}
          {group.anyExpiringSoon && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-amber-200">
              Vence pronto
            </span>
          )}
          <button
            type="button"
            onClick={() => onToggleExpand(group.user_id)}
            className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
          >
            Expandir
            <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="overflow-x-auto overflow-y-auto max-h-[70vh]">
          <div className="min-w-full">
            <div className="admin-table-card border-t border-border/50 !rounded-none px-0 pb-4 pt-3">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-left text-xs uppercase tracking-[0.24em] text-muted-foreground">
                  <th className="px-2 sm:px-4 py-3 whitespace-nowrap">Servicio</th>
                  <th className="hidden sm:table-cell px-4 py-3 whitespace-nowrap">Estado</th>
                  <th className="hidden md:table-cell px-4 py-3 whitespace-nowrap">Próxima renovación</th>
                  <th className="px-2 sm:px-4 py-3 whitespace-nowrap">Días</th>
                  <th className="hidden md:table-cell px-4 py-3 whitespace-nowrap">Contraseña</th>
                  <th className="px-2 sm:px-4 py-3 text-right whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {group.subscriptions.map((sub) => {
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
                  const trafficClass = days !== null && days > 5
                    ? 'bg-emerald-500/15 text-emerald-100'
                    : 'bg-amber-500/15 text-amber-100';
                  return (
                    <tr key={sub.id} className={`border-b border-white/10 last:border-b-0 ${
                      sub.status === 'cancelled' ? 'bg-red-950/20 opacity-75' : sub.status === 'expired' ? 'bg-gray-950/20 opacity-75' : ''
                    }`}>
                      <td className="px-2 sm:px-4 py-3 text-white text-sm">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{sub.service_name}</span>
                            {(() => {
                              const approval = recentApprovalOf(sub.id);
                              if (!approval) return null;
                              const approvedAt = new Date(approval.at).toLocaleString('es-VE', {
                                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                              });
                              return (
                                <span
                                  title={`${approval.kind === 'renewed' ? 'Renovación aprobada' : 'Pago aprobado'} el ${approvedAt}. La marca se quita sola a las ${RECENT_APPROVAL_HOURS} h.`}
                                  className="rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2 py-0.5 text-[9px] font-semibold uppercase text-emerald-200"
                                >
                                  {approval.kind === 'renewed' ? '✅ Renovado' : '✅ Aprobado'}
                                </span>
                              );
                            })()}
                            {sub.status === 'cancelled' && (
                              <span className="rounded-full bg-red-500/20 border border-red-500/40 px-2 py-0.5 text-[9px] font-semibold uppercase text-red-300">
                                Cancelada
                              </span>
                            )}
                            {sub.status === 'expired' && (
                              <span className="rounded-full bg-gray-500/20 border border-gray-500/40 px-2 py-0.5 text-[9px] font-semibold uppercase text-gray-300">
                                Expirada
                              </span>
                            )}
                            {isPendingRenewal && (
                              <span className="rounded-full bg-sky-500/20 border border-sky-400/40 px-2 py-0.5 text-[9px] font-semibold uppercase text-sky-200">
                                Renovación
                              </span>
                            )}
                            {isWaitingReplacement && (
                              <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[9px] font-semibold uppercase text-amber-200">
                                Esperando Reposición
                              </span>
                            )}
                            {isAdmin && sub.service_id && (
                              <span
                                title={sub.service_id}
                                className="rounded-[4px] border border-white/10 bg-slate-800/40 px-[5px] py-[1px] text-[10px] font-mono text-slate-400"
                              >
                                {sub.service_id.slice(0, 8)}...
                              </span>
                            )}
                            {sub.promo_code_id && (
                              <span
                                title={promoCodeTextById?.[sub.promo_code_id] ? `Código: ${promoCodeTextById[sub.promo_code_id]}` : undefined}
                                className="rounded-full bg-fuchsia-500/15 border border-fuchsia-400/30 px-2 py-0.5 text-[9px] font-semibold uppercase text-fuchsia-200"
                              >
                                🎁 {promoCodeTextById?.[sub.promo_code_id] || 'Código promo'}
                                {typeof sub.discount_percentage === 'number' ? ` (${sub.discount_percentage}%)` : ''}
                              </span>
                            )}
                            {sub.is_trial && (
                              <span
                                title="No cuenta como venta hasta que se renueve pagada"
                                className="rounded-full bg-cyan-500/15 border border-cyan-400/30 px-2 py-0.5 text-[9px] font-semibold uppercase text-cyan-200"
                              >
                                🎓 Prueba gratuita
                              </span>
                            )}
                          </div>
                          {typeof sub.profit === 'number' ? (
                            <span className={`text-xs font-semibold ${sub.profit > 0 ? 'text-emerald-400' : 'text-destructive'}`}>
                              Ganancia: {sub.profit > 0 ? '+' : sub.profit < 0 ? '-' : ''}${Math.abs(sub.profit).toFixed(2)}
                            </span>
                          ) : (
                            !isTerminal && !isPending && sub.service_id && (
                              <span className="text-xs font-medium text-muted-foreground/60">
                                Ganancia: sin clasificar
                              </span>
                            )
                          )}
                        </div>
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3">
                        <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold uppercase ${
                          isWaitingReplacement
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                            : isPending 
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' 
                            : statusBadgeClasses(sub.status)
                        }`}>
                          {isWaitingReplacement
                            ? 'Esperando Reposición'
                            : isPending
                              ? 'Pago Pendiente'
                              : (sub.status?.replace('_', ' ') || 'Desconocido')}
                        </span>
                      </td>
                      <td className="hidden md:table-cell px-4 py-3 text-slate-300 text-sm">
                        {isFrozen && !isPendingRenewal ? '—' : formatDate(sub.next_renewal)}
                        {isPendingRenewal && (
                          <span className="block text-[10px] text-sky-300/80">
                            Vencimiento actual — al aprobar se le suman los días del plan
                          </span>
                        )}
                      </td>
                      <td className="px-2 sm:px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 sm:px-3 py-1 text-[10px] sm:text-[11px] font-semibold whitespace-nowrap ${trafficClass}`}>
                          {isFrozen && !isPendingRenewal ? '—' : days === null ? 'Sin fecha' : `${days}d`}
                        </span>
                      </td>
                      <td className="hidden md:table-cell px-4 py-3 text-slate-300">{sub.credential_password ? '••••••••' : 'No disponible'}</td>
                      <td className="px-2 sm:px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1 sm:gap-2 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => openReceiptModal(sub.id, sub.user_id, sub.client_label)}
                            className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10"
                            title="Ver comprobante"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditSubscription(sub)}
                            className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10"
                            title="Editar"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSubscription(sub.id)}
                            className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10"
                            title="Eliminar"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onTransferSubscription(sub)}
                            className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10"
                            title="Transferir a otro usuario"
                          >
                            <ArrowRightLeft className="h-4 w-4" />
                          </button>
                          {isPending && (
                            (() => {
                              const approving = approvingSubIds?.has(sub.id) ?? false;
                              return (
                                <button
                                  type="button"
                                  onClick={() => !approving && onApprovePayment(sub.id)}
                                  disabled={approving}
                                  aria-busy={approving}
                                  className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500/15 px-3 py-2 text-[11px] font-semibold text-emerald-100 transition hover:bg-emerald-500/25 border border-emerald-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Aprobar pago y activar suscripcion"
                                >
                                  {approving ? (
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                                  ) : (
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                  )}
                                  {approving ? 'Aprobando...' : ((isPendingRenewal || sub.last_renewal) ? 'Aprobar Renovación' : 'Aprobar Pago')}
                                </button>
                              );
                            })()
                          )}
                          {isSoon && (
                            <button
                              type="button"
                              onClick={async () => {
                                const clientName = group.display_name || group.email || 'Cliente';
                                const serviceName = sub.service_name || 'tu servicio';
                                let credentialEmail = '';
                                try {
                                  const { data: credData } = await supabase.rpc('get_subscription_credentials', {
                                    _subscription_id: sub.id,
                                  });
                                  const row = Array.isArray(credData) ? credData[0] : credData;
                                  credentialEmail = row?.credential_email || '';
                                } catch (err) {
                                  console.error('[UserSubscriptionGroup] Error descifrando credencial:', err);
                                }

                                const isReseller = await isUserReseller(group.user_id);
                                const destinationPath = isReseller ? '/reseller' : '/dashboard';
                                const daysLeft = sub.next_renewal
                                  ? getDaysUntilExpiry(sub.next_renewal)
                                  : null;

                                const expiryDate = sub.next_renewal
                                  ? formatUTCDateLong(sub.next_renewal)
                                  : 'proximamente';

                                // Si la suscripción está en pausa por reposición, no incluir fecha de expiración
                                const credentialLine = isWaitingReplacement
                                  ? (credentialEmail
                                      ? '🔸 ' + credentialEmail
                                      : '🔸 Sin correo registrado')
                                  : (credentialEmail
                                      ? '🔸 ' + credentialEmail + ' | 🗓️ Exp: ' + expiryDate
                                      : '🔸 Sin correo registrado | 🗓️ Exp: ' + expiryDate);

                                let message = '';

                                if (daysLeft !== null && daysLeft === 0) {
                                  message = '⏳ *Ultima Oportunidad Para Renovar* ⏳\n\n'
                                    + 'Hola estimado(a) *' + clientName + '*, queremos recordarle que su servicio de *' + serviceName + '* esta por expirar.\n\n'
                                    + '📧 *Cuenta:*\n'
                                    + credentialLine + '\n\n'
                                    + '🚨 Su servicio vence hoy. No pierda su historial de series, peliculas y musica.\n'
                                    + '🔄 Renueve ahora mismo antes de perder el acceso.\n\n'
                                    + '💳 Renueve ahora en nuestra web: vortex-streaming.lovable.app' + destinationPath + '\n\n'
                                    + '📌 Gracias por su tiempo. 🙌';

                                } else if (daysLeft !== null && daysLeft === 1) {
                                  message = '⏳ *Recordatorio de renovacion* ⏳\n\n'
                                    + 'Hola estimado(a) *' + clientName + '*, queremos recordarle que su servicio de *' + serviceName + '* esta por expirar.\n\n'
                                    + '📧 *Cuenta:*\n'
                                    + credentialLine + '\n\n'
                                    + '🚨 Su servicio vencera mañana. No pierda su historial de series, peliculas y musica.\n'
                                    + '🔄 Mañana vence, renueve antes de que expire.\n\n'
                                    + '💳 Renueve ahora en nuestra web: vortex-streaming.lovable.app' + destinationPath + '\n\n'
                                    + '📌 Gracias por su tiempo. 🙌';

                                } else {
                                  message = '⏳ *Recordatorio de renovacion* ⏳\n\n'
                                    + 'Hola estimado(a) *' + clientName + '*, queremos recordarle que su servicio de *' + serviceName + '* esta por expirar.\n\n'
                                    + '📧 *Cuenta:*\n'
                                    + credentialLine + '\n\n'
                                    + '🚨 Su servicio vencera pronto. No pierda su historial de series, peliculas y musica.\n'
                                    + '🔄 Renueve antes de que expire.\n\n'
                                    + '💳 Renueve ahora en nuestra web: vortex-streaming.lovable.app' + destinationPath + '\n\n'
                                    + '📌 Gracias por su tiempo. 🙌';
                                }

                                // Regla compartida con EditSubscriptionModal
                                // (src/lib/messagingPhone.ts): client_phone solo manda
                                // para la cuenta especializada; a un reseller siempre se
                                // le escribe a su propio teléfono, no al de su cliente.
                                const rawPhone = pickMessagingPhone({
                                  ownerEmail: group.email,
                                  ownerIsReseller: isReseller,
                                  clientPhone: sub.client_phone,
                                  accountPhone: sub.phone || sub.profile_phone,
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

                                const url = buildUrl();
                                const a = document.createElement('a');
                                a.href = url;
                                a.rel = 'noopener noreferrer';
                                document.body.appendChild(a);
                                a.click();
                                setTimeout(() => document.body.removeChild(a), 500);
                              }}
                              className="inline-flex items-center gap-2 rounded-2xl bg-amber-500/15 px-3 py-2 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-500/20"
                              title="Notificar por WhatsApp"
                            >
                              <MessageCircle className="h-4 w-4" />
                              Avisar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { ChevronDown, Eye, Pencil, Trash2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import type { ServiceRowData } from './ServiceRow';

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
}: UserSubscriptionGroupProps) {
  return (
    <div className="overflow-hidden rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)]">
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-800 text-sm font-semibold text-white">{group.initials}</div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white truncate">{group.display_name}</p>
            <p className="text-xs text-slate-400 truncate">{group.email || 'No disponible'}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300">{group.activeSubscriptionCount} suscripciones</span>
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
        <div className="border-t border-border/50 bg-black/10 px-4 pb-4 pt-3">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-left text-xs uppercase tracking-[0.24em] text-muted-foreground">
                  <th className="px-4 py-3">Servicio</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Próxima renovación</th>
                  <th className="px-4 py-3">Semáforo</th>
                  <th className="px-4 py-3">Contraseña</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {group.subscriptions.map((sub) => {
                  const days = sub.next_renewal ? getDaysUntilExpiry(sub.next_renewal) : null;
                  const isSoon = days !== null && days <= 5;
                  const trafficClass = days !== null && days > 5
                    ? 'bg-emerald-500/15 text-emerald-100'
                    : 'bg-amber-500/15 text-amber-100';
                  return (
                    <tr key={sub.id} className="border-b border-white/10 last:border-b-0">
                      <td className="px-4 py-3 text-white">{sub.service_name}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold uppercase ${statusBadgeClasses(sub.status)}`}>
                          {sub.status?.replace('_', ' ') || 'Desconocido'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{formatDate(sub.next_renewal)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold ${trafficClass}`}>
                          {days === null ? 'Sin fecha' : `${days} día${days === 1 ? '' : 's'}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{sub.credential_password ? '••••••••' : 'No disponible'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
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
                          {isSoon && (
                            <button
                              type="button"
                              onClick={() => {
                                const clientName = group.display_name || group.email || 'Cliente';
                                const serviceName = sub.service_name || 'tu servicio';
                                const credentialEmail = sub.credential_email || '';
                                const daysLeft = sub.next_renewal
                                  ? getDaysUntilExpiry(sub.next_renewal)
                                  : null;

                                const expiryDate = sub.next_renewal
                                  ? new Date(sub.next_renewal).toLocaleDateString('es-ES', {
                                      day: 'numeric',
                                      month: 'numeric',
                                      year: 'numeric',
                                    })
                                  : 'proximamente';

                                const credentialLine = credentialEmail
                                  ? `\u{1F538} ${credentialEmail} | \u{1F4C5} Exp: ${expiryDate}`
                                  : `\u{1F538} Sin correo registrado | \u{1F4C5} Exp: ${expiryDate}`;

                                let message = '';

                                if (daysLeft === null || daysLeft >= 2) {
                                  message = [
                                    '\u23F3 *Recordatorio de renovaci\u00f3n* \u23F3',
                                    '',
                                    `Hola estimado(a) *${clientName}*, queremos recordarle que su servicio de *${serviceName}* est\u00e1 por expirar.`,
                                    '',
                                    '\u{1F4E7} *Cuenta:*',
                                    credentialLine,
                                    '',
                                    '\u{1F6A8} Su servicio vencer\u00e1 pronto. No pierda su historial de series, pel\u00edculas y m\u00fasica.',
                                    '\u{1F504} Renueve antes de que expire.',
                                    '',
                                    '\u{1F4B3} Renueve ahora en nuestra web: https://vortex-streaming.lovable.app/dashboard',
                                    '',
                                    '\u{1F4CC} Gracias por su tiempo. \u{1F91C}',
                                  ].join('\n');

                                } else if (daysLeft === 1) {
                                  message = [
                                    '\u23F3 *Recordatorio de renovaci\u00f3n* \u23F3',
                                    '',
                                    `Hola estimado(a) *${clientName}*, queremos recordarle que su servicio de *${serviceName}* est\u00e1 por expirar.`,
                                    '',
                                    '\u{1F4E7} *Cuenta:*',
                                    credentialLine,
                                    '',
                                    '\u{1F6A8} Su servicio vencer\u00e1 ma\u00f1ana. No pierda su historial de series, pel\u00edculas y m\u00fasica.',
                                    '\u{1F504} Ma\u00f1ana vence, renueve antes de que expire.',
                                    '',
                                    '\u{1F4B3} Renueve ahora en nuestra web: https://vortex-streaming.lovable.app/dashboard',
                                    '',
                                    '\u{1F4CC} Gracias por su tiempo. \u{1F91C}',
                                  ].join('\n');

                                } else {
                                  // daysLeft === 0
                                  message = [
                                    '\u23F3 *Ultima Oportunidad Para Renovar* \u23F3',
                                    '',
                                    `Hola estimado(a) *${clientName}*, queremos recordarle que su servicio de *${serviceName}* est\u00e1 por expirar.`,
                                    '',
                                    '\u{1F4E7} *Cuenta:*',
                                    credentialLine,
                                    '',
                                    '\u{1F6A8} Su servicio vence hoy. No pierda su historial de series, pel\u00edculas y m\u00fasica.',
                                    '\u{1F504} Renueve ahora mismo antes de perder el acceso.',
                                    '',
                                    '\u{1F4B3} Renueve ahora en nuestra web: https://vortex-streaming.lovable.app/dashboard',
                                    '',
                                    '\u{1F4CC} Gracias por su tiempo. \u{1F91C}',
                                  ].join('\n');
                                }

                                const rawPhone = sub.profile_phone || sub.phone || null;

                                let waUrl = '';
                                if (!rawPhone) {
                                  waUrl = 'https://wa.me/?text=' + encodeURIComponent(message);
                                } else {
                                  const cleaned = rawPhone.replace(/[\s\-().]/g, '');
                                  const phone = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
                                  waUrl = `https://wa.me/${phone}?text=` + encodeURIComponent(message);
                                }

                                window.open(waUrl, '_blank');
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
      )}
    </div>
  );
}

import { ChevronDown, Copy, KeyRound, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TEMPLATE_LABELS, type ResellerMessageTemplateType } from './resellerMessageTemplates';
import {
  daysLabel,
  daysLeftFor,
  daysPillClasses,
  formatDate,
  formatMoney,
  formatSignedMoney,
  getAvatarColor,
  getInitials,
  getServiceAccent,
  maskEmail,
  statusLabel,
  statusPillClasses,
  type ComboCredentialItem,
  type ResellerSubscription,
} from './resellerUtils';

export type ResellerGroup = {
  key: string;
  clientName: string;
  clientPhone: string | null;
  subscriptions: ResellerSubscription[];
  activeCount: number;
  anyDueSoon: boolean;
  totalProfit: number;
};

export type RowDraft = {
  salePrice: string;
  name: string;
  phone: string;
  pin: string;
};

interface ResellerClientGroupProps {
  group: ResellerGroup;
  isOpen: boolean;
  onToggleGroup: (key: string) => void;
  openRowIds: string[];
  onToggleRow: (id: string) => void;
  drafts: Record<string, RowDraft>;
  savingIds: string[];
  renewingId: string | null;
  credentialUpdatedIds: string[];
  /** Solo tiene entrada cuando la suscripción es un combo: una credencial por servicio incluido. */
  comboItemsBySubId: Record<string, ComboCredentialItem[]>;
  costOf: (sub: ResellerSubscription) => number | null;
  profitOf: (sub: ResellerSubscription) => number | null;
  draftProfitOf: (sub: ResellerSubscription) => number | null;
  onDraftChange: (id: string, field: keyof RowDraft, value: string) => void;
  onSave: (sub: ResellerSubscription) => void;
  onRenew: (sub: ResellerSubscription) => void;
  onSendMessage: (sub: ResellerSubscription, type: ResellerMessageTemplateType) => void;
  onCopy: (value: string, label: string) => void;
}

const READONLY_FIELD =
  'flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5';
const EDITABLE_INPUT =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-[#0b0f18] px-3 py-2 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-[#3B82F6]';
const FIELD_LABEL = 'text-[11px] text-slate-400';

export function ResellerClientGroup({
  group,
  isOpen,
  onToggleGroup,
  openRowIds,
  onToggleRow,
  drafts,
  savingIds,
  renewingId,
  credentialUpdatedIds,
  comboItemsBySubId,
  costOf,
  profitOf,
  draftProfitOf,
  onDraftChange,
  onSave,
  onRenew,
  onSendMessage,
  onCopy,
}: ResellerClientGroupProps) {
  const avatarColor = getAvatarColor(group.key);

  return (
    <div className="overflow-hidden rounded-3xl border border-white/[0.07] bg-[#0b0d14]">
      {/* Cabecera del cliente */}
      <button
        type="button"
        onClick={() => onToggleGroup(group.key)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.02] sm:px-5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{ backgroundColor: avatarColor }}
            aria-hidden="true"
          >
            {getInitials(group.clientName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{group.clientName}</p>
            <p className="truncate text-[11px] text-slate-400">
              {group.subscriptions.length} {group.subscriptions.length === 1 ? 'suscripción' : 'suscripciones'}
              {group.clientPhone ? ` · ${group.clientPhone}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          {group.totalProfit !== 0 && (
            <span
              className={`hidden rounded-full border px-2.5 py-1 text-[11px] font-semibold sm:inline-flex ${
                group.totalProfit > 0
                  ? 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#4ADE80]'
                  : 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#F87171]'
              }`}
            >
              {formatSignedMoney(group.totalProfit)}
            </span>
          )}
          {group.anyDueSoon && (
            <span className="rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#FBBF24]">
              Vence pronto
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </div>
      </button>

      {/* Suscripciones del cliente */}
      {isOpen && (
        <div className="border-t border-white/[0.07] bg-black/20 px-3 py-3 sm:px-4">
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_110px_130px_120px_40px] gap-3 px-3 pb-2 text-[10px] uppercase tracking-[0.24em] text-slate-500 lg:grid">
            <span>Servicio</span>
            <span>Correo</span>
            <span>Renovación</span>
            <span>Estado</span>
            <span className="text-right">Tu precio</span>
            <span aria-hidden="true" />
          </div>

          <div className="space-y-2">
            {group.subscriptions.map((sub) => {
              const rowOpen = openRowIds.includes(sub.id);
              const days = daysLeftFor(sub);
              const accent = getServiceAccent(sub.service_name);
              const draft = drafts[sub.id];
              const cost = costOf(sub);
              const savedProfit = profitOf(sub);
              const liveProfit = draftProfitOf(sub);
              const saving = savingIds.includes(sub.id);
              const renewing = renewingId === sub.id;
              const credentialsUpdated = credentialUpdatedIds.includes(sub.id);
              const comboItems = comboItemsBySubId[sub.id];
              const isCombo = Boolean(comboItems && comboItems.length > 0);

              return (
                <div
                  key={sub.id}
                  className={`overflow-hidden rounded-2xl border bg-[#0d1018] transition ${
                    rowOpen ? 'border-[#3B82F6]/40' : 'border-white/[0.06]'
                  } ${sub.status === 'cancelled' || sub.status === 'expired' ? 'opacity-75' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleRow(sub.id)}
                    aria-expanded={rowOpen}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left transition hover:bg-white/[0.02] lg:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_110px_130px_120px_40px]"
                  >
                    {/* Servicio */}
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                        style={{ backgroundColor: `${accent}26`, color: accent, boxShadow: `inset 0 0 0 1px ${accent}40` }}
                        aria-hidden="true"
                      >
                        {(sub.service_name || '?').charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-white">{sub.service_name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${daysPillClasses(days)}`}
                          >
                            {daysLabel(days)}
                          </span>
                          {credentialsUpdated && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#22C55E]/30 bg-[#22C55E]/12 px-2 py-0.5 text-[10px] font-semibold text-[#4ADE80]">
                              <KeyRound className="h-2.5 w-2.5" aria-hidden="true" />
                              Credenciales nuevas
                            </span>
                          )}
                          {sub.is_trial && (
                            <span className="inline-flex rounded-full border border-cyan-400/30 bg-cyan-500/12 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                              Prueba gratuita
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Correo */}
                    <p className="hidden truncate font-mono text-xs text-slate-400 lg:block">
                      {isCombo ? `${comboItems!.length} servicios` : maskEmail(sub.credential_email)}
                    </p>

                    {/* Renovación */}
                    <p className="hidden text-xs text-slate-300 lg:block">{formatDate(sub.next_renewal)}</p>

                    {/* Estado */}
                    <div className="hidden lg:block">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase ${statusPillClasses(sub.status)}`}
                      >
                        {statusLabel(sub.status)}
                      </span>
                    </div>

                    {/* Tu precio + ganancia */}
                    <div className="text-right">
                      {sub.reseller_sale_price !== null ? (
                        <>
                          <p className="text-sm font-bold text-white">{formatMoney(sub.reseller_sale_price)}</p>
                          {savedProfit !== null && (
                            <p
                              className={`text-[10px] font-semibold ${
                                savedProfit > 0 ? 'text-[#4ADE80]' : savedProfit < 0 ? 'text-[#F87171]' : 'text-slate-400'
                              }`}
                            >
                              {formatSignedMoney(savedProfit)}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="inline-flex rounded-full border border-dashed border-[#F59E0B]/40 px-2 py-0.5 text-[10px] font-semibold text-[#f0c37a]">
                          Sin precio
                        </span>
                      )}
                    </div>

                    <ChevronDown
                      className={`hidden h-4 w-4 justify-self-end text-slate-400 transition-transform lg:block ${
                        rowOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {/* Detalle: credenciales + edición */}
                  {rowOpen && draft && (
                    <div className="border-t border-white/[0.07] bg-[#080a11] p-3 sm:p-4">
                      <div className="grid gap-4 lg:grid-cols-2">
                        {/* Solo lectura */}
                        <div className="space-y-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.35em] text-[#5FA0FF]">
                            Solo lectura
                          </p>

                          {isCombo ? (
                            <div className="space-y-2">
                              <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
                                Combo · {comboItems!.length} servicios
                              </p>
                              {comboItems!.map((item) => (
                                <div key={item.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-2.5">
                                  <p className="mb-1.5 text-xs font-semibold text-white">{item.service_name}</p>
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="min-w-0 break-all text-xs text-slate-300">
                                        {item.credential_email || '—'}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => onCopy(item.credential_email || '', `Correo de ${item.service_name}`)}
                                        aria-label={`Copiar correo de ${item.service_name}`}
                                        className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                      >
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="min-w-0 break-all text-xs text-slate-300">
                                        {item.credential_password || '—'}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => onCopy(item.credential_password || '', `Contraseña de ${item.service_name}`)}
                                        aria-label={`Copiar contraseña de ${item.service_name}`}
                                        className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                      >
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <>
                              <div className={READONLY_FIELD}>
                                <div className="min-w-0">
                                  <p className={FIELD_LABEL}>Email de acceso</p>
                                  <p className="break-all text-sm text-white">{sub.credential_email || '—'}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onCopy(sub.credential_email || '', 'Email de acceso')}
                                  aria-label="Copiar email de acceso"
                                  className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                >
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>

                              <div className={READONLY_FIELD}>
                                <div className="min-w-0">
                                  <p className={FIELD_LABEL}>Contraseña</p>
                                  <p className="break-all text-sm text-white">{sub.credential_password || '—'}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onCopy(sub.credential_password || '', 'Contraseña')}
                                  aria-label="Copiar contraseña"
                                  className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10"
                                >
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </>
                          )}

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                              <p className={FIELD_LABEL}>Próxima renovación</p>
                              <p className="text-sm text-white">{formatDate(sub.next_renewal)}</p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                              <p className={FIELD_LABEL}>Estado</p>
                              <span
                                className={`mt-1 inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase ${statusPillClasses(sub.status)}`}
                              >
                                {statusLabel(sub.status)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Editable */}
                        <div className="space-y-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.35em] text-[#FFC966]">Editable</p>

                          {/* Bloque: tu precio de venta */}
                          <div className="rounded-2xl border border-[#F59E0B]/40 bg-[linear-gradient(135deg,#332411,#241a0d)] p-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <label
                                  htmlFor={`sale-price-${sub.id}`}
                                  className="text-[10px] font-semibold uppercase tracking-[0.3em] text-[#f0c37a]"
                                >
                                  Tu precio
                                </label>
                                <div className="relative mt-1.5">
                                  <span
                                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#FBBF24]"
                                    aria-hidden="true"
                                  >
                                    $
                                  </span>
                                  <input
                                    id={`sale-price-${sub.id}`}
                                    type="text"
                                    inputMode="decimal"
                                    value={draft.salePrice}
                                    onChange={(event) => onDraftChange(sub.id, 'salePrice', event.target.value)}
                                    placeholder="0.00"
                                    className="w-full rounded-xl border border-[#F59E0B]/30 bg-[#1a1206] py-2 pl-7 pr-3 text-sm font-semibold text-white outline-none transition placeholder:text-[#f0c37a]/40 focus:border-[#F59E0B]"
                                  />
                                </div>
                                <p className="mt-1.5 text-[10px] leading-snug text-[#f0c37a]/70">
                                  A cuánto se lo vendiste a {group.clientName}.
                                </p>
                              </div>

                              <div className="flex-shrink-0 space-y-1.5 text-right">
                                <div>
                                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Costo</p>
                                  <p className="text-sm font-semibold text-slate-200">
                                    {cost !== null ? formatMoney(cost) : '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Ganancia</p>
                                  <p
                                    className={`text-base font-bold ${
                                      liveProfit === null
                                        ? 'text-slate-500'
                                        : liveProfit > 0
                                          ? 'text-[#4ADE80]'
                                          : liveProfit < 0
                                            ? 'text-[#F87171]'
                                            : 'text-slate-300'
                                    }`}
                                  >
                                    {liveProfit === null ? '—' : formatSignedMoney(liveProfit)}
                                  </p>
                                </div>
                              </div>
                            </div>
                            {cost === null && (
                              <p className="mt-2 rounded-lg bg-black/30 px-2 py-1.5 text-[10px] text-[#f0c37a]/80">
                                Sin costo de reseller registrado para este servicio: no se puede calcular la ganancia.
                              </p>
                            )}
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <div>
                              <label htmlFor={`name-${sub.id}`} className={FIELD_LABEL}>
                                Nombre del cliente
                              </label>
                              <input
                                id={`name-${sub.id}`}
                                value={draft.name}
                                onChange={(event) => onDraftChange(sub.id, 'name', event.target.value)}
                                className={EDITABLE_INPUT}
                              />
                            </div>
                            <div>
                              <label htmlFor={`pin-${sub.id}`} className={FIELD_LABEL}>
                                PIN del perfil
                              </label>
                              <input
                                id={`pin-${sub.id}`}
                                value={draft.pin}
                                onChange={(event) => onDraftChange(sub.id, 'pin', event.target.value)}
                                className={EDITABLE_INPUT}
                              />
                            </div>
                          </div>

                          <div>
                            <label htmlFor={`phone-${sub.id}`} className={FIELD_LABEL}>
                              WhatsApp del cliente
                            </label>
                            <input
                              id={`phone-${sub.id}`}
                              value={draft.phone}
                              onChange={(event) => onDraftChange(sub.id, 'phone', event.target.value)}
                              placeholder="+584XXXXXXXXX"
                              className={EDITABLE_INPUT}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Acciones */}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onSave(sub)}
                          disabled={saving}
                          className="inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                        >
                          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                          {saving ? 'Guardando...' : 'Guardar cambios'}
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#22C55E,#158a44)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
                            >
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Enviar mensaje
                              <ChevronDown className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="border-white/10 bg-[#0d1018] text-white">
                            <DropdownMenuItem
                              onClick={() => onSendMessage(sub, 'send_credentials')}
                              className="cursor-pointer text-xs focus:bg-white/10 focus:text-white"
                            >
                              {TEMPLATE_LABELS.send_credentials}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => onSendMessage(sub, 'notify_renewal')}
                              className="cursor-pointer text-xs focus:bg-white/10 focus:text-white"
                            >
                              {TEMPLATE_LABELS.notify_renewal}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => onSendMessage(sub, 'notify_renewal_approved')}
                              className="cursor-pointer text-xs focus:bg-white/10 focus:text-white"
                            >
                              {TEMPLATE_LABELS.notify_renewal_approved}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <button
                          type="button"
                          onClick={() => onRenew(sub)}
                          disabled={renewing}
                          className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-50"
                        >
                          {renewing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Añadir al carrito
                          {cost !== null ? ` · ${formatMoney(cost)}` : ''}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

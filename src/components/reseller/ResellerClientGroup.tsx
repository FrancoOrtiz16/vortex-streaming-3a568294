import { ChevronDown, Copy, KeyRound, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProfileNameEditor } from '@/components/services/ProfileNameEditor';
import { TEMPLATE_LABELS, type ResellerMessageTemplateType } from './resellerMessageTemplates';
import {
  daysLabel,
  daysLeftFor,
  daysPillClasses,
  formatDate,
  formatMoney,
  formatSignedMoney,
  getInitials,
  getServiceAccent,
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
  onComboProfileSaved: (subscriptionId: string, itemId: string, name: string) => void;
  onRenew: (sub: ResellerSubscription) => void;
  onSendMessage: (sub: ResellerSubscription, type: ResellerMessageTemplateType) => void;
  onCopy: (value: string, label: string) => void;
}

// Columnas de la lista de clientes en computadora (la cabecera de la tabla
// en ResellerDashboard usa las mismas).
export const ROW_COLS = 'lg:grid-cols-[minmax(200px,1.4fr)_minmax(200px,1.6fr)_130px_110px_18px] lg:gap-x-3.5 lg:py-3';

const SECTION_LABEL = 'mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]';
const FIELD =
  'flex h-[38px] items-center gap-2 rounded-[10px] border border-[#283042] bg-white/[0.03] pl-3 pr-1.5 text-[13px] focus-within:border-[#1a8cff]';
const FIELD_NAME = 'w-[70px] flex-shrink-0 text-[11px] text-[#647086]';
const FIELD_INPUT = 'min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-[#647086]';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "17 nov" (fecha en UTC, igual que formatDate). */
function formatShortDate(value?: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return `${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()]}`;
}

function dueTone(days: number | null) {
  if (days === null) return 'text-[#98a1b3]';
  if (days < 0) return 'text-[#f87171]';
  if (days <= 7) return 'text-[#f5b041]';
  return 'text-white';
}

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
  onComboProfileSaved,
  onRenew,
  onSendMessage,
  onCopy,
}: ResellerClientGroupProps) {
  // Resumen de la fila: servicios, el vencimiento más cercano (las
  // suscripciones ya vienen ordenadas por días) y lo que le cobraste.
  const serviceNames = Array.from(new Set(group.subscriptions.map((sub) => sub.service_name || 'Servicio')));
  const nextSub = group.subscriptions.find((sub) => daysLeftFor(sub) !== null) ?? null;
  const nextDays = nextSub ? daysLeftFor(nextSub) : null;
  const pricedSubs = group.subscriptions.filter(
    (sub) => sub.reseller_sale_price !== null && sub.status !== 'cancelled' && !sub.is_trial,
  );
  const priceTotal = pricedSubs.reduce((sum, sub) => sum + (sub.reseller_sale_price ?? 0), 0);

  return (
    <div className="border-t border-[#1c2230] first:border-t-0">
      {/* Fila del cliente */}
      <button
        type="button"
        onClick={() => onToggleGroup(group.key)}
        aria-expanded={isOpen}
        className={`grid w-full grid-cols-[minmax(0,1fr)_auto_18px] items-center gap-x-2.5 px-3.5 py-2.5 text-left transition hover:bg-white/[0.02] sm:px-4 ${ROW_COLS}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-[#1a8cff]/25 bg-[#1a8cff]/[0.12] text-xs font-semibold text-[#5aaeff]"
            aria-hidden="true"
          >
            {getInitials(group.clientName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{group.clientName}</p>
            <p className="truncate text-xs text-[#647086]">
              {group.subscriptions.length} {group.subscriptions.length === 1 ? 'suscripción' : 'suscripciones'}
            </p>
          </div>
        </div>

        <div className="hidden min-w-0 flex-wrap gap-1.5 lg:flex">
          {serviceNames.slice(0, 3).map((name) => (
            <span key={name} className="whitespace-nowrap rounded-full border border-[#283042] px-2 py-0.5 text-xs text-[#cbd5e1]">
              {name}
            </span>
          ))}
          {serviceNames.length > 3 && <span className="text-xs text-[#647086]">+{serviceNames.length - 3}</span>}
        </div>

        <p className={`col-start-1 row-start-2 -mt-1 pl-12 text-[12.5px] text-[#98a1b3] lg:col-start-auto lg:row-start-auto lg:mt-0 lg:pl-0`}>
          {nextSub ? (
            <>
              <b className={`font-semibold ${dueTone(nextDays)}`}>{daysLabel(nextDays)}</b>
              {' · '}
              {formatShortDate(nextSub.next_renewal)}
            </>
          ) : (
            <span className="text-[#647086]">Sin fecha</span>
          )}
        </p>

        <div className="col-start-2 row-span-2 row-start-1 text-right lg:col-start-auto lg:row-span-1 lg:row-start-auto">
          {pricedSubs.length > 0 ? (
            <>
              <p className="text-sm font-bold tabular-nums text-white">{formatMoney(priceTotal)}</p>
              {group.totalProfit !== 0 && (
                <p className={`text-xs font-semibold tabular-nums ${group.totalProfit > 0 ? 'text-emerald-400' : 'text-[#f87171]'}`}>
                  {formatSignedMoney(group.totalProfit)}
                </p>
              )}
            </>
          ) : (
            <span className="inline-flex rounded-full border border-dashed border-[#f5b041]/45 px-2 py-px text-[11.5px] font-semibold text-[#f5b041]">
              Sin precio
            </span>
          )}
        </div>

        <ChevronDown
          className={`col-start-3 row-span-2 row-start-1 h-4 w-4 text-[#647086] transition-transform lg:col-start-auto lg:row-span-1 lg:row-start-auto ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* Suscripciones del cliente */}
      {isOpen && (
        <div className="space-y-2.5 border-t border-[#1c2230] bg-white/[0.015] px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4">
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
                className={`overflow-hidden rounded-[14px] border bg-[#080b12] transition ${
                  rowOpen ? 'border-[#1a8cff]/45' : 'border-[#283042]'
                } ${sub.status === 'cancelled' || sub.status === 'expired' ? 'opacity-75' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => onToggleRow(sub.id)}
                  aria-expanded={rowOpen}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-white/[0.02]"
                >
                  <span
                    className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] text-xs font-bold"
                    style={{ backgroundColor: `${accent}22`, color: accent, boxShadow: `inset 0 0 0 1px ${accent}55` }}
                    aria-hidden="true"
                  >
                    {(sub.service_name || '?').charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{sub.service_name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex rounded-full border px-2 py-px text-[11px] font-semibold ${daysPillClasses(days)}`}>
                        {daysLabel(days)}
                      </span>
                      <span className={`inline-flex rounded-full border px-2 py-px text-[11px] font-semibold ${statusPillClasses(sub.status)}`}>
                        {statusLabel(sub.status)}
                      </span>
                      {credentialsUpdated && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-2 py-px text-[11px] font-semibold text-emerald-400">
                          <KeyRound className="h-2.5 w-2.5" aria-hidden="true" />
                          Credenciales nuevas
                        </span>
                      )}
                      {sub.is_trial && (
                        <span className="inline-flex rounded-full border border-cyan-400/30 bg-cyan-500/[0.1] px-2 py-px text-[11px] font-semibold text-cyan-300">
                          Prueba gratuita
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    {sub.reseller_sale_price !== null ? (
                      <>
                        <p className="text-sm font-bold tabular-nums text-white">{formatMoney(sub.reseller_sale_price)}</p>
                        {savedProfit !== null && (
                          <p className={`text-xs font-semibold tabular-nums ${savedProfit > 0 ? 'text-emerald-400' : savedProfit < 0 ? 'text-[#f87171]' : 'text-[#647086]'}`}>
                            {formatSignedMoney(savedProfit)}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="inline-flex rounded-full border border-dashed border-[#f5b041]/45 px-2 py-px text-[11.5px] font-semibold text-[#f5b041]">
                        Sin precio
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 flex-shrink-0 text-[#647086] transition-transform ${rowOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {/* Detalle: acceso, tu venta y datos del cliente */}
                {rowOpen && draft && (
                  <div className="border-t border-[#1c2230] p-3">
                    <div className="grid gap-3 lg:grid-cols-3">
                      {/* Acceso */}
                      <div>
                        <p className={SECTION_LABEL}>Acceso</p>
                        {isCombo ? (
                          <div className="space-y-2">
                            <p className="text-xs text-[#647086]">Combo · {comboItems!.length} servicios</p>
                            {comboItems!.map((item) => (
                              <div key={item.id} className="rounded-[10px] border border-[#283042] p-2">
                                <p className="mb-1 text-xs font-semibold text-white">{item.service_name}</p>
                                <CopyField
                                  label="Correo"
                                  value={item.credential_email}
                                  onCopy={() => onCopy(item.credential_email || '', `Correo de ${item.service_name}`)}
                                />
                                <CopyField
                                  label="Clave"
                                  value={item.credential_password}
                                  onCopy={() => onCopy(item.credential_password || '', `Contraseña de ${item.service_name}`)}
                                  last
                                />
                                <div className="mt-2 space-y-1">
                                  {item.profile_name && <p className="text-xs text-[#98a1b3]">Perfil · {item.profile_name}</p>}
                                  {['active', 'confirmed', 'renewal_requested'].includes(sub.status)
                                    && Boolean(sub.next_renewal && Date.parse(sub.next_renewal) > Date.now()) && (
                                    <ProfileNameEditor subscriptionId={sub.id} comboItemId={item.id} name={item.profile_name}
                                      onSaved={(name) => onComboProfileSaved(sub.id, item.id, name)} />
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <>
                            <CopyField
                              label="Correo"
                              value={sub.credential_email}
                              onCopy={() => onCopy(sub.credential_email || '', 'Email de acceso')}
                            />
                            <CopyField
                              label="Clave"
                              value={sub.credential_password}
                              onCopy={() => onCopy(sub.credential_password || '', 'Contraseña')}
                            />
                          </>
                        )}
                        <div className={`${FIELD} mt-1.5`}>
                          <span className={FIELD_NAME}>Renueva</span>
                          <span className="min-w-0 flex-1 truncate text-[#dbe2ee]">{formatDate(sub.next_renewal)}</span>
                        </div>
                      </div>

                      {/* Tu venta */}
                      <div>
                        <p className={SECTION_LABEL}>Tu venta</p>
                        <div className="mb-1.5 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1.5">
                          <div className="rounded-[10px] border border-[#1a8cff]/50 bg-[#1a8cff]/[0.06] px-2.5 py-1.5">
                            <p className="text-[10.5px] text-[#647086]">Precio</p>
                            <p className="font-display text-[15px] font-bold tabular-nums text-white">
                              {draft.salePrice.trim() ? `$${draft.salePrice.trim()}` : '—'}
                            </p>
                          </div>
                          <div className="rounded-[10px] border border-[#283042] px-2.5 py-1.5">
                            <p className="text-[10.5px] text-[#647086]">Costo</p>
                            <p className="font-display text-[15px] font-bold tabular-nums text-white">
                              {cost !== null ? formatMoney(cost) : '—'}
                            </p>
                          </div>
                          <div className="rounded-[10px] border border-[#283042] px-2.5 py-1.5">
                            <p className="text-[10.5px] text-[#647086]">Ganancia</p>
                            <p
                              className={`font-display text-[15px] font-bold tabular-nums ${
                                liveProfit === null ? 'text-[#647086]' : liveProfit > 0 ? 'text-emerald-400' : liveProfit < 0 ? 'text-[#f87171]' : 'text-white'
                              }`}
                            >
                              {liveProfit === null ? '—' : formatSignedMoney(liveProfit)}
                            </p>
                          </div>
                        </div>
                        <label htmlFor={`sale-price-${sub.id}`} className={FIELD}>
                          <span className={FIELD_NAME}>Tu precio $</span>
                          <input
                            id={`sale-price-${sub.id}`}
                            type="text"
                            inputMode="decimal"
                            value={draft.salePrice}
                            onChange={(event) => onDraftChange(sub.id, 'salePrice', event.target.value)}
                            placeholder="0.00"
                            className={FIELD_INPUT}
                          />
                        </label>
                        <p className="mt-1 text-[11px] text-[#647086]">
                          {cost === null
                            ? 'Sin costo de reseller registrado para este servicio: no se puede calcular la ganancia.'
                            : `A cuánto se lo vendiste a ${group.clientName}.`}
                        </p>
                      </div>

                      {/* Cliente */}
                      <div>
                        <p className={SECTION_LABEL}>Cliente</p>
                        <label htmlFor={`name-${sub.id}`} className={`${FIELD} mb-1.5`}>
                          <span className={FIELD_NAME}>Nombre</span>
                          <input
                            id={`name-${sub.id}`}
                            value={draft.name}
                            onChange={(event) => onDraftChange(sub.id, 'name', event.target.value)}
                            className={FIELD_INPUT}
                          />
                        </label>
                        <label htmlFor={`pin-${sub.id}`} className={`${FIELD} mb-1.5`}>
                          <span className={FIELD_NAME}>PIN</span>
                          <input
                            id={`pin-${sub.id}`}
                            value={draft.pin}
                            onChange={(event) => onDraftChange(sub.id, 'pin', event.target.value)}
                            className={FIELD_INPUT}
                          />
                        </label>
                        <label htmlFor={`phone-${sub.id}`} className={FIELD}>
                          <span className={FIELD_NAME}>WhatsApp</span>
                          <input
                            id={`phone-${sub.id}`}
                            value={draft.phone}
                            onChange={(event) => onDraftChange(sub.id, 'phone', event.target.value)}
                            placeholder="+584XXXXXXXXX"
                            className={FIELD_INPUT}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Acciones */}
                    <div className="mt-3 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 sm:flex sm:flex-wrap">
                      <button
                        type="button"
                        onClick={() => onSave(sub)}
                        disabled={saving}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[#2563eb] px-4 text-[13px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:opacity-50"
                      >
                        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        {saving ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[#16a34a] px-4 text-[13px] font-semibold text-white transition hover:bg-[#15803d]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Enviar mensaje
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="border-[#283042] bg-[#0f131b] text-white">
                          {(['send_credentials', 'notify_renewal', 'notify_renewal_approved'] as const).map((type) => (
                            <DropdownMenuItem
                              key={type}
                              onClick={() => onSendMessage(sub, type)}
                              className="cursor-pointer text-xs focus:bg-white/10 focus:text-white"
                            >
                              {TEMPLATE_LABELS[type]}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <button
                        type="button"
                        onClick={() => onRenew(sub)}
                        disabled={renewing}
                        title="Añade la renovación a tu carrito"
                        className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] border border-[#283042] bg-white/[0.03] px-4 text-[13px] font-semibold text-white transition hover:bg-white/[0.07] disabled:opacity-50"
                      >
                        {renewing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Renovar
                        {cost !== null ? ` · ${formatMoney(cost)}` : ''}
                      </button>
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
}

function CopyField({ label, value, onCopy, last }: { label: string; value?: string | null; onCopy: () => void; last?: boolean }) {
  return (
    <div className={`${FIELD} ${last ? '' : 'mb-1.5'}`}>
      <span className={FIELD_NAME}>{label}</span>
      <span className="min-w-0 flex-1 truncate text-[#dbe2ee]" title={value || undefined}>{value || '—'}</span>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copiar ${label.toLowerCase()}`}
        className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-[#98a1b3] transition hover:bg-white/[0.07] hover:text-white"
      >
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

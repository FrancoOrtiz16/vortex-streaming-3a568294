import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Inbox, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { PLAN_DURATION_OPTIONS } from '@/lib/durationVariants';
import { planTypeToDays } from '@/lib/durationManager';
import { notifyResellersOfServicePriceChange } from '@/lib/resellerPriceChangeNotice';
import {
  SUBMISSION_KIND_LABELS,
  SUBMISSION_STATUS_CLASSES,
  SUBMISSION_STATUS_LABELS,
  formatShortDate,
  formatUsd,
  priceChangeLabel,
  stockLabel,
  type ProviderSubmissionKind,
  type ProviderSubmissionStatus,
} from '@/lib/providerPortal';

interface Submission {
  id: string;
  provider_name: string;
  kind: ProviderSubmissionKind;
  provider_row_id: string | null;
  product_name: string;
  cost: number;
  previous_cost: number | null;
  profiles_per_account: number;
  duration_label: string | null;
  combo_items: string | null;
  available_qty?: number | null;
  promo_starts_at: string | null;
  promo_ends_at: string | null;
  notes: string | null;
  status: ProviderSubmissionStatus;
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

interface StoreService {
  id: string;
  name: string;
  price: number;
  category: string | null;
  plan_type: string | null;
  account_type: string | null;
  promo_regular_price: number | null;
  manual_out_of_stock?: boolean | null;
}

interface Category {
  id: string;
  name: string;
}

type StoreMode = 'create' | 'link' | 'none';

interface ApprovalDraft {
  mode: StoreMode;
  name: string;
  category: string;
  plan_type: string;
  account_type: string;
  group_name: string;
  price: string;
  is_available: boolean;
  service_id: string;
  included: string[];
  comboSearch: string;
  sale_price: string;
  promo_price: string;
  /** Conectar con el interruptor "Agotado" de la tienda al aprobar stock. */
  syncStock: boolean;
  note: string;
}

const KIND_CLASSES: Record<ProviderSubmissionKind, string> = {
  new_product: 'border-[#1a8cff]/35 bg-[#1a8cff]/[0.1] text-[#5aaeff]',
  combo: 'border-violet-400/35 bg-violet-400/[0.1] text-violet-300',
  price_change: 'border-amber-400/35 bg-amber-400/[0.1] text-amber-300',
  promo: 'border-emerald-400/35 bg-emerald-400/[0.1] text-emerald-400',
  stock: 'border-orange-400/35 bg-orange-400/[0.1] text-orange-300',
};

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs';
const LABEL = 'mb-1 block text-[11px] text-muted-foreground';
const round2 = (n: number) => Math.round(n * 100) / 100;

/** "1 mes" / "3 meses" del proveedor → plan de la tienda, si coincide. */
function guessPlan(label: string | null) {
  const text = (label || '').toLowerCase();
  const match = PLAN_DURATION_OPTIONS.find((opt) => opt.label.toLowerCase() === text);
  if (match) return match.label;
  if (/a(ñ|n)o/.test(text)) return '1 Año';
  const months = parseInt(text, 10);
  const byMonths = PLAN_DURATION_OPTIONS.find((opt) => opt.days === months * 30);
  return byMonths?.label ?? '1 Mes';
}

/**
 * Lo que mandan los proveedores desde su enlace, pendiente de aprobación.
 * Se muestra en Admin → Inventario y en Admin → Proveedores. Al aprobar se
 * aplica en el catálogo del proveedor y, si lo eliges, en la tienda: crea el
 * producto (o combo) con tu precio de venta, cambia el precio de venta o
 * programa la promoción (provider_submission_review en la base).
 */
export function ProviderSubmissionsPanel({ onApplied }: { onApplied?: () => void } = {}) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [services, setServices] = useState<StoreService[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [linkedService, setLinkedService] = useState<Record<string, string | null>>({});
  const [reportedQty, setReportedQty] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ApprovalDraft>>({});

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase
      .from('provider_submissions' as never)
      .select('*')
      .order('created_at', { ascending: false })
      .limit(80);
    if (error) {
      // La tabla no existe hasta que se corre el SQL del portal.
      setMissingTable(true);
      setRows([]);
      setLoading(false);
      return;
    }
    const list = (data as unknown as Submission[]) ?? [];
    setMissingTable(false);
    setRows(list);

    const rowIds = Array.from(new Set(list.map((r) => r.provider_row_id).filter(Boolean))) as string[];
    const [servicesRes, categoriesRes, providersRes] = await Promise.all([
      supabase.from('services').select('id, name, price, category, plan_type, account_type, promo_regular_price, manual_out_of_stock' as never).order('name', { ascending: true }),
      supabase.from('categories').select('id, name').order('sort_order', { ascending: true }),
      rowIds.length
        ? supabase.from('providers').select('*').in('id', rowIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (!servicesRes.error) setServices((servicesRes.data as unknown as StoreService[]) ?? []);
    if (!categoriesRes.error) setCategories((categoriesRes.data as Category[]) ?? []);
    if (!providersRes.error) {
      const map: Record<string, string | null> = {};
      const qty: Record<string, number | null> = {};
      ((providersRes.data as unknown as Array<{ id: string; service_id: string | null; available_qty?: number | null }>) ?? []).forEach((p) => {
        map[p.id] = p.service_id;
        qty[p.id] = p.available_qty ?? null;
      });
      setLinkedService(map);
      setReportedQty(qty);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  useRealtimeRefresh('admin-provider-submissions', ['provider_submissions'], () => void fetchAll(), { enabled: !missingTable });

  const serviceById = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  const comboCategory = useMemo(
    () => categories.find((c) => c.name.toLowerCase() === 'combos')?.name ?? 'Combos',
    [categories],
  );

  const storeOf = (sub: Submission) => {
    const id = sub.provider_row_id ? linkedService[sub.provider_row_id] : null;
    return id ? serviceById.get(id) ?? null : null;
  };

  const openApproval = (sub: Submission) => {
    if (!drafts[sub.id]) {
      const store = storeOf(sub);
      const regular = store ? store.promo_regular_price ?? store.price : null;
      const delta = sub.previous_cost !== null ? sub.cost - sub.previous_cost : 0;
      setDrafts((prev) => ({
        ...prev,
        [sub.id]: {
          mode: 'create',
          name: sub.product_name,
          category: sub.kind === 'combo' ? comboCategory : (categories[0]?.name ?? 'Streaming'),
          plan_type: guessPlan(sub.duration_label),
          account_type: sub.profiles_per_account === 1 ? 'Perfil' : '',
          group_name: '',
          price: '',
          is_available: true,
          service_id: '',
          included: [],
          comboSearch: '',
          // Sugerencias: el precio de venta se mueve lo mismo que el costo.
          sale_price: store && sub.kind === 'price_change' ? String(round2(Math.max(0.01, regular! + delta))) : '',
          promo_price: store && sub.kind === 'promo' ? String(round2(Math.max(0.01, regular! + delta))) : '',
          // Por defecto sí: 0 → agotado; vuelve a haber y estaba agotado → se quita.
          syncStock: true,
          note: '',
        },
      }));
    }
    setOpenId(sub.id);
  };

  const setDraft = (id: string, patch: Partial<ApprovalDraft>) =>
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  /** true = marcar agotado, false = quitar agotado, null = nada que hacer en la tienda. */
  const stockAction = (sub: Submission): boolean | null => {
    const store = storeOf(sub);
    if (!store || sub.available_qty == null) return null;
    if (sub.available_qty === 0) return store.manual_out_of_stock ? null : true;
    return store.manual_out_of_stock ? false : null;
  };

  const review = async (sub: Submission, approve: boolean) => {
    const draft = drafts[sub.id];
    let store: Record<string, unknown> | null = null;

    if (approve && draft) {
      if (sub.kind === 'new_product' || sub.kind === 'combo') {
        if (draft.mode === 'create') {
          const price = parseFloat(draft.price.replace(',', '.'));
          if (!Number.isFinite(price) || price <= 0) {
            toast.error('Escribe el precio de venta en tu tienda');
            return;
          }
          store = {
            mode: 'create',
            name: draft.name.trim(),
            category: draft.category,
            plan_type: draft.plan_type,
            duration_days: planTypeToDays(draft.plan_type),
            account_type: draft.account_type.trim(),
            group_name: draft.group_name.trim(),
            price,
            is_available: draft.is_available,
            included_service_ids: sub.kind === 'combo' ? draft.included : undefined,
          };
        } else if (draft.mode === 'link') {
          if (!draft.service_id) {
            toast.error('Elige el producto de tu tienda');
            return;
          }
          store = { mode: 'link', service_id: draft.service_id };
        } else {
          store = { mode: 'none' };
        }
      } else if (sub.kind === 'stock') {
        const action = stockAction(sub);
        if (action !== null && draft.syncStock) store = { stock_out: action };
      } else if (sub.kind === 'price_change' || sub.kind === 'promo') {
        const raw = (sub.kind === 'price_change' ? draft.sale_price : draft.promo_price).trim();
        if (raw) {
          const value = parseFloat(raw.replace(',', '.'));
          if (!Number.isFinite(value) || value <= 0) {
            toast.error('Escribe un precio válido o deja el campo vacío');
            return;
          }
          store = sub.kind === 'price_change' ? { sale_price: value } : { promo_price: value };
        }
      }
    }

    setBusyId(sub.id);
    const { error } = await supabase.rpc('provider_submission_review' as never, {
      _id: sub.id,
      _approve: approve,
      _admin_note: draft?.note.trim() || null,
      _store: store,
    } as never);
    setBusyId(null);
    if (error) {
      const outdated = /provider_submission_review|function .* does not exist|_store/i.test(error.message || '');
      toast.error(outdated
        ? 'Falta correr el SQL 20261114010000_provider_portal_store.sql en Supabase'
        : error.message || 'No se pudo guardar la revisión');
      return;
    }
    toast.success(approve ? 'Aprobado y aplicado' : 'Rechazado');
    // Mismo aviso a resellers que cuando cambias el precio en Inventario.
    const store_ = storeOf(sub);
    if (approve && sub.kind === 'price_change' && store && typeof store.sale_price === 'number' && store_) {
      await notifyResellersOfServicePriceChange(store_.id, Number(store_.price), Number(store.sale_price));
    }
    setOpenId(null);
    void fetchAll();
    onApplied?.();
  };

  if (loading) return null;

  if (missingTable) {
    return (
      <div className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/[0.05] px-4 py-3 text-xs text-amber-200">
        El portal de proveedores todavía no está activo: falta correr el SQL <code>20261114000000_provider_portal.sql</code> en Supabase.
      </div>
    );
  }

  const pending = rows.filter((r) => r.status === 'pending');
  const history = rows.filter((r) => r.status !== 'pending').slice(0, 20);

  return (
    <section className="mb-5 rounded-xl border border-border/60">
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <Inbox className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">Pendientes de proveedores</h3>
        {pending.length > 0 ? (
          <span className="rounded-full bg-amber-400/15 px-2 py-px text-[11px] font-semibold text-amber-300">{pending.length} por aprobar</span>
        ) : (
          <span className="text-[11px] text-muted-foreground">Nada pendiente</span>
        )}
        {history.length > 0 && (
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
            Historial <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showHistory ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {pending.length === 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          Lo que carguen tus proveedores desde su enlace (productos, combos, cambios de precio, promociones y stock) aparece aquí. Nada llega a la tienda hasta que lo apruebes.
        </p>
      )}

      {pending.map((sub) => {
        const busy = busyId === sub.id;
        const isNew = sub.kind === 'new_product' || sub.kind === 'combo';
        const up = sub.previous_cost !== null && sub.cost > sub.previous_cost;
        const store = storeOf(sub);
        const draft = drafts[sub.id];
        const open = openId === sub.id && draft;
        const salePrice = draft ? parseFloat(draft.price.replace(',', '.')) : NaN;
        const comboMatches = draft && sub.kind === 'combo'
          ? services.filter((s) => s.name.toLowerCase().includes(draft.comboSearch.trim().toLowerCase())).slice(0, 40)
          : [];

        return (
          <div key={sub.id} className="border-t border-border/40 px-4 py-3 first:border-t-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2 py-px text-[11px] font-semibold ${KIND_CLASSES[sub.kind]}`}>
                {sub.kind === 'price_change' ? (up ? 'Aumento de precio' : 'Baja de precio') : SUBMISSION_KIND_LABELS[sub.kind]}
              </span>
              <span className="text-xs font-semibold text-foreground">{sub.provider_name}</span>
              <span className="text-[11px] text-muted-foreground">· {formatShortDate(sub.created_at)}</span>
            </div>
            <p className="mt-1.5 text-sm font-medium text-foreground">{sub.product_name}</p>
            {sub.kind === 'stock' ? (
              <p className="text-xs text-muted-foreground">
                Stock: {sub.provider_row_id && reportedQty[sub.provider_row_id] != null && <>{stockLabel(reportedQty[sub.provider_row_id])} → </>}
                <span className={`font-semibold ${sub.available_qty === 0 ? 'text-red-300' : 'text-foreground'}`}>{stockLabel(sub.available_qty)}</span>
              </p>
            ) : (
            <p className="text-xs text-muted-foreground">
              Costo: {sub.previous_cost !== null && <>{formatUsd(sub.previous_cost)} → </>}
              <span className={`font-semibold ${sub.kind === 'price_change' ? (up ? 'text-red-300' : 'text-emerald-400') : 'text-foreground'}`}>{formatUsd(sub.cost)}</span>
              {sub.kind === 'price_change' && <> ({priceChangeLabel(sub.previous_cost, sub.cost).toLowerCase()})</>}
              {sub.kind === 'promo' && (
                <> · {sub.promo_starts_at ? `del ${formatShortDate(sub.promo_starts_at)} ` : ''}hasta el {formatShortDate(sub.promo_ends_at)}</>
              )}
              {isNew && (
                <> · {sub.profiles_per_account === 1 ? 'por perfil' : `cuenta de ${sub.profiles_per_account} perfiles`}{sub.duration_label ? ` · ${sub.duration_label}` : ''}{sub.available_qty != null ? ` · ${stockLabel(sub.available_qty)}` : ''}</>
              )}
            </p>
            )}
            {!isNew && (
              <p className="text-xs text-muted-foreground">
                En tu tienda: {store ? <><span className="text-foreground">{store.name}</span> · {formatUsd(store.price)}{store.promo_regular_price != null ? ` (en promo, regular ${formatUsd(store.promo_regular_price)})` : ''}{store.manual_out_of_stock ? ' · marcado Agotado' : ''}</> : <span className="text-amber-300/90">sin vincular</span>}
              </p>
            )}
            {sub.combo_items && <p className="mt-1 text-xs text-foreground/80">Incluye: {sub.combo_items}</p>}
            {sub.notes && <p className="mt-1 text-xs text-foreground/80">Nota del proveedor: {sub.notes}</p>}

            {!open && (
              <div className="mt-2.5 flex gap-2">
                <button type="button" onClick={() => openApproval(sub)} className="admin-btn primary inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> Revisar y aprobar
                </button>
                <button type="button" disabled={busy} onClick={() => void review(sub, false)} className="admin-btn inline-flex items-center gap-1.5">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Rechazar
                </button>
              </div>
            )}

            {open && (
              <div className="mt-3 rounded-lg border border-primary/30 bg-primary/[0.03] p-3">
                {isNew && (
                  <>
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {([
                        ['create', sub.kind === 'combo' ? 'Crear combo en la tienda' : 'Crear en la tienda'],
                        ['link', 'Vincular a uno existente'],
                        ['none', 'Solo en el catálogo del proveedor'],
                      ] as const).map(([mode, text]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setDraft(sub.id, { mode })}
                          className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${draft.mode === mode ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-secondary'}`}
                        >
                          {text}
                        </button>
                      ))}
                    </div>

                    {draft.mode === 'create' && (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="sm:col-span-2">
                          <span className={LABEL}>Nombre en tu tienda</span>
                          <input className={INPUT} value={draft.name} onChange={(e) => setDraft(sub.id, { name: e.target.value })} />
                        </label>
                        <label>
                          <span className={LABEL}>Categoría</span>
                          <select className={INPUT} value={draft.category} onChange={(e) => setDraft(sub.id, { category: e.target.value })}>
                            {categories.length === 0 && <option value={draft.category}>{draft.category}</option>}
                            {categories.map((c) => (
                              <option key={c.id} value={c.name}>{c.name}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span className={LABEL}>Plan</span>
                          <select className={INPUT} value={draft.plan_type} onChange={(e) => setDraft(sub.id, { plan_type: e.target.value })}>
                            {PLAN_DURATION_OPTIONS.map((opt) => (
                              <option key={opt.days} value={opt.label}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span className={LABEL}>Tipo de cuenta (opcional)</span>
                          <input className={INPUT} value={draft.account_type} onChange={(e) => setDraft(sub.id, { account_type: e.target.value })} placeholder="Ej.: Perfil, Cuenta completa" />
                        </label>
                        <label>
                          <span className={LABEL}>Grupo de variantes (opcional)</span>
                          <input className={INPUT} value={draft.group_name} onChange={(e) => setDraft(sub.id, { group_name: e.target.value })} placeholder="Ej.: Netflix" />
                        </label>
                        <label>
                          <span className={LABEL}>Precio de venta (USD)</span>
                          <input className={INPUT} inputMode="decimal" value={draft.price} onChange={(e) => setDraft(sub.id, { price: e.target.value })} placeholder="0.00" />
                          {Number.isFinite(salePrice) && salePrice > 0 && (
                            <span className={`mt-1 block text-[11px] ${salePrice - sub.cost / Math.max(1, sub.profiles_per_account) > 0 ? 'text-emerald-400' : 'text-red-300'}`}>
                              Ganancia aprox. {formatUsd(salePrice - sub.cost / Math.max(1, sub.profiles_per_account))} por {sub.profiles_per_account === 1 ? 'venta' : 'perfil'}
                            </span>
                          )}
                        </label>
                        <label className="flex items-center gap-2 self-end pb-2 text-xs">
                          <input type="checkbox" checked={draft.is_available} onChange={(e) => setDraft(sub.id, { is_available: e.target.checked })} />
                          Mostrar en el catálogo al aprobar
                        </label>
                        {sub.kind === 'combo' && (
                          <div className="sm:col-span-2">
                            <span className={LABEL}>Servicios que incluye ({draft.included.length})</span>
                            {draft.included.length > 0 && (
                              <div className="mb-1.5 flex flex-wrap gap-1">
                                {draft.included.map((id) => (
                                  <button key={id} type="button" onClick={() => setDraft(sub.id, { included: draft.included.filter((x) => x !== id) })} className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                                    {serviceById.get(id)?.name ?? 'Servicio'} ✕
                                  </button>
                                ))}
                              </div>
                            )}
                            <input className={INPUT} value={draft.comboSearch} onChange={(e) => setDraft(sub.id, { comboSearch: e.target.value })} placeholder="Buscar servicio para agregar" />
                            {draft.comboSearch.trim() && (
                              <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-border">
                                {comboMatches.filter((s) => !draft.included.includes(s.id)).map((s) => (
                                  <button key={s.id} type="button" onClick={() => setDraft(sub.id, { included: [...draft.included, s.id], comboSearch: '' })} className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-secondary">
                                    {s.name} <span className="text-muted-foreground">· {s.plan_type ?? ''}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                            <p className="mt-1 text-[11px] text-muted-foreground">Son las cuentas que se entregan con el combo. Puedes ajustarlas después en Inventario.</p>
                          </div>
                        )}
                      </div>
                    )}

                    {draft.mode === 'link' && (
                      <label className="block">
                        <span className={LABEL}>Producto de tu tienda</span>
                        <select className={INPUT} value={draft.service_id} onChange={(e) => setDraft(sub.id, { service_id: e.target.value })}>
                          <option value="">Elige un producto</option>
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}{s.plan_type ? ` · ${s.plan_type}` : ''}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}

                {sub.kind === 'price_change' && (
                  store ? (
                    <label className="block max-w-xs">
                      <span className={LABEL}>Precio de venta en tu tienda (hoy {formatUsd(store.promo_regular_price ?? store.price)})</span>
                      <input className={INPUT} inputMode="decimal" value={draft.sale_price} onChange={(e) => setDraft(sub.id, { sale_price: e.target.value })} placeholder="Déjalo vacío para no cambiarlo" />
                      <span className="mt-1 block text-[11px] text-muted-foreground">Sugerido: sube o baja lo mismo que el costo. Vacío = solo cambia el costo.</span>
                    </label>
                  ) : (
                    <p className="text-xs text-muted-foreground">Este producto del proveedor no está vinculado a tu tienda: al aprobar solo cambia su costo.</p>
                  )
                )}

                {sub.kind === 'promo' && (
                  store ? (
                    <label className="block max-w-xs">
                      <span className={LABEL}>Precio de promoción en tu tienda (hoy {formatUsd(store.price)})</span>
                      <input className={INPUT} inputMode="decimal" value={draft.promo_price} onChange={(e) => setDraft(sub.id, { promo_price: e.target.value })} placeholder="Déjalo vacío para no hacer promo" />
                      <span className="mt-1 block text-[11px] text-muted-foreground">Se programa en la tienda con las mismas fechas y vuelve solo al precio regular al terminar.</span>
                    </label>
                  ) : (
                    <p className="text-xs text-muted-foreground">Este producto del proveedor no está vinculado a tu tienda: la promoción solo queda anotada en su catálogo.</p>
                  )
                )}

                {sub.kind === 'stock' && (() => {
                  const action = stockAction(sub);
                  if (!store) {
                    return <p className="text-xs text-muted-foreground">Este producto del proveedor no está vinculado a tu tienda: al aprobar solo se guarda la cantidad.</p>;
                  }
                  if (action === null) {
                    return <p className="text-xs text-muted-foreground">Al aprobar se guarda la cantidad. En tu tienda no hace falta cambiar nada.</p>;
                  }
                  return (
                    <label className="flex items-start gap-2 text-xs">
                      <input type="checkbox" className="mt-0.5" checked={draft.syncStock} onChange={(e) => setDraft(sub.id, { syncStock: e.target.checked })} />
                      <span>
                        {action
                          ? <>Marcar <b>{store.name}</b> como <b>Agotado</b> en la tienda (no se podrá comprar hasta que haya stock).</>
                          : <>Quitar <b>Agotado</b> de <b>{store.name}</b> en la tienda para que se pueda comprar otra vez.</>}
                      </span>
                    </label>
                  );
                })()}

                <label className="mt-2.5 block">
                  <span className={LABEL}>Nota para el proveedor (opcional)</span>
                  <input className={INPUT} value={draft.note} onChange={(e) => setDraft(sub.id, { note: e.target.value })} maxLength={300} />
                </label>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void review(sub, true)} className="admin-btn primary inline-flex items-center gap-1.5">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Aprobar
                  </button>
                  <button type="button" disabled={busy} onClick={() => void review(sub, false)} className="admin-btn inline-flex items-center gap-1.5">
                    <X className="h-3.5 w-3.5" /> Rechazar
                  </button>
                  <button type="button" onClick={() => setOpenId(null)} className="admin-btn">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {showHistory && history.length > 0 && (
        <div className="border-t border-border/60 bg-secondary/20">
          {history.map((sub) => (
            <div key={sub.id} className="flex items-start gap-2 border-t border-border/30 px-4 py-2 text-xs first:border-t-0">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{sub.product_name}</span>
                <span className="text-muted-foreground"> · {sub.provider_name} · {SUBMISSION_KIND_LABELS[sub.kind]} · {sub.kind === 'stock' ? stockLabel(sub.available_qty) : formatUsd(sub.cost)} · {formatShortDate(sub.reviewed_at)}</span>
                {sub.admin_note && <span className="block text-muted-foreground">Nota: {sub.admin_note}</span>}
              </div>
              <span className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-semibold ${SUBMISSION_STATUS_CLASSES[sub.status]}`}>
                {SUBMISSION_STATUS_LABELS[sub.status]}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

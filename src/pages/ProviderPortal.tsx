import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Boxes, Clock, Layers, Loader2, Package, Plus, Tag, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useSEO } from '@/hooks/useSEO';
import logo from '@/assets/vortex-logo.png';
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

interface PortalProduct {
  id: string;
  product_name: string;
  cost: number;
  profiles_per_account: number;
  available_qty?: number | null;
  stock_updated_at?: string | null;
  promo_cost: number | null;
  promo_starts_at: string | null;
  promo_ends_at: string | null;
}

interface PortalSubmission {
  id: string;
  kind: ProviderSubmissionKind;
  product_name: string;
  cost: number;
  previous_cost: number | null;
  available_qty?: number | null;
  promo_starts_at: string | null;
  promo_ends_at: string | null;
  status: ProviderSubmissionStatus;
  admin_note: string | null;
  created_at: string;
}

interface PortalData {
  provider_name: string;
  products: PortalProduct[];
  submissions: PortalSubmission[];
}

type FormState = {
  kind: ProviderSubmissionKind;
  product?: PortalProduct;
  product_name: string;
  cost: string;
  profiles_per_account: string;
  duration_label: string;
  combo_items: string;
  available_qty: string;
  promo_starts_at: string;
  promo_ends_at: string;
  notes: string;
};

const emptyForm = (kind: ProviderSubmissionKind, product?: PortalProduct): FormState => ({
  kind,
  product,
  product_name: '',
  cost: '',
  profiles_per_account: '1',
  duration_label: '',
  combo_items: '',
  available_qty: product?.available_qty != null ? String(product.available_qty) : '',
  promo_starts_at: '',
  promo_ends_at: '',
  notes: '',
});

const CARD = 'rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]';
const INPUT =
  'h-[42px] w-full rounded-[11px] border border-[#283042] bg-white/[0.03] px-3 text-sm text-white outline-none transition placeholder:text-[#647086] focus:border-[#1a8cff]';
const LABEL = 'mb-1.5 block text-xs font-medium text-[#98a1b3]';

/**
 * Página pública del proveedor: entra con el enlace privado que le comparte
 * el admin (Admin → Proveedores). Puede proponer productos nuevos, cambios de
 * precio, promociones por tiempo limitado y combos; todo queda pendiente
 * hasta que el admin lo aprueba.
 */
const ProviderPortal = () => {
  const { token = '' } = useParams<{ token: string }>();
  useSEO({
    title: 'Portal de proveedor | Vortex Streaming',
    description: 'Carga tus productos y precios para Vortex Streaming.',
    path: '/proveedor',
    noindex: true,
  });

  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const { data: result, error } = await supabase.rpc('provider_portal_get' as never, { _token: token } as never);
    if (error) {
      setLoadError(error.message?.includes('inválido') ? 'Este enlace no es válido o fue desactivado. Pide uno nuevo.' : 'No se pudo cargar el portal. Intenta de nuevo.');
      setData(null);
    } else {
      setLoadError(null);
      setData(result as unknown as PortalData);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openForm = (kind: ProviderSubmissionKind, product?: PortalProduct) => {
    setForm(emptyForm(kind, product));
    requestAnimationFrame(() => document.getElementById('provider-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const update = (field: keyof FormState, value: string) => setForm((prev) => (prev ? { ...prev, [field]: value } : prev));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const qtyText = form.available_qty.trim();
    const qty = qtyText ? Number(qtyText) : null;
    if (qty !== null && (!Number.isInteger(qty) || qty < 0)) {
      toast.error('Escribe una cantidad válida (0 si no tienes)');
      return;
    }
    if (form.kind === 'stock' && qty === null) {
      toast.error('Escribe cuántas unidades tienes disponibles');
      return;
    }
    const cost = parseFloat(form.cost.replace(',', '.'));
    if (form.kind !== 'stock' && (!Number.isFinite(cost) || cost <= 0)) {
      toast.error('Escribe un precio válido en dólares');
      return;
    }
    if ((form.kind === 'new_product' || form.kind === 'combo') && form.product_name.trim().length < 2) {
      toast.error('Escribe el nombre del producto');
      return;
    }
    if (form.kind === 'promo' && !form.promo_ends_at) {
      toast.error('Elige hasta cuándo dura la promoción');
      return;
    }

    const payload: Record<string, unknown> = {
      cost: form.kind === 'stock' ? null : cost,
      notes: form.notes.trim(),
    };
    if (form.kind === 'stock' || form.kind === 'new_product' || form.kind === 'combo') payload.available_qty = qty;
    if (form.product) payload.provider_row_id = form.product.id;
    if (form.kind === 'new_product' || form.kind === 'combo') {
      payload.product_name = form.product_name.trim();
      payload.profiles_per_account = parseInt(form.profiles_per_account, 10) || 1;
      payload.duration_label = form.duration_label.trim();
    }
    if (form.kind === 'combo') payload.combo_items = form.combo_items.trim();
    if (form.kind === 'promo') {
      // Fechas del día completo en hora de Venezuela (UTC-4).
      if (form.promo_starts_at) payload.promo_starts_at = `${form.promo_starts_at}T00:00:00-04:00`;
      payload.promo_ends_at = `${form.promo_ends_at}T23:59:59-04:00`;
    }

    setSending(true);
    const { error } = await supabase.rpc('provider_portal_submit' as never, { _token: token, _kind: form.kind, _data: payload } as never);
    setSending(false);
    if (error) {
      toast.error(error.message || 'No se pudo enviar');
      return;
    }
    toast.success('Enviado. Te avisaremos cuando se revise.');
    setForm(null);
    void load();
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#04060b] text-white">
        <Loader2 className="h-5 w-5 animate-spin text-[#5aaeff]" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#04060b] px-4 text-white">
        <div className={`${CARD} max-w-sm px-6 py-8 text-center`}>
          <img src={logo} alt="Vortex Streaming" className="mx-auto h-10 w-10" />
          <p className="mt-4 font-display text-lg font-semibold">Portal de proveedor</p>
          <p className="mt-2 text-sm text-[#98a1b3]">{loadError}</p>
        </div>
      </div>
    );
  }

  const pendingCount = data.submissions.filter((s) => s.status === 'pending').length;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-[#04060b] text-white">
      <header className="border-b border-[#1c2230] bg-[#080b12]/90">
        <div className="mx-auto flex max-w-[960px] items-center gap-3 px-4 py-3">
          <img src={logo} alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold italic leading-tight">
              VORTEX <span className="text-[#1a8cff]">STREAMING</span>
            </p>
            <p className="text-[11px] text-[#647086]">Portal de proveedor</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[960px] space-y-4 px-4 py-6">
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Proveedor</p>
          <h1 className="mt-1 font-display text-[26px] font-bold leading-tight">{data.provider_name}</h1>
          <p className="mt-1 text-[13px] text-[#98a1b3]">
            Carga productos nuevos, cambia tus precios, crea promociones o actualiza tu stock. Cada cambio queda pendiente hasta que Vortex lo apruebe.
          </p>
        </section>

        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5">
          <button type="button" onClick={() => openForm('new_product')} className={`${CARD} flex items-center gap-3 px-4 py-3.5 text-left transition hover:border-[#1a8cff]/50`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#1a8cff]/[0.12] text-[#5aaeff]"><Plus className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Producto nuevo</span>
              <span className="block truncate text-xs text-[#647086]">Algo que todavía no vendes aquí</span>
            </span>
          </button>
          <button type="button" onClick={() => openForm('combo')} className={`${CARD} flex items-center gap-3 px-4 py-3.5 text-left transition hover:border-[#1a8cff]/50`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#a78bfa]/[0.12] text-[#c4b5fd]"><Boxes className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Combo</span>
              <span className="block truncate text-xs text-[#647086]">Varios servicios en un precio</span>
            </span>
          </button>
        </div>

        {form && (
          <form id="provider-form" onSubmit={handleSubmit} className={`${CARD} scroll-mt-4 border-[#1a8cff]/45 p-4`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">
                {SUBMISSION_KIND_LABELS[form.kind]}
                {form.product && <span className="font-sans text-sm font-normal text-[#98a1b3]"> · {form.product.product_name}</span>}
              </h2>
              <button type="button" onClick={() => setForm(null)} className="text-xs font-semibold text-[#98a1b3] hover:text-white">
                Cancelar
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(form.kind === 'new_product' || form.kind === 'combo') && (
                <>
                  <label className="sm:col-span-2">
                    <span className={LABEL}>Nombre del {form.kind === 'combo' ? 'combo' : 'producto'}</span>
                    <input className={INPUT} value={form.product_name} onChange={(e) => update('product_name', e.target.value)} maxLength={120} placeholder={form.kind === 'combo' ? 'Ej.: Netflix + Disney+ perfil' : 'Ej.: Netflix perfil 1 mes'} />
                  </label>
                  {form.kind === 'combo' && (
                    <label className="sm:col-span-2">
                      <span className={LABEL}>Qué incluye</span>
                      <textarea className={`${INPUT} h-20 py-2`} value={form.combo_items} onChange={(e) => update('combo_items', e.target.value)} maxLength={500} placeholder="Ej.: 1 perfil de Netflix y 1 perfil de Disney+, 1 mes" />
                    </label>
                  )}
                  <label>
                    <span className={LABEL}>Duración</span>
                    <input className={INPUT} value={form.duration_label} onChange={(e) => update('duration_label', e.target.value)} maxLength={40} placeholder="Ej.: 1 mes" />
                  </label>
                  <label>
                    <span className={LABEL}>Perfiles por cuenta</span>
                    <input className={INPUT} type="number" min={1} max={50} value={form.profiles_per_account} onChange={(e) => update('profiles_per_account', e.target.value)} />
                  </label>
                  <label>
                    <span className={LABEL}>Cantidad disponible (opcional)</span>
                    <input className={INPUT} type="number" min={0} inputMode="numeric" value={form.available_qty} onChange={(e) => update('available_qty', e.target.value)} placeholder="Ej.: 10" />
                  </label>
                </>
              )}

              {form.product && form.kind !== 'stock' && (
                <div className="rounded-[11px] border border-[#283042] px-3 py-2 sm:col-span-2">
                  <p className="text-[11px] text-[#647086]">Precio actual</p>
                  <p className="font-display text-lg font-bold tabular-nums">{formatUsd(form.product.cost)}</p>
                </div>
              )}

              {form.kind === 'stock' && form.product && (
                <>
                  <div className="rounded-[11px] border border-[#283042] px-3 py-2 sm:col-span-2">
                    <p className="text-[11px] text-[#647086]">Informado ahora</p>
                    <p className="font-display text-lg font-bold">{stockLabel(form.product.available_qty)}</p>
                  </div>
                  <label>
                    <span className={LABEL}>Unidades disponibles</span>
                    <input className={INPUT} type="number" min={0} inputMode="numeric" value={form.available_qty} onChange={(e) => update('available_qty', e.target.value)} placeholder="0 si no tienes" />
                    <span className="mt-1 block text-xs text-[#647086]">
                      {form.product.profiles_per_account === 1 ? 'Perfiles que puedes entregar.' : `Cuentas de ${form.product.profiles_per_account} perfiles que puedes entregar.`}
                    </span>
                  </label>
                </>
              )}

              {form.kind !== 'stock' && (
              <label>
                <span className={LABEL}>
                  {form.kind === 'promo' ? 'Precio de promoción (USD)' : form.kind === 'price_change' ? 'Precio nuevo (USD)' : 'Tu precio (USD)'}
                </span>
                <input className={INPUT} inputMode="decimal" value={form.cost} onChange={(e) => update('cost', e.target.value)} placeholder="0.00" />
                {form.kind === 'price_change' && form.product && parseFloat(form.cost) > 0 && (
                  <span className="mt-1 block text-xs text-[#98a1b3]">{priceChangeLabel(form.product.cost, parseFloat(form.cost.replace(',', '.')))}</span>
                )}
              </label>
              )}

              {form.kind === 'promo' && (
                <>
                  <label>
                    <span className={LABEL}>Desde (opcional)</span>
                    <input className={INPUT} type="date" min={today} value={form.promo_starts_at} onChange={(e) => update('promo_starts_at', e.target.value)} />
                  </label>
                  <label>
                    <span className={LABEL}>Hasta</span>
                    <input className={INPUT} type="date" min={form.promo_starts_at || today} value={form.promo_ends_at} onChange={(e) => update('promo_ends_at', e.target.value)} />
                  </label>
                </>
              )}

              <label className="sm:col-span-2">
                <span className={LABEL}>Nota (opcional)</span>
                <input className={INPUT} value={form.notes} onChange={(e) => update('notes', e.target.value)} maxLength={500} placeholder="Algo que debamos saber" />
              </label>
            </div>

            <button type="submit" disabled={sending} className="mt-4 inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-[11px] bg-[#2563eb] text-sm font-semibold transition hover:bg-[#1d4ed8] disabled:opacity-60 sm:w-auto sm:px-6">
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}
              Enviar para aprobación
            </button>
          </form>
        )}

        <section className={`${CARD} overflow-hidden`}>
          <div className="flex items-center gap-2 border-b border-[#1c2230] px-4 py-3">
            <Package className="h-4 w-4 text-[#5aaeff]" />
            <h2 className="font-display text-[15px] font-semibold">Tus productos</h2>
            <span className="ml-auto text-xs text-[#647086]">{data.products.length}</span>
          </div>
          {data.products.length === 0 ? (
            <p className="px-4 py-6 text-sm text-[#98a1b3]">Todavía no tienes productos aprobados. Carga el primero con "Producto nuevo".</p>
          ) : (
            data.products.map((product) => (
              <div key={product.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[#1c2230] px-4 py-3 first:border-t-0">
                <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                  <p className="text-sm font-semibold">{product.product_name}</p>
                  <p className="text-xs text-[#98a1b3]">
                    <span className="font-semibold text-white tabular-nums">{formatUsd(product.cost)}</span>
                    {' · '}
                    {product.profiles_per_account === 1 ? 'por perfil' : `cuenta de ${product.profiles_per_account} perfiles`}
                    {' · '}
                    <span className={product.available_qty === 0 ? 'text-red-300' : product.available_qty == null ? 'text-[#647086]' : 'text-white'}>
                      {stockLabel(product.available_qty)}
                    </span>
                    {product.promo_cost !== null && product.promo_ends_at && (
                      <span className="ml-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-1.5 py-px text-[11px] font-semibold text-emerald-400">
                        Promo {formatUsd(product.promo_cost)} hasta {formatShortDate(product.promo_ends_at)}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => openForm('price_change', product)} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#283042] px-2.5 text-xs font-semibold hover:bg-white/[0.06]">
                    <TrendingUp className="h-3.5 w-3.5 text-[#5aaeff]" /> Precio
                  </button>
                  <button type="button" onClick={() => openForm('promo', product)} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#283042] px-2.5 text-xs font-semibold hover:bg-white/[0.06]">
                    <Tag className="h-3.5 w-3.5 text-emerald-400" /> Promoción
                  </button>
                  <button type="button" onClick={() => openForm('stock', product)} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#283042] px-2.5 text-xs font-semibold hover:bg-white/[0.06]">
                    <Layers className="h-3.5 w-3.5 text-amber-300" /> Stock
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        <section className={`${CARD} overflow-hidden`}>
          <div className="flex items-center gap-2 border-b border-[#1c2230] px-4 py-3">
            <Clock className="h-4 w-4 text-[#5aaeff]" />
            <h2 className="font-display text-[15px] font-semibold">Tus envíos</h2>
            {pendingCount > 0 && <span className="ml-auto text-xs text-amber-300">{pendingCount} pendiente{pendingCount === 1 ? '' : 's'}</span>}
          </div>
          {data.submissions.length === 0 ? (
            <p className="px-4 py-6 text-sm text-[#98a1b3]">Aquí verás lo que envíes y si fue aprobado.</p>
          ) : (
            data.submissions.map((sub) => (
              <div key={sub.id} className="border-t border-[#1c2230] px-4 py-3 first:border-t-0">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{sub.product_name}</p>
                    <p className="text-xs text-[#98a1b3]">
                      {SUBMISSION_KIND_LABELS[sub.kind]} · {sub.kind === 'stock' ? (
                        <span className="font-semibold text-white">{stockLabel(sub.available_qty)}</span>
                      ) : (
                        <>
                          {sub.previous_cost !== null ? `${formatUsd(sub.previous_cost)} → ` : ''}
                          <span className="font-semibold text-white">{formatUsd(sub.cost)}</span>
                        </>
                      )}
                      {sub.kind === 'promo' && sub.promo_ends_at ? ` hasta ${formatShortDate(sub.promo_ends_at)}` : ''}
                      {' · '}
                      {formatShortDate(sub.created_at)}
                    </p>
                    {sub.admin_note && <p className="mt-1 text-xs text-[#c9d1de]">Nota de Vortex: {sub.admin_note}</p>}
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-px text-[11px] font-semibold ${SUBMISSION_STATUS_CLASSES[sub.status]}`}>
                    {SUBMISSION_STATUS_LABELS[sub.status]}
                  </span>
                </div>
              </div>
            ))
          )}
        </section>
      </main>
    </div>
  );
};

export default ProviderPortal;

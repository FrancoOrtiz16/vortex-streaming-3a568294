import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Inbox, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import {
  SUBMISSION_KIND_LABELS,
  SUBMISSION_STATUS_CLASSES,
  SUBMISSION_STATUS_LABELS,
  formatShortDate,
  formatUsd,
  priceChangeLabel,
  type ProviderSubmissionKind,
  type ProviderSubmissionStatus,
} from '@/lib/providerPortal';

interface Submission {
  id: string;
  provider_name: string;
  kind: ProviderSubmissionKind;
  product_name: string;
  cost: number;
  previous_cost: number | null;
  profiles_per_account: number;
  duration_label: string | null;
  combo_items: string | null;
  promo_starts_at: string | null;
  promo_ends_at: string | null;
  notes: string | null;
  status: ProviderSubmissionStatus;
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

interface ServiceOption {
  id: string;
  name: string;
}

const KIND_CLASSES: Record<ProviderSubmissionKind, string> = {
  new_product: 'border-[#1a8cff]/35 bg-[#1a8cff]/[0.1] text-[#5aaeff]',
  combo: 'border-violet-400/35 bg-violet-400/[0.1] text-violet-300',
  price_change: 'border-amber-400/35 bg-amber-400/[0.1] text-amber-300',
  promo: 'border-emerald-400/35 bg-emerald-400/[0.1] text-emerald-400',
};

/**
 * Bandeja de Admin → Proveedores con lo que mandan los proveedores desde su
 * enlace. Nada se aplica hasta que el admin aprueba
 * (provider_submission_review en la base).
 */
export function ProviderSubmissionsPanel({ services }: { services: ServiceOption[] }) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [linkService, setLinkService] = useState<Record<string, string>>({});

  const fetchRows = useCallback(async () => {
    const { data, error } = await supabase
      .from('provider_submissions' as never)
      .select('id, provider_name, kind, product_name, cost, previous_cost, profiles_per_account, duration_label, combo_items, promo_starts_at, promo_ends_at, notes, status, admin_note, reviewed_at, created_at')
      .order('created_at', { ascending: false })
      .limit(80);
    if (error) {
      // La tabla no existe hasta que se corre el SQL del portal.
      setMissingTable(true);
      setRows([]);
    } else {
      setMissingTable(false);
      setRows((data as unknown as Submission[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchRows();
  }, [fetchRows]);

  useRealtimeRefresh('admin-provider-submissions', ['provider_submissions'], () => void fetchRows(), { enabled: !missingTable });

  const review = async (sub: Submission, approve: boolean) => {
    setBusyId(sub.id);
    const { error } = await supabase.rpc('provider_submission_review' as never, {
      _id: sub.id,
      _approve: approve,
      _admin_note: notes[sub.id]?.trim() || null,
      _service_id: linkService[sub.id] || null,
    } as never);
    setBusyId(null);
    if (error) {
      toast.error(error.message || 'No se pudo guardar la revisión');
      return;
    }
    toast.success(approve ? 'Aprobado y aplicado' : 'Rechazado');
    void fetchRows();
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
        <h3 className="text-sm font-semibold">Envíos de proveedores</h3>
        {pending.length > 0 ? (
          <span className="rounded-full bg-amber-400/15 px-2 py-px text-[11px] font-semibold text-amber-300">{pending.length} por revisar</span>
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
          Cuando un proveedor cargue un producto, un cambio de precio, una promoción o un combo desde su enlace, aparecerá aquí para que lo apruebes.
        </p>
      )}

      {pending.map((sub) => {
        const busy = busyId === sub.id;
        const isNew = sub.kind === 'new_product' || sub.kind === 'combo';
        const up = sub.previous_cost !== null && sub.cost > sub.previous_cost;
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
            <p className="text-xs text-muted-foreground">
              {sub.previous_cost !== null && <>{formatUsd(sub.previous_cost)} → </>}
              <span className={`font-semibold ${sub.kind === 'price_change' ? (up ? 'text-red-300' : 'text-emerald-400') : 'text-foreground'}`}>{formatUsd(sub.cost)}</span>
              {sub.kind === 'price_change' && <> ({priceChangeLabel(sub.previous_cost, sub.cost).toLowerCase()})</>}
              {sub.kind === 'promo' && (
                <> · {sub.promo_starts_at ? `del ${formatShortDate(sub.promo_starts_at)} ` : ''}hasta el {formatShortDate(sub.promo_ends_at)}</>
              )}
              {isNew && (
                <> · {sub.profiles_per_account === 1 ? 'por perfil' : `cuenta de ${sub.profiles_per_account} perfiles`}{sub.duration_label ? ` · ${sub.duration_label}` : ''}</>
              )}
            </p>
            {sub.combo_items && <p className="mt-1 text-xs text-foreground/80">Incluye: {sub.combo_items}</p>}
            {sub.notes && <p className="mt-1 text-xs text-foreground/80">Nota del proveedor: {sub.notes}</p>}
            {sub.kind === 'promo' && (
              <p className="mt-1 text-[11px] text-muted-foreground">La promoción queda anotada en el producto con sus fechas; el costo regular no cambia.</p>
            )}

            <div className="mt-2.5 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
              {isNew ? (
                <select
                  value={linkService[sub.id] ?? ''}
                  onChange={(e) => setLinkService((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                  aria-label="Vincular a un servicio de tu catálogo"
                >
                  <option value="">Sin vincular a tu catálogo</option>
                  {services.map((svc) => (
                    <option key={svc.id} value={svc.id}>{svc.name}</option>
                  ))}
                </select>
              ) : (
                <span className="hidden sm:block" />
              )}
              <input
                value={notes[sub.id] ?? ''}
                onChange={(e) => setNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                placeholder="Nota para el proveedor (opcional)"
                maxLength={300}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
              />
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void review(sub, true)} className="admin-btn primary inline-flex flex-1 items-center justify-center gap-1.5 sm:flex-none">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Aprobar
                </button>
                <button type="button" disabled={busy} onClick={() => void review(sub, false)} className="admin-btn inline-flex flex-1 items-center justify-center gap-1.5 sm:flex-none">
                  <X className="h-3.5 w-3.5" /> Rechazar
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {showHistory && history.length > 0 && (
        <div className="border-t border-border/60 bg-secondary/20">
          {history.map((sub) => (
            <div key={sub.id} className="flex items-start gap-2 border-t border-border/30 px-4 py-2 text-xs first:border-t-0">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{sub.product_name}</span>
                <span className="text-muted-foreground"> · {sub.provider_name} · {SUBMISSION_KIND_LABELS[sub.kind]} · {formatUsd(sub.cost)} · {formatShortDate(sub.reviewed_at)}</span>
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

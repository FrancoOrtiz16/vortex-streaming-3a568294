import { useEffect, useMemo, useState } from 'react';
import { setVisibleInterval } from '@/lib/pageVisibility';
import { Clock, Pencil, Plus, Trash2, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import {
  formatPromoEnd,
  promoDiscountPercent,
  syncServicePromotions,
  type ServicePricePromotion,
} from '@/lib/servicePricePromotions';

interface ServiceOption {
  id: string;
  name: string;
  plan_type: string | null;
  price: number;
  promo_regular_price: number | null;
}

type PriceMode = 'price' | 'percent';

interface Draft {
  id?: string;
  status?: ServicePricePromotion['status'];
  service_id: string;
  mode: PriceMode;
  promo_price: string;
  percent: string;
  start_now: boolean;
  starts_at: string;
  ends_at: string;
  label: string;
}

const STATUS_LABEL: Record<ServicePricePromotion['status'], string> = {
  scheduled: 'Programada',
  active: 'Activa',
  ended: 'Terminada',
  cancelled: 'Cancelada',
};

const STATUS_CLASS: Record<ServicePricePromotion['status'], string> = {
  scheduled: 'bg-blue-500/20 text-blue-300',
  active: 'bg-emerald-500/20 text-emerald-300',
  ended: 'bg-slate-700/60 text-slate-400',
  cancelled: 'bg-slate-700/60 text-slate-400',
};

const HISTORY_LIMIT = 20;

/** Date -> valor de <input type="datetime-local"> en la hora local del navegador. */
const toLocalInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const addHours = (hours: number, from = new Date()) => new Date(from.getTime() + hours * 3600_000);

const round2 = (value: number) => Math.round(value * 100) / 100;

const newDraft = (): Draft => ({
  service_id: '',
  mode: 'percent',
  promo_price: '',
  percent: '20',
  start_now: true,
  starts_at: toLocalInput(new Date()),
  ends_at: toLocalInput(addHours(72)),
  label: '',
});

/**
 * Rebajas por tiempo limitado: "el servicio X cuesta $Y hasta tal fecha".
 * La base cambia `services.price` al precio promo mientras dura y lo
 * restaura al vencer (sync_service_promotions, la dispara la web al cargar
 * el catálogo, al pagar y desde este panel; ya no hay pg_cron).
 * Los resellers pagan lo mismo que el cliente particular, salvo que su
 * precio normal ya sea más bajo (resolveResellerUnitPrice).
 */
export function PricePromotionsSection() {
  const [promotions, setPromotions] = useState<ServicePricePromotion[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);

  const serviceById = useMemo(() => {
    const map: Record<string, ServiceOption> = {};
    services.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [services]);

  const serviceLabel = (id: string) => {
    const s = serviceById[id];
    if (!s) return 'Servicio eliminado';
    return s.plan_type ? `${s.name} (${s.plan_type})` : s.name;
  };

  /** Precio regular actual del servicio (si ya está en promo, el guardado). */
  const regularPriceOf = (id: string) => {
    const s = serviceById[id];
    if (!s) return 0;
    return Number(s.promo_regular_price ?? s.price);
  };

  const fetchData = async () => {
    // Activa/vence lo que corresponda antes de mostrar estados.
    await syncServicePromotions({ force: true });

    const [promoRes, svcRes] = await Promise.all([
      supabase
        .from('service_price_promotions' as never)
        .select('*')
        .order('created_at', { ascending: false }),
      supabase
        .from('services')
        .select('id, name, plan_type, price, promo_regular_price' as 'id, name, plan_type, price')
        .order('name', { ascending: true }),
    ]);

    if (promoRes.error) {
      if (isSchemaCacheMissingColumnError(promoRes.error) || promoRes.error.code === '42P01') {
        setSetupMissing(true);
      } else {
        toast.error('Error cargando las rebajas por tiempo limitado');
      }
    } else {
      setSetupMissing(false);
      setPromotions(
        ((promoRes.data as unknown as ServicePricePromotion[]) ?? []).map((row) => ({
          ...row,
          promo_price: Number(row.promo_price),
          regular_price: row.regular_price === null ? null : Number(row.regular_price),
        })),
      );
    }

    if (!svcRes.error) {
      setServices(
        ((svcRes.data as unknown as ServiceOption[]) ?? []).map((row) => ({
          ...row,
          price: Number(row.price),
          promo_regular_price:
            row.promo_regular_price === null || row.promo_regular_price === undefined ? null : Number(row.promo_regular_price),
        })),
      );
    }
    setLoading(false);
  };

  useEffect(() => {
    void fetchData();
    // Mientras la sección está abierta, refresca estados cada minuto (una
    // promo puede empezar o vencer sin que nadie toque nada).
    // Se pausa con la pestaña oculta y se refresca al volver.
    return setVisibleInterval(() => void fetchData(), 60_000);
  }, []);

  useRealtimeRefresh('admin-price-promotions', ['service_price_promotions'], () => void fetchData());

  const openPromotions = promotions.filter((p) => p.status === 'active' || p.status === 'scheduled');
  const history = promotions.filter((p) => p.status === 'ended' || p.status === 'cancelled').slice(0, HISTORY_LIMIT);
  const busyServiceIds = new Set(openPromotions.map((p) => p.service_id));

  const draftRegular = editing?.service_id ? regularPriceOf(editing.service_id) : 0;
  const draftPromoPrice = (() => {
    if (!editing) return NaN;
    if (editing.mode === 'percent') {
      const pct = Number(editing.percent);
      return Number.isFinite(pct) && editing.percent !== '' ? round2(draftRegular * (1 - pct / 100)) : NaN;
    }
    return editing.promo_price === '' ? NaN : round2(Number(editing.promo_price));
  })();

  const startEdit = (promo: ServicePricePromotion) => {
    setEditing({
      id: promo.id,
      status: promo.status,
      service_id: promo.service_id,
      mode: 'price',
      promo_price: String(promo.promo_price),
      percent: '',
      start_now: false,
      starts_at: toLocalInput(new Date(promo.starts_at)),
      ends_at: toLocalInput(new Date(promo.ends_at)),
      label: promo.label ?? '',
    });
  };

  const handleSave = async () => {
    if (!editing) return;
    const isActive = editing.status === 'active';

    if (!editing.service_id) {
      toast.error('Elegí el servicio en rebaja');
      return;
    }
    const endsAt = new Date(editing.ends_at);
    if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= Date.now()) {
      toast.error('La fecha de fin tiene que ser en el futuro');
      return;
    }

    let payload: Record<string, unknown>;
    if (isActive) {
      // Activa: la base solo deja mover la fecha de fin (y el nombre).
      payload = { ends_at: endsAt.toISOString(), label: editing.label.trim() || null };
    } else {
      if (!Number.isFinite(draftPromoPrice) || draftPromoPrice <= 0) {
        toast.error('Ingresá un precio o porcentaje válido');
        return;
      }
      if (draftPromoPrice >= draftRegular) {
        toast.error(`El precio promocional tiene que ser menor al regular ($${draftRegular.toFixed(2)})`);
        return;
      }
      const startsAt = editing.start_now ? new Date() : new Date(editing.starts_at);
      if (Number.isNaN(startsAt.getTime()) || startsAt >= endsAt) {
        toast.error('La fecha de inicio tiene que ser anterior a la de fin');
        return;
      }
      payload = {
        service_id: editing.service_id,
        promo_price: draftPromoPrice,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        label: editing.label.trim() || null,
      };
    }

    setSaving(true);
    const { error } = editing.id
      ? await supabase.from('service_price_promotions' as never).update(payload as never).eq('id', editing.id)
      : await supabase.from('service_price_promotions' as never).insert(payload as never);

    if (!error) {
      // Si empieza ya, que se aplique en el acto y no en el próximo minuto.
      await syncServicePromotions({ force: true });
    }
    setSaving(false);

    if (error) {
      toast.error(
        error.message.includes('one_open_per_service') || error.message.includes('duplicate')
          ? 'Ese servicio ya tiene una rebaja programada o activa'
          : error.message || 'No se pudo guardar la rebaja',
      );
      return;
    }
    toast.success(isActive ? 'Fecha de fin actualizada' : 'Rebaja guardada');
    setEditing(null);
    void fetchData();
  };

  const handleCancel = async (promo: ServicePricePromotion) => {
    const message = promo.status === 'active'
      ? `¿Terminar ya la rebaja de ${serviceLabel(promo.service_id)}? El precio vuelve a $${Number(promo.regular_price ?? 0).toFixed(2)}.`
      : `¿Cancelar la rebaja programada de ${serviceLabel(promo.service_id)}?`;
    if (!window.confirm(message)) return;
    const { error } = await supabase.rpc('cancel_service_price_promotion' as never, { _promo_id: promo.id } as never);
    if (error) {
      toast.error(error.message || 'No se pudo cancelar la rebaja');
      return;
    }
    toast.success(promo.status === 'active' ? 'Rebaja terminada: precio regular restaurado' : 'Rebaja cancelada');
    void fetchData();
  };

  const handleDelete = async (promo: ServicePricePromotion) => {
    const { error } = await supabase.from('service_price_promotions' as never).delete().eq('id', promo.id);
    if (error) {
      toast.error(error.message || 'No se pudo eliminar la rebaja');
      return;
    }
    void fetchData();
  };

  const renderPromo = (promo: ServicePricePromotion) => {
    const regular = promo.regular_price ?? regularPriceOf(promo.service_id);
    const pct = promoDiscountPercent(regular, promo.promo_price);
    const open = promo.status === 'active' || promo.status === 'scheduled';
    return (
      <li key={promo.id} className="rounded-lg border border-slate-700/70 bg-slate-900/60 p-4 backdrop-blur">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-slate-100">
              {serviceLabel(promo.service_id)}
              {promo.label && <span className="ml-2 text-sm font-normal text-slate-400">· {promo.label}</span>}
            </p>
            <p className="text-sm">
              <span className="text-slate-500 line-through">${regular.toFixed(2)}</span>{' '}
              <span className="font-bold text-emerald-400">${promo.promo_price.toFixed(2)}</span>
              {pct > 0 && <span className="ml-1 text-emerald-300">(-{pct}%)</span>}
            </p>
            <p className="text-xs text-slate-400">
              {promo.status === 'scheduled' && <>Empieza el {formatPromoEnd(promo.starts_at)} · </>}
              {open ? 'Termina' : 'Terminaba'} el {formatPromoEnd(promo.ends_at)}
              {promo.finished_at && !open && <> · cerrada el {formatPromoEnd(promo.finished_at)}</>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-md px-3 py-1 text-xs font-semibold ${STATUS_CLASS[promo.status]}`}>
              {STATUS_LABEL[promo.status]}
            </span>
            {open && (
              <>
                <button
                  onClick={() => startEdit(promo)}
                  aria-label="Editar rebaja"
                  className="rounded-md border border-slate-600 p-2 text-slate-300 hover:text-white"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  onClick={() => void handleCancel(promo)}
                  aria-label={promo.status === 'active' ? 'Terminar rebaja ahora' : 'Cancelar rebaja'}
                  title={promo.status === 'active' ? 'Terminar ahora' : 'Cancelar'}
                  className="rounded-md border border-amber-500/50 p-2 text-amber-400 hover:text-amber-300"
                >
                  <XCircle className="h-4 w-4" />
                </button>
              </>
            )}
            {promo.status !== 'active' && (
              <button
                onClick={() => void handleDelete(promo)}
                aria-label="Eliminar rebaja"
                className="rounded-md border border-red-500/50 p-2 text-red-400 hover:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </li>
    );
  };

  const isActiveEdit = editing?.status === 'active';

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-emerald-400" />
          <div>
            <h2 className="text-lg font-bold text-slate-100">Rebajas por tiempo limitado</h2>
            <p className="text-sm text-slate-400">
              Bajá el precio de un servicio hasta una fecha; después vuelve solo al precio regular.
            </p>
          </div>
        </div>
        <button
          onClick={() => setEditing(newDraft())}
          disabled={setupMissing}
          className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Nueva rebaja
        </button>
      </header>

      {setupMissing ? (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          Falta correr la migración <code>20260927000000_service_price_promotions.sql</code> en el SQL Editor de Supabase.
        </p>
      ) : loading ? (
        <p className="text-slate-400 text-sm">Cargando...</p>
      ) : openPromotions.length === 0 ? (
        <p className="text-slate-400 text-sm">No hay rebajas activas ni programadas.</p>
      ) : (
        <ul className="space-y-3">{openPromotions.map(renderPromo)}</ul>
      )}

      {editing && (
        <div className="rounded-lg border border-emerald-500/40 bg-slate-900/80 p-4 space-y-4 backdrop-blur">
          <h3 className="font-semibold text-slate-100">
            {editing.id ? (isActiveEdit ? 'Cambiar fecha de fin' : 'Editar rebaja') : 'Nueva rebaja'}
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="pp-service" className="text-sm text-slate-300">Servicio</label>
              <select
                id="pp-service"
                value={editing.service_id}
                disabled={Boolean(editing.id)}
                onChange={(e) => setEditing({ ...editing, service_id: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100 disabled:opacity-60"
              >
                <option value="">Elegí un servicio</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id} disabled={!editing.id && busyServiceIds.has(s.id)}>
                    {serviceLabel(s.id)} · ${regularPriceOf(s.id).toFixed(2)}
                    {!editing.id && busyServiceIds.has(s.id) ? ' (ya tiene rebaja)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {!isActiveEdit && (
              <>
                <div className="space-y-1">
                  <span className="text-sm text-slate-300">Rebaja por</span>
                  <div className="flex gap-2">
                    {(['percent', 'price'] as PriceMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setEditing({ ...editing, mode })}
                        className={`flex-1 rounded-md border px-3 py-2 text-sm font-semibold ${
                          editing.mode === mode
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-600 text-slate-300'
                        }`}
                      >
                        {mode === 'percent' ? 'Porcentaje' : 'Precio final'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="pp-value" className="text-sm text-slate-300">
                    {editing.mode === 'percent' ? 'Descuento (%)' : 'Precio promocional ($)'}
                  </label>
                  <input
                    id="pp-value"
                    type="number"
                    step={editing.mode === 'percent' ? 1 : 0.01}
                    min={editing.mode === 'percent' ? 1 : 0.01}
                    max={editing.mode === 'percent' ? 90 : undefined}
                    value={editing.mode === 'percent' ? editing.percent : editing.promo_price}
                    onChange={(e) =>
                      setEditing(
                        editing.mode === 'percent'
                          ? { ...editing, percent: e.target.value }
                          : { ...editing, promo_price: e.target.value },
                      )
                    }
                    className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-sm text-slate-300">Empieza</span>
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={editing.start_now}
                      onChange={(e) => setEditing({ ...editing, start_now: e.target.checked })}
                    />
                    Ahora mismo
                  </label>
                  {!editing.start_now && (
                    <input
                      type="datetime-local"
                      aria-label="Fecha de inicio"
                      value={editing.starts_at}
                      onChange={(e) => setEditing({ ...editing, starts_at: e.target.value })}
                      className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                    />
                  )}
                </div>
              </>
            )}

            <div className="space-y-1">
              <label htmlFor="pp-ends" className="text-sm text-slate-300">Termina</label>
              <input
                id="pp-ends"
                type="datetime-local"
                value={editing.ends_at}
                onChange={(e) => setEditing({ ...editing, ends_at: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '24 h', hours: 24 },
                  { label: '3 días', hours: 72 },
                  { label: '7 días', hours: 168 },
                  { label: '15 días', hours: 360 },
                ].map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    onClick={() => {
                      const from = editing.start_now || isActiveEdit ? new Date() : new Date(editing.starts_at);
                      const base = Number.isNaN(from.getTime()) ? new Date() : from;
                      setEditing({ ...editing, ends_at: toLocalInput(addHours(option.hours, base)) });
                    }}
                    className="rounded border border-slate-600 px-2 py-0.5 text-xs text-slate-300 hover:text-white"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="pp-label" className="text-sm text-slate-300">Nombre interno (opcional)</label>
              <input
                id="pp-label"
                type="text"
                maxLength={80}
                placeholder="Ej. Black Friday"
                value={editing.label}
                onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          {editing.service_id && !isActiveEdit && Number.isFinite(draftPromoPrice) && draftPromoPrice > 0 && (
            <div className="rounded-md border border-slate-700 bg-slate-800/60 p-3 text-sm text-slate-300 space-y-1">
              <p>
                Cliente: <span className="text-slate-500 line-through">${draftRegular.toFixed(2)}</span>{' '}
                <span className="font-bold text-emerald-400">${draftPromoPrice.toFixed(2)}</span>
                {draftPromoPrice < draftRegular && (
                  <span className="ml-1 text-emerald-300">(-{promoDiscountPercent(draftRegular, draftPromoPrice)}%)</span>
                )}
              </p>
              <p className="text-xs text-slate-400">
                Resellers: pagan este mismo precio promocional. Si su precio de reseller normal ya es más bajo, siguen
                pagando el suyo (nunca pagan más que un cliente).
              </p>
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button
              onClick={() => setEditing(null)}
              className="rounded-md border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-200"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-slate-400 hover:text-slate-200">
            Historial ({history.length})
          </summary>
          <ul className="mt-3 space-y-3">{history.map(renderPromo)}</ul>
        </details>
      )}
    </section>
  );
}

export default PricePromotionsSection;

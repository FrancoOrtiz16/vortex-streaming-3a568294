import { useEffect, useMemo, useState } from 'react';
import { BadgePercent, Plus, Trash2, Pencil } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { suggestedResellerDiscount, type BundlePromotion } from '@/lib/bundlePromotions';

interface ServiceOption {
  id: string;
  name: string;
  plan_type: string | null;
  price: number;
}

type Draft = Partial<BundlePromotion>;

const emptyDraft: Draft = {
  trigger_service_id: '',
  reward_service_id: '',
  discount_percentage: 20,
  reseller_discount_percentage: suggestedResellerDiscount(20),
  headline: '',
  is_active: true,
  sort_order: 0,
};

/**
 * Promociones de complemento: "si el cliente lleva X, puede añadir Y con Z%
 * de descuento". La oferta aparece en la tienda apenas agrega el producto que
 * la dispara, y el descuento se revalida en la base al crear el pedido
 * (triggers validate_order_total / enforce_subscription_price_on_insert).
 */
export function BundlePromotionsSection() {
  const [promotions, setPromotions] = useState<BundlePromotion[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);

  const serviceLabel = useMemo(() => {
    const map: Record<string, string> = {};
    services.forEach((s) => {
      map[s.id] = s.plan_type ? `${s.name} (${s.plan_type})` : s.name;
    });
    return map;
  }, [services]);

  const fetchData = async () => {
    const [promoRes, svcRes] = await Promise.all([
      supabase.from('bundle_promotions').select('*').order('sort_order', { ascending: true }),
      supabase.from('services').select('id, name, plan_type, price').order('name', { ascending: true }),
    ]);

    if (promoRes.error) toast.error('Error cargando promociones');
    else setPromotions((promoRes.data as BundlePromotion[]) || []);

    if (!svcRes.error) setServices((svcRes.data as ServiceOption[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    void fetchData();
  }, []);

  useRealtimeRefresh('admin-bundle-promotions', ['bundle_promotions'], fetchData);

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.trigger_service_id || !editing.reward_service_id) {
      toast.error('Elegí el producto que activa la promoción y el producto en oferta');
      return;
    }
    if (editing.trigger_service_id === editing.reward_service_id) {
      toast.error('El producto en oferta debe ser distinto al que activa la promoción');
      return;
    }
    const pct = Number(editing.discount_percentage);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 90) {
      toast.error('El descuento debe estar entre 1% y 90%');
      return;
    }
    const resellerPct = Number(editing.reseller_discount_percentage ?? 0);
    if (!Number.isFinite(resellerPct) || resellerPct < 0 || resellerPct > 90) {
      toast.error('El descuento de revendedores debe estar entre 0% y 90%');
      return;
    }

    setSaving(true);
    const payload = {
      trigger_service_id: editing.trigger_service_id,
      reward_service_id: editing.reward_service_id,
      discount_percentage: pct,
      reseller_discount_percentage: resellerPct,
      headline: editing.headline?.trim() || null,
      is_active: editing.is_active ?? true,
      sort_order: Number(editing.sort_order) || 0,
    };

    const { error } = editing.id
      ? await supabase.from('bundle_promotions').update(payload).eq('id', editing.id)
      : await supabase.from('bundle_promotions').insert(payload);

    setSaving(false);
    if (error) {
      toast.error(
        error.message.includes('unique')
          ? 'Ya existe una promoción para esa combinación de productos'
          : 'No se pudo guardar la promoción',
      );
      return;
    }
    toast.success('Promoción guardada');
    setEditing(null);
    void fetchData();
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('bundle_promotions').delete().eq('id', id);
    if (error) {
      toast.error('No se pudo eliminar la promoción');
      return;
    }
    toast.success('Promoción eliminada');
    void fetchData();
  };

  const toggleActive = async (promo: BundlePromotion) => {
    const { error } = await supabase
      .from('bundle_promotions')
      .update({ is_active: !promo.is_active })
      .eq('id', promo.id);
    if (error) {
      toast.error('No se pudo cambiar el estado');
      return;
    }
    void fetchData();
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BadgePercent className="h-5 w-5 text-blue-400" />
          <div>
            <h2 className="text-lg font-bold text-slate-100">Promociones de complemento</h2>
            <p className="text-sm text-slate-400">
              Si el cliente lleva un producto, le ofrecés otro con descuento.
            </p>
          </div>
        </div>
        <button
          onClick={() => setEditing({ ...emptyDraft })}
          className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" /> Nueva promoción
        </button>
      </header>

      {loading ? (
        <p className="text-slate-400 text-sm">Cargando...</p>
      ) : promotions.length === 0 ? (
        <p className="text-slate-400 text-sm">Todavía no creaste ninguna promoción.</p>
      ) : (
        <ul className="space-y-3">
          {promotions.map((promo) => (
            <li
              key={promo.id}
              className="rounded-lg border border-slate-700/70 bg-slate-900/60 p-4 backdrop-blur"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-100">
                    {serviceLabel[promo.trigger_service_id] || 'Producto'}{' '}
                    <span className="text-slate-500">→</span>{' '}
                    {serviceLabel[promo.reward_service_id] || 'Producto'}
                  </p>
                  <p className="text-sm text-emerald-400 font-bold">
                    {promo.discount_percentage}% de descuento
                  </p>
                  <p className="text-xs text-slate-400">
                    Revendedores:{' '}
                    {Number(promo.reseller_discount_percentage) > 0
                      ? `${promo.reseller_discount_percentage}% de descuento`
                      : 'sin oferta'}
                  </p>
                  {promo.headline && (
                    <p className="text-xs text-slate-400 mt-1">"{promo.headline}"</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void toggleActive(promo)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      promo.is_active
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700/60 text-slate-400'
                    }`}
                  >
                    {promo.is_active ? 'Activa' : 'Pausada'}
                  </button>
                  <button
                    onClick={() => setEditing(promo)}
                    aria-label="Editar promoción"
                    className="rounded-md border border-slate-600 p-2 text-slate-300 hover:text-white"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(promo.id)}
                    aria-label="Eliminar promoción"
                    className="rounded-md border border-red-500/50 p-2 text-red-400 hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="rounded-lg border border-blue-500/40 bg-slate-900/80 p-4 space-y-4 backdrop-blur">
          <h3 className="font-semibold text-slate-100">
            {editing.id ? 'Editar promoción' : 'Nueva promoción'}
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="bp-trigger" className="text-sm text-slate-300">
                Si el cliente lleva
              </label>
              <select
                id="bp-trigger"
                value={editing.trigger_service_id || ''}
                onChange={(e) => setEditing({ ...editing, trigger_service_id: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              >
                <option value="">Elegí un producto</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{serviceLabel[s.id]}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="bp-reward" className="text-sm text-slate-300">
                Puede añadir
              </label>
              <select
                id="bp-reward"
                value={editing.reward_service_id || ''}
                onChange={(e) => setEditing({ ...editing, reward_service_id: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              >
                <option value="">Elegí un producto</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{serviceLabel[s.id]}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="bp-pct" className="text-sm text-slate-300">
                Descuento (%)
              </label>
              <input
                id="bp-pct"
                type="number"
                min={1}
                max={90}
                value={editing.discount_percentage ?? ''}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setEditing({
                    ...editing,
                    discount_percentage: next,
                    // Al crear una promo nueva, el % de revendedor sigue la
                    // sugerencia hasta que el admin lo toque a mano.
                    reseller_discount_percentage: editing.id
                      ? editing.reseller_discount_percentage
                      : suggestedResellerDiscount(next),
                  });
                }}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="bp-reseller-pct" className="text-sm text-slate-300">
                Descuento para revendedores (%)
              </label>
              <input
                id="bp-reseller-pct"
                type="number"
                min={0}
                max={90}
                value={editing.reseller_discount_percentage ?? 0}
                onChange={(e) => setEditing({ ...editing, reseller_discount_percentage: Number(e.target.value) })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <p className="text-xs text-slate-500">
                Se aplica sobre el precio que ya paga el revendedor. Dejalo en 0 si no querés
                ofrecerles esta promoción. Sugerido: {suggestedResellerDiscount(Number(editing.discount_percentage) || 0)}%.
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="bp-order" className="text-sm text-slate-300">
                Orden
              </label>
              <input
                id="bp-order"
                type="number"
                value={editing.sort_order ?? 0}
                onChange={(e) => setEditing({ ...editing, sort_order: Number(e.target.value) })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="bp-headline" className="text-sm text-slate-300">
                Texto de la oferta (opcional)
              </label>
              <input
                id="bp-headline"
                type="text"
                maxLength={120}
                placeholder="¡Sumá esto con {{descuento}}% OFF!"
                value={editing.headline || ''}
                onChange={(e) => setEditing({ ...editing, headline: e.target.value })}
                className="w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <p className="text-xs text-slate-500">
                Usá <code className="text-slate-400">{'{{descuento}}'}</code> en vez de escribir el número: se reemplaza solo por el % correcto según quien mire la oferta (cliente directo o reseller, cada uno con su propio descuento).
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={editing.is_active ?? true}
              onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
            />
            Promoción activa
          </label>

          <div className="flex gap-2">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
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
    </section>
  );
}

export default BundlePromotionsSection;

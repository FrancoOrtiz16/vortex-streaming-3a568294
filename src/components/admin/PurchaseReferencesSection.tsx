import { useEffect, useMemo, useState } from 'react';
import { Hash, RefreshCw, Copy } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useServices } from '@/hooks/useServices';
import { useCurrency } from '@/context/CurrencyContext';
import { buildDefaultPriceCatalogMessage, type DefaultPriceOverride } from '@/lib/resellerDefaultPriceCatalog';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';

interface ProfileInfo {
  display_name: string | null;
  email: string | null;
  phone: string | null;
  profile_phone: string | null;
}

type RenewalTone = 'ok' | 'late' | 'new' | 'expired';

interface RenewalStatus {
  label: string;
  tone: RenewalTone;
}

interface PurchaseReferenceRow {
  id: string;
  userId: string;
  clientLabel: string;
  serviceName: string;
  createdAt: string | null;
  referenceDigits: string;
  purchaseCount: number;
  isRecurring: boolean;
  isReseller: boolean;
  renewal: RenewalStatus;
}

const TONE_TO_CHIP_CLASS: Record<RenewalTone, string> = {
  ok: 'status-chip success',
  late: 'status-chip warning',
  new: 'status-chip neutral',
  expired: 'status-chip danger',
};

/** Primero el teléfono cargado para esa compra puntual (lo tipeó el reseller
 * al crearla, puede ser de un cliente distinto al dueño de la cuenta), y
 * recién si no hay eso cae al teléfono del perfil — mismo fallback que usa
 * el resto del panel (phone ?? profile_phone). */
const lastFourDigits = (...phones: Array<string | null | undefined>) => {
  for (const phone of phones) {
    const digits = (phone || '').replace(/\D/g, '');
    if (digits.length >= 4) return digits.slice(-4);
  }
  return null;
};

/** No hay ninguna columna que guarde "esta renovación fue tardía" — se
 * descarta ese cálculo en el momento (ver durationManager.ts) y nunca se
 * persiste. Lo que sí queda es el resultado: si la última renovación fue a
 * tiempo, next_renewal = vencimiento_anterior + duration_days, así que el
 * hueco entre last_renewal y next_renewal es >= duration_days. Si fue
 * tardía, ese hueco queda recortado por los días de atraso y sale menor a
 * duration_days. Esto solo refleja la ÚLTIMA renovación de esta fila, no
 * el historial completo (no existe ese registro en la base todavía). */
const getRenewalStatus = (sub: {
  status: string;
  last_renewal: string | null;
  next_renewal: string | null;
  duration_days: number | null;
}): RenewalStatus => {
  if (sub.status === 'expired') {
    return { label: 'Vencida, sin renovar', tone: 'expired' };
  }
  if (!sub.last_renewal || !sub.next_renewal) {
    return { label: 'Primera compra', tone: 'new' };
  }

  const durationDays = sub.duration_days ?? 30;
  const gapDays = Math.round(
    (new Date(sub.next_renewal).getTime() - new Date(sub.last_renewal).getTime()) / (1000 * 60 * 60 * 24),
  );

  return gapDays < durationDays
    ? { label: 'Última renovación tardía', tone: 'late' }
    : { label: 'Al día', tone: 'ok' };
};

export function PurchaseReferencesSection() {
  const { services } = useServices();
  const { rate } = useCurrency();
  const [rows, setRows] = useState<PurchaseReferenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyRecurring, setOnlyRecurring] = useState(false);
  const [categorySort, setCategorySort] = useState<Record<string, number>>({});
  const [overridesByServiceId, setOverridesByServiceId] = useState<Record<string, DefaultPriceOverride>>({});
  const [copyingId, setCopyingId] = useState<string | null>(null);

  const fetchRows = async () => {
    const [subsRes, profilesRes, paymentsRes, categoriesRes, defaultsRes, rolesRes] = await Promise.all([
      (supabase.from('subscriptions') as any)
        .select('id, user_id, service_name, created_at, client_phone, status, last_renewal, next_renewal, duration_days')
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('user_id, display_name, email, phone, profile_phone'),
      // Cuántas veces pagó de verdad este cliente. No sirve contar filas de
      // `subscriptions` (una renovación pisa la misma fila, no agrega una
      // nueva) ni todas las de payment_history (el checkout inserta una fila
      // "pending_approval" por cada intento, se apruebe o no). Solo las
      // aprobadas son pagos reales — mismo filtro que ya usa orderService.ts.
      supabase.from('payment_history').select('user_id').eq('status', 'approved'),
      // Para armar el mismo mensaje de precios que copia Precios de Revendedores.
      supabase.from('categories').select('name, sort_order'),
      supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent'),
      // Para saber, por cliente, si hay que copiarle el catálogo de reseller
      // (con sus descuentos) o el catálogo regular — mismo check de rol que
      // usa ManualSubscriptionModal.tsx al cargar una suscripción a mano.
      (supabase.from('user_roles') as any).select('user_id').eq('role', 'reseller'),
    ]);

    if (subsRes.error) {
      toast.error('Error cargando referencias de compra');
      setRows([]);
      return;
    }

    if (!categoriesRes.error) {
      const nextSort: Record<string, number> = {};
      ((categoriesRes.data ?? []) as Array<{ name: string; sort_order: number | null }>).forEach((category) => {
        nextSort[category.name] = category.sort_order ?? 0;
      });
      setCategorySort(nextSort);
    }

    if (!defaultsRes.error) {
      const nextOverrides: Record<string, DefaultPriceOverride> = {};
      (defaultsRes.data ?? []).forEach((row: any) => {
        nextOverrides[row.service_id] = {
          custom_price: row.custom_price ?? null,
          discount_percent: row.discount_percent ?? null,
        };
      });
      setOverridesByServiceId(nextOverrides);
    }

    const profileMap = new Map<string, ProfileInfo>();
    (profilesRes.data ?? []).forEach((p: any) => profileMap.set(p.user_id, p));

    const purchaseCountByUser = new Map<string, number>();
    (paymentsRes.data ?? []).forEach((p: any) => {
      purchaseCountByUser.set(p.user_id, (purchaseCountByUser.get(p.user_id) ?? 0) + 1);
    });

    const resellerUserIds = new Set<string>((rolesRes.data ?? []).map((r: any) => r.user_id));

    const mapped: PurchaseReferenceRow[] = (subsRes.data ?? []).map((s: any) => {
      const profile = profileMap.get(s.user_id) ?? null;
      const purchaseCount = purchaseCountByUser.get(s.user_id) ?? 0;
      return {
        id: s.id,
        userId: s.user_id,
        clientLabel: profile?.display_name || profile?.email || 'Desconocido',
        serviceName: s.service_name,
        createdAt: s.created_at ?? null,
        referenceDigits: lastFourDigits(s.client_phone, profile?.phone, profile?.profile_phone) ?? '—',
        purchaseCount,
        isRecurring: purchaseCount >= 2,
        isReseller: resellerUserIds.has(s.user_id),
        renewal: getRenewalStatus(s),
      };
    });

    setRows(mapped);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchRows();
      setLoading(false);
    };
    void load();
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchRows();
    setRefreshing(false);
  };

  // Un cliente reseller ve el catálogo con SUS descuentos (reseller_price_defaults,
  // el mismo que copia Precios de Revendedores); un cliente particular tiene que
  // ver el precio regular de venta, sin ningún descuento de reseller — de ahí que
  // se arme aparte pasando overrides vacíos, en vez de reusar siempre el de arriba
  // (antes se copiaba SIEMPRE el de reseller, sin importar el tipo de cliente).
  const resellerPriceCatalogMessage = useMemo(
    () => buildDefaultPriceCatalogMessage(services, overridesByServiceId, categorySort, rate),
    [services, overridesByServiceId, categorySort, rate],
  );
  const particularPriceCatalogMessage = useMemo(
    () => buildDefaultPriceCatalogMessage(services, {}, categorySort, rate),
    [services, categorySort, rate],
  );

  const handleCopyPricesFor = async (row: PurchaseReferenceRow) => {
    const message = row.isReseller ? resellerPriceCatalogMessage : particularPriceCatalogMessage;
    if (!message) {
      toast.error('No hay precios para copiar.');
      return;
    }
    setCopyingId(row.id);
    try {
      await navigator.clipboard.writeText(message);
      toast.success(`Precios ${row.isReseller ? 'de reseller' : 'regulares'} copiados para enviarle a ${row.clientLabel}`);
    } catch (error) {
      console.error('[PurchaseReferencesSection] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    } finally {
      setCopyingId(null);
    }
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyRecurring && !r.isRecurring) return false;
      if (!query) return true;
      return (
        r.clientLabel.toLowerCase().includes(query) ||
        r.serviceName.toLowerCase().includes(query) ||
        r.referenceDigits.includes(query)
      );
    });
  }, [rows, search, onlyRecurring]);

  const recurringClientCount = useMemo(
    () => new Set(rows.filter((r) => r.isRecurring).map((r) => r.userId)).size,
    [rows],
  );

  if (loading) return <div className="text-muted-foreground text-sm">Cargando referencias de compra...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Hash className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Referencias de Compra</h2>
        </div>
        <button type="button" onClick={handleRefresh} disabled={refreshing} className="admin-btn">
          <RefreshCw className={`w-3.5 h-3.5 inline-block mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Compras registradas" value={rows.length} color="var(--admin-blue)" />
        <MetricTile label="Clientes recurrentes" value={recurringClientCount} color="var(--admin-green)" />
      </div>

      <div className="glass rounded-xl overflow-hidden">
        <div className="admin-table-card">
          <div className="card-header">
            <div>
              <p className="font-medium text-white">Buscar por cliente, servicio o referencia</p>
              <p className="text-xs text-muted-foreground">
                Los últimos 4 dígitos del teléfono sirven como código de referencia rápido para identificar la compra.
              </p>
            </div>
            <div className="flex gap-2 flex-wrap items-center">
              <FilterChip active={onlyRecurring} onClick={() => setOnlyRecurring((v) => !v)}>
                Solo recurrentes
              </FilterChip>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar..."
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary transition w-full sm:w-64"
              />
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto min-w-0">
            <table className="w-full min-w-full text-sm table-auto">
              <thead>
                <tr>
                  <th className="text-left">Cliente</th>
                  <th className="text-left">Servicio</th>
                  <th className="text-left">Hace cuánto</th>
                  <th className="text-left">Renovación</th>
                  <th className="text-right">Referencia</th>
                  <th className="text-center">Precios</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td data-l="Cliente" className="tname">
                      <div className="min-w-0">
                        <div className="truncate">{row.clientLabel}</div>
                        <span className={`${row.isRecurring ? 'status-chip info' : 'status-chip neutral'} mt-1 inline-block`}>
                          {row.isRecurring ? `Recurrente ×${row.purchaseCount}` : 'Cliente nuevo'}
                        </span>
                      </div>
                    </td>
                    <td data-l="Servicio">{row.serviceName}</td>
                    <td data-l="Hace" className="text-muted-foreground whitespace-nowrap">
                      {row.createdAt ? formatDistanceToNow(new Date(row.createdAt), { addSuffix: true, locale: es }) : '—'}
                    </td>
                    <td data-l="Renovación">
                      <span className={TONE_TO_CHIP_CLASS[row.renewal.tone]}>{row.renewal.label}</span>
                    </td>
                    <td data-l="Referencia" className="text-right tnum font-mono">{row.referenceDigits}</td>
                    <td data-l="" className="text-center">
                      {row.isRecurring && (
                        <button
                          type="button"
                          onClick={() => void handleCopyPricesFor(row)}
                          disabled={copyingId === row.id}
                          className="icon-btn"
                          aria-label={`Copiar precios ${row.isReseller ? 'de reseller' : 'regulares'} para ${row.clientLabel}`}
                          title={`Copiar precios ${row.isReseller ? 'de reseller' : 'regulares'} para enviarle por WhatsApp`}
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No hay compras que coincidan con la búsqueda
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-white/5">
            {filtered.map((row) => (
              <div key={row.id} className="px-3 py-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium truncate">{row.clientLabel}</span>
                  <span className="tnum text-sm font-mono">{row.referenceDigits}</span>
                </div>
                <div className="text-xs text-muted-foreground mb-1.5">{row.serviceName}</div>
                <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                  <span className={row.isRecurring ? 'status-chip info' : 'status-chip neutral'}>
                    {row.isRecurring ? `Recurrente ×${row.purchaseCount}` : 'Cliente nuevo'}
                  </span>
                  <span className={TONE_TO_CHIP_CLASS[row.renewal.tone]}>{row.renewal.label}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] text-muted-foreground">
                    {row.createdAt ? formatDistanceToNow(new Date(row.createdAt), { addSuffix: true, locale: es }) : '—'}
                  </span>
                  {row.isRecurring && (
                    <button
                      type="button"
                      onClick={() => void handleCopyPricesFor(row)}
                      disabled={copyingId === row.id}
                      className="icon-btn"
                      aria-label={`Copiar precios ${row.isReseller ? 'de reseller' : 'regulares'} para ${row.clientLabel}`}
                      title={`Copiar precios ${row.isReseller ? 'de reseller' : 'regulares'} para enviarle por WhatsApp`}
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="px-4 py-8 text-center text-muted-foreground">
                No hay compras que coincidan con la búsqueda
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

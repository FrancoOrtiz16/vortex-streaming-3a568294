import { useEffect, useMemo, useState } from 'react';
import { Trash2, RefreshCw, RotateCcw, MessageCircle, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';

type DeletedRow = Tables<'deleted_records'>;
type RecordData = Record<string, unknown>;

/** Nombre legible de cada tabla archivada por la papelera. */
const TABLE_LABELS: Record<string, string> = {
  subscriptions: 'Suscripción',
  combo_subscription_items: 'Servicio de combo',
  profiles: 'Cliente',
  orders: 'Pedido',
  payment_history: 'Pago',
  provider_accounts: 'Cuenta de stock',
  gaming_topup_orders: 'Pedido gaming',
  services: 'Producto',
  gaming_products: 'Producto gaming',
  promo_codes: 'Código promocional',
  providers: 'Proveedor',
  provider_costs: 'Costo de proveedor',
  payment_methods: 'Método de pago',
  user_roles: 'Rol de usuario',
};

/** Solo estas se pueden restaurar (ver admin_restore_deleted_record). */
const RESTORABLE = new Set(['subscriptions', 'combo_subscription_items', 'provider_accounts']);

type TypeFilter = 'all' | 'subscriptions' | 'profiles' | 'sales' | 'stock' | 'catalog';

const TYPE_FILTERS: { value: TypeFilter; label: string; tables: string[] }[] = [
  { value: 'all', label: 'Todo', tables: [] },
  { value: 'subscriptions', label: 'Suscripciones', tables: ['subscriptions', 'combo_subscription_items'] },
  { value: 'profiles', label: 'Clientes', tables: ['profiles', 'user_roles'] },
  { value: 'sales', label: 'Pedidos y pagos', tables: ['orders', 'payment_history', 'gaming_topup_orders'] },
  { value: 'stock', label: 'Stock y proveedores', tables: ['provider_accounts', 'providers', 'provider_costs'] },
  { value: 'catalog', label: 'Catálogo', tables: ['services', 'gaming_products', 'promo_codes', 'payment_methods'] },
];

/** Datos sensibles que no se muestran en pantalla (siguen guardados y se reponen al restaurar). */
const HIDDEN_KEYS = /password|pin|secret|token|receipt_url|raw/i;

const FIELD_LABELS: Record<string, string> = {
  service_name: 'Servicio',
  profile_name: 'Nombre guardado',
  client_phone: 'Teléfono del cliente',
  status: 'Estado',
  next_renewal: 'Vence',
  last_renewal: 'Última renovación',
  created_at: 'Creado',
  credential_email: 'Correo de la cuenta',
  duration_days: 'Días',
  custom_price: 'Precio pagado',
  reseller_sale_price: 'Precio de venta del reseller',
  subscription_code: 'Código',
  display_name: 'Nombre',
  email: 'Correo',
  phone: 'Teléfono',
  profile_phone: 'Teléfono de perfil',
  product_name: 'Producto',
  total: 'Total',
  amount: 'Monto',
  method: 'Método',
  customer_email: 'Correo del cliente',
  notes: 'Notas',
  player_id: 'ID de jugador',
  expiry_date: 'Vencimiento',
};

const PREFERRED_ORDER = Object.keys(FIELD_LABELS);

function normalizeWhatsAppNumber(number: string) {
  const digits = number.replace(/[^0-9]/g, '');
  return digits.length === 11 && digits.startsWith('0') ? `58${digits.slice(1)}` : digits;
}

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  const str = String(value);
  if (/(_at|_renewal|_date)$/.test(key) && !Number.isNaN(Date.parse(str))) {
    return format(new Date(str), "d MMM yyyy, HH:mm", { locale: es });
  }
  return str;
}

function visibleFields(record: RecordData) {
  const keys = Object.keys(record).filter(
    (k) => !HIDDEN_KEYS.test(k) && !k.endsWith('_id') && k !== 'id' && record[k] !== null && record[k] !== '',
  );
  return keys.sort((a, b) => {
    const ia = PREFERRED_ORDER.indexOf(a);
    const ib = PREFERRED_ORDER.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
}

export function DeletedRecordsSection() {
  const [rows, setRows] = useState<DeletedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [onlyResellers, setOnlyResellers] = useState(false);
  const [showRestored, setShowRestored] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [owners, setOwners] = useState<Record<string, { name: string; email: string | null }>>({});
  const [resellerIds, setResellerIds] = useState<Set<string>>(new Set());

  const fetchRows = async () => {
    const { data, error } = await supabase
      .from('deleted_records')
      .select('*')
      .order('deleted_at', { ascending: false })
      .limit(500);

    if (error) {
      toast.error('Error cargando la papelera');
      setRows([]);
      return;
    }
    const list = (data as DeletedRow[]) || [];
    setRows(list);

    // Dueño de cada registro (cliente o reseller) y quién lo borró. Si el
    // perfil también se borró, se toma el nombre de su copia en la papelera.
    const ids = Array.from(
      new Set(list.flatMap((r) => [r.user_id, r.deleted_by]).filter((v): v is string => !!v)),
    );
    const map: Record<string, { name: string; email: string | null }> = {};
    for (const r of list) {
      if (r.table_name === 'profiles' && r.user_id) {
        const rec = r.record as RecordData;
        map[r.user_id] = {
          name: String(rec.display_name || rec.email || 'Sin nombre'),
          email: (rec.email as string) ?? null,
        };
      }
    }
    if (ids.length > 0) {
      const [{ data: profiles }, { data: roles }] = await Promise.all([
        supabase.from('profiles').select('user_id, display_name, email').in('user_id', ids),
        supabase.from('user_roles').select('user_id, role').in('user_id', ids).eq('role', 'reseller'),
      ]);
      for (const p of profiles || []) {
        map[p.user_id] = { name: p.display_name || p.email || 'Sin nombre', email: p.email };
      }
      const resellers = new Set((roles || []).map((r) => r.user_id));
      // Roles de reseller que también fueron borrados.
      for (const r of list) {
        if (r.table_name === 'user_roles' && r.user_id && (r.record as RecordData).role === 'reseller') {
          resellers.add(r.user_id);
        }
      }
      setResellerIds(resellers);
    }
    setOwners(map);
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

  const handleRestore = async (row: DeletedRow) => {
    const what = TABLE_LABELS[row.table_name] || 'registro';
    if (!window.confirm(`¿Restaurar ${what.toLowerCase()} "${row.label || ''}"? Volverá a aparecer donde estaba.`)) return;
    setRestoring(row.id);
    const { error } = await supabase.rpc('admin_restore_deleted_record', { p_id: row.id });
    setRestoring(null);
    if (error) {
      toast.error(error.message || 'No se pudo restaurar');
      return;
    }
    toast.success(`${what} restaurada`);
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, restored_at: new Date().toISOString() } : r)));
  };

  const filtered = useMemo(() => {
    const tables = TYPE_FILTERS.find((f) => f.value === typeFilter)?.tables ?? [];
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!showRestored && r.restored_at) return false;
      if (tables.length > 0 && !tables.includes(r.table_name)) return false;
      if (onlyResellers && !(r.user_id && resellerIds.has(r.user_id))) return false;
      if (!q) return true;
      const owner = r.user_id ? owners[r.user_id] : undefined;
      return [r.label, r.client_name, r.client_phone, owner?.name, owner?.email, TABLE_LABELS[r.table_name]]
        .some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [rows, typeFilter, onlyResellers, showRestored, query, owners, resellerIds]);

  const pending = rows.filter((r) => !r.restored_at);
  const subsCount = pending.filter((r) => r.table_name === 'subscriptions').length;
  const resellerSubsCount = pending.filter(
    (r) => r.table_name === 'subscriptions' && r.user_id && resellerIds.has(r.user_id),
  ).length;
  const last7 = pending.filter((r) => Date.now() - new Date(r.deleted_at).getTime() < 7 * 86400000).length;

  if (loading) return <div className="text-muted-foreground text-sm">Cargando papelera...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Trash2 className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Papelera</h2>
        </div>
        <button type="button" onClick={handleRefresh} disabled={refreshing} className="admin-btn">
          <RefreshCw className={`w-3.5 h-3.5 inline-block mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Elementos eliminados" value={pending.length} color="var(--admin-amber)" />
        <MetricTile label="Suscripciones" value={subsCount} color="var(--admin-blue)" />
        <MetricTile label="Suscripciones de resellers" value={resellerSubsCount} color="var(--admin-blue)" />
        <MetricTile label="Últimos 7 días" value={last7} color="var(--admin-green)" />
      </div>

      <div className="glass rounded-xl overflow-hidden">
        <div className="admin-table-card">
          <div className="flex flex-col gap-3 px-4 py-3 border-b border-white/10">
            <div>
              <p className="font-medium text-white">Todo lo que se borró</p>
              <p className="text-xs text-muted-foreground">
                Cada cosa eliminada queda guardada aquí con todos sus datos, incluido el nombre y el teléfono que el reseller guardó en la suscripción.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
              <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre, teléfono, servicio o reseller"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                aria-label="Buscar en la papelera"
              />
            </div>
            <div className="flex gap-2 flex-wrap items-center">
              {TYPE_FILTERS.map((f) => (
                <FilterChip key={f.value} active={typeFilter === f.value} onClick={() => setTypeFilter(f.value)}>
                  {f.label}
                </FilterChip>
              ))}
              <FilterChip active={onlyResellers} onClick={() => setOnlyResellers((v) => !v)}>
                Solo de resellers
              </FilterChip>
              <FilterChip active={showRestored} onClick={() => setShowRestored((v) => !v)}>
                Incluir restaurados
              </FilterChip>
            </div>
          </div>

          <div className="divide-y divide-white/5">
            {filtered.map((row) => {
              const rec = (row.record || {}) as RecordData;
              const owner = row.user_id ? owners[row.user_id] : undefined;
              const deleter = row.deleted_by ? owners[row.deleted_by] : undefined;
              const isReseller = !!row.user_id && resellerIds.has(row.user_id);
              const isOpen = expanded === row.id;
              const canRestore = RESTORABLE.has(row.table_name) && !row.restored_at;
              const whatsappHref = row.client_phone
                ? `https://wa.me/${normalizeWhatsAppNumber(row.client_phone)}`
                : null;

              return (
                <div key={row.id} className="px-3 sm:px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="status-chip info">{TABLE_LABELS[row.table_name] || row.table_name}</span>
                        {isReseller && <span className="status-chip warning">Reseller</span>}
                        {row.restored_at && <span className="status-chip success">Restaurado</span>}
                      </div>
                      <p className="text-sm font-medium text-white truncate">{row.label || 'Sin nombre'}</p>
                      <div className="mt-1 grid gap-x-4 gap-y-0.5 text-xs text-muted-foreground sm:grid-cols-2">
                        {row.client_name && (
                          <span>
                            Nombre guardado: <span className="text-white/80">{row.client_name}</span>
                          </span>
                        )}
                        {row.client_phone && (
                          <span className="inline-flex items-center gap-1">
                            Teléfono: <span className="text-white/80 tnum">{row.client_phone}</span>
                            {whatsappHref && (
                              <a
                                href={whatsappHref}
                                target="_blank"
                                rel="noreferrer"
                                className="icon-btn !h-5 !w-5"
                                aria-label="Escribir por WhatsApp"
                                title="Escribir por WhatsApp"
                              >
                                <MessageCircle className="w-3 h-3" />
                              </a>
                            )}
                          </span>
                        )}
                        {owner && row.table_name !== 'profiles' && (
                          <span>
                            {isReseller ? 'Reseller' : 'Cliente'}: <span className="text-white/80">{owner.name}</span>
                          </span>
                        )}
                        <span title={format(new Date(row.deleted_at), "d MMM yyyy, HH:mm", { locale: es })}>
                          Borrado {formatDistanceToNow(new Date(row.deleted_at), { addSuffix: true, locale: es })}
                          {deleter ? ` por ${deleter.name}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {canRestore && (
                        <button
                          type="button"
                          onClick={() => handleRestore(row)}
                          disabled={restoring === row.id}
                          className="admin-btn"
                          title="Restaurar"
                        >
                          <RotateCcw className={`w-3.5 h-3.5 inline-block sm:mr-1.5 ${restoring === row.id ? 'animate-spin' : ''}`} />
                          <span className="hidden sm:inline">Restaurar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : row.id)}
                        className="icon-btn"
                        aria-label={isOpen ? 'Ocultar detalle' : 'Ver detalle'}
                        aria-expanded={isOpen}
                      >
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
                      <dl className="grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                        {visibleFields(rec).map((key) => (
                          <div key={key} className="flex gap-2 min-w-0">
                            <dt className="text-muted-foreground shrink-0">{FIELD_LABELS[key] || key}:</dt>
                            <dd className="text-white/80 break-all">{formatValue(key, rec[key])}</dd>
                          </div>
                        ))}
                      </dl>
                      {Object.keys(rec).some((k) => HIDDEN_KEYS.test(k) && rec[k]) && (
                        <p className="mt-2 text-[11px] text-muted-foreground">
                          Contraseñas y PIN no se muestran aquí, pero quedan guardados y vuelven al restaurar.
                        </p>
                      )}
                      {!RESTORABLE.has(row.table_name) && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Este tipo de registro queda como copia de consulta; no se restaura automáticamente.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-4 py-10 text-center text-muted-foreground text-sm">
                {rows.length === 0
                  ? 'La papelera está vacía. Desde ahora, todo lo que se borre aparecerá aquí.'
                  : 'No hay resultados con estos filtros'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

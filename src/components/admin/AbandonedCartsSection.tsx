import { useEffect, useMemo, useState } from 'react';
import { ShoppingCart, RefreshCw, MessageCircle, Mail, X, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Json, Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

type AbandonedCartRow = Tables<'abandoned_carts_view'>;

interface SnapshotItem {
  id?: string;
  name?: string;
  price?: number;
  quantity?: number;
  /** Renovación de una suscripción existente (cartStore la marca al sincronizar). */
  renewal?: boolean;
  subscription_id?: string | null;
  renewal_note?: string | null;
}

type KindFilter = 'all' | 'renewal' | 'new' | 'guest';

const rowItems = (row: AbandonedCartRow) => (row.items as SnapshotItem[] | null) || [];
const hasRenewal = (row: AbandonedCartRow) => rowItems(row).some((item) => item.renewal);

/** Mensaje de WhatsApp: si el carrito tiene una renovación, se le recuerda
 * eso puntualmente (es lo que más urge: el servicio está por vencer). */
function buildWhatsAppText(row: AbandonedCartRow) {
  const greeting = `Hola${row.display_name ? ' ' + row.display_name : ''}`;
  const renewals = rowItems(row).filter((item) => item.renewal);
  if (renewals.length > 0) {
    const names = renewals.map((item) => item.name || 'tu servicio').join(', ');
    return `${greeting}, vimos que dejaste pendiente la renovación de ${names}. ¿Te ayudamos a completarla para que no se corte el servicio?`;
  }
  return `${greeting}, notamos que dejaste productos en tu carrito. ¿Te ayudamos a completar tu compra?`;
}

/** Nombre a mostrar: los visitantes sin cuenta no tienen perfil. */
const clientLabel = (row: AbandonedCartRow) =>
  row.is_guest
    ? `Visitante sin registrar · ${String(row.guest_id ?? '').slice(0, 6)}`
    : (row.display_name || 'Sin nombre');

const RenewalTag = () => (
  <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
    Renovación
  </span>
);

type AgeFilter = 'all' | 'recent' | 'old' | 'stale';

const AGE_FILTERS: { value: AgeFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'recent', label: 'Últimas 24h' },
  { value: 'old', label: '+24h' },
  { value: 'stale', label: '+7 días' },
];

function normalizeWhatsAppNumber(number: string) {
  const digits = number.replace(/[^0-9]/g, '');
  return digits.length === 11 && digits.startsWith('0') ? `58${digits.slice(1)}` : digits;
}

export function AbandonedCartsSection() {
  const [rows, setRows] = useState<AbandonedCartRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const [showConverted, setShowConverted] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');

  const fetchCarts = async () => {
    const { data, error } = await supabase
      .from('abandoned_carts_view')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(300);

    if (error) {
      toast.error('Error cargando carritos abandonados');
      setRows([]);
      return;
    }

    setRows((data as AbandonedCartRow[]) || []);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchCarts();
      setLoading(false);
    };
    void load();
  }, []);

  useRealtimeRefresh('admin-abandoned-carts', ['cart_snapshots', 'orders', 'subscriptions'], () => {
    void fetchCarts();
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchCarts();
    setRefreshing(false);
  };

  // cart_snapshots.items es un jsonb sin id estable propio, así que se remueve
  // por posición dentro del array que ya se está mostrando en esa fila.
  const handleRemoveItem = async (row: AbandonedCartRow, itemIndex: number) => {
    if (!row.id) return;
    const items = (row.items as SnapshotItem[] | null) || [];
    const item = items[itemIndex];
    if (!item) return;

    const confirmed = window.confirm(
      `¿Quitar "${item.name || 'este producto'}" del carrito de ${row.is_guest ? 'este visitante' : (row.display_name || row.email || 'este cliente')}?`,
    );
    if (!confirmed) return;

    const newItems = items.filter((_, idx) => idx !== itemIndex);
    const newSubtotal = newItems.reduce((sum, i) => sum + (i.price ?? 0) * (i.quantity ?? 1), 0);

    try {
      if (newItems.length === 0) {
        const { error } = await supabase.from('cart_snapshots').delete().eq('id', row.id);
        if (error) throw error;
        setRows(prev => prev.filter(r => r.id !== row.id));
        toast.success('Carrito eliminado (no le quedaban productos)');
      } else {
        const { error } = await supabase
          .from('cart_snapshots')
          .update({ items: newItems as unknown as Json, subtotal: newSubtotal })
          .eq('id', row.id);
        if (error) throw error;
        setRows(prev =>
          prev.map(r => (r.id === row.id ? { ...r, items: newItems as unknown as Json, subtotal: newSubtotal } : r)),
        );
        toast.success('Producto eliminado del carrito');
      }
    } catch (err) {
      console.error('[AbandonedCartsSection] Error eliminando producto del carrito:', err);
      toast.error('Error al eliminar el producto del carrito');
    }
  };

  // Borra el carrito completo del cliente (toda la fila de cart_snapshots),
  // no solo un producto suelto como handleRemoveItem.
  const handleDeleteCart = async (row: AbandonedCartRow) => {
    if (!row.id) return;
    const confirmed = window.confirm(
      `¿Borrar por completo el carrito de ${row.is_guest ? 'este visitante' : (row.display_name || row.email || 'este cliente')}? Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;

    try {
      const { error } = await supabase.from('cart_snapshots').delete().eq('id', row.id);
      if (error) throw error;
      setRows(prev => prev.filter(r => r.id !== row.id));
      toast.success('Carrito eliminado por completo');
    } catch (err) {
      console.error('[AbandonedCartsSection] Error eliminando carrito:', err);
      toast.error('Error al eliminar el carrito');
    }
  };

  const now = useMemo(() => new Date(), []);

  // Todos los carritos activos (sin completar), sin importar el filtro de edad
  // seleccionado — así el KPI no cambia solo por navegar entre chips.
  const activeRows = useMemo(
    () => rows.filter(r => showConverted || !r.converted),
    [rows, showConverted],
  );

  const filtered = useMemo(() => {
    return activeRows.filter(r => {
      if (kindFilter === 'renewal' && !hasRenewal(r)) return false;
      if (kindFilter === 'new' && hasRenewal(r)) return false;
      if (kindFilter === 'guest' && !r.is_guest) return false;
      if (!r.updated_at) return true;

      const ageMs = now.getTime() - new Date(r.updated_at).getTime();
      const hours = ageMs / (1000 * 60 * 60);

      if (ageFilter === 'recent') return hours <= 24;
      if (ageFilter === 'old') return hours > 24;
      if (ageFilter === 'stale') return hours > 24 * 7;
      return true;
    });
  }, [activeRows, ageFilter, kindFilter, now]);

  const renewalCartsCount = useMemo(() => activeRows.filter(hasRenewal).length, [activeRows]);
  const guestCartsCount = useMemo(() => activeRows.filter((r) => r.is_guest).length, [activeRows]);

  const totalPotentialValue = useMemo(
    () => activeRows.reduce((sum, r) => sum + (r.subtotal || 0), 0),
    [activeRows],
  );

  if (loading) return <div className="text-muted-foreground text-sm">Cargando carritos...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <ShoppingCart className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Carritos sin completar</h2>
        </div>
        <button type="button" onClick={handleRefresh} disabled={refreshing} className="admin-btn">
          <RefreshCw className={`w-3.5 h-3.5 inline-block mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Carritos sin completar" value={activeRows.length} color="var(--admin-amber)" critical={activeRows.length > 0} />
        <MetricTile label="Renovaciones pendientes" value={renewalCartsCount} color="var(--admin-amber)" />
        <MetricTile label="Visitantes sin registrar" value={guestCartsCount} color="var(--admin-blue)" />
        <MetricTile label="Valor potencial" value={`$${totalPotentialValue.toFixed(2)}`} color="var(--admin-green)" />
      </div>

      <div className="glass rounded-xl overflow-hidden">
        <div className="admin-table-card">
          <div className="card-header">
            <div>
              <p className="font-medium text-white">Clientes con productos en el carrito</p>
              <p className="text-xs text-muted-foreground">Agregaron productos o una renovación pero no completaron la compra.</p>
            </div>
            <div className="flex gap-2 flex-wrap items-center">
              {AGE_FILTERS.map(f => (
                <FilterChip key={f.value} active={ageFilter === f.value} onClick={() => setAgeFilter(f.value)}>
                  {f.label}
                </FilterChip>
              ))}
              <FilterChip active={kindFilter === 'renewal'} onClick={() => setKindFilter(k => (k === 'renewal' ? 'all' : 'renewal'))}>
                Solo renovaciones
              </FilterChip>
              <FilterChip active={kindFilter === 'new'} onClick={() => setKindFilter(k => (k === 'new' ? 'all' : 'new'))}>
                Solo compras nuevas
              </FilterChip>
              <FilterChip active={kindFilter === 'guest'} onClick={() => setKindFilter(k => (k === 'guest' ? 'all' : 'guest'))}>
                Solo visitantes
              </FilterChip>
              <FilterChip active={showConverted} onClick={() => setShowConverted(v => !v)}>
                Incluir compró después
              </FilterChip>
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto min-w-0">
            <table className="w-full min-w-full text-sm table-auto">
              <thead>
                <tr>
                  <th className="text-left">Cliente</th>
                  <th className="text-left">Productos en el carrito</th>
                  <th className="text-right">Subtotal</th>
                  <th className="text-left">Última actividad</th>
                  <th className="text-center">Contactar</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(row => {
                  const items = (row.items as SnapshotItem[] | null) || [];
                  const whatsappHref = row.phone
                    ? `https://wa.me/${normalizeWhatsAppNumber(row.phone)}?text=${encodeURIComponent(buildWhatsAppText(row))}`
                    : null;

                  return (
                    <tr key={row.id}>
                      <td data-l="Cliente" className="tname">
                        <div className="min-w-0">
                          <div className="truncate">{clientLabel(row)}</div>
                          <div className="text-[10.5px] text-muted-foreground truncate max-w-[180px]">
                            {row.is_guest ? 'Sin cuenta: no dejó datos de contacto' : (row.email || '—')}
                          </div>
                        </div>
                        {row.converted && (
                          <span className="status-chip info mt-1 inline-block">Compró después</span>
                        )}
                      </td>
                      <td data-l="Productos">
                        <ul className="space-y-0.5">
                          {items.map((item, idx) => (
                            <li key={idx} className="flex items-center gap-1.5 text-white/80">
                              {item.renewal && <RenewalTag />}
                              <span className="truncate" title={item.renewal_note || undefined}>
                                {item.name || 'Producto'} <span className="text-muted-foreground">x{item.quantity || 1}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(row, idx)}
                                className="icon-btn danger shrink-0 !h-5 !w-5"
                                aria-label="Quitar producto del carrito"
                                title="Quitar producto del carrito"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </li>
                          ))}
                          {items.length === 0 && <li className="text-muted-foreground">—</li>}
                        </ul>
                      </td>
                      <td data-l="Subtotal" className="text-right tnum">${(row.subtotal || 0).toFixed(2)}</td>
                      <td data-l="Actividad" className="text-muted-foreground whitespace-nowrap">
                        {row.updated_at
                          ? formatDistanceToNow(new Date(row.updated_at), { addSuffix: true, locale: es })
                          : '—'}
                      </td>
                      <td data-l="" className="text-center">
                        <div className="inline-flex items-center justify-center gap-2">
                          {whatsappHref && (
                            <a
                              href={whatsappHref}
                              target="_blank"
                              rel="noreferrer"
                              className="icon-btn"
                              aria-label="Contactar por WhatsApp"
                              title="Contactar por WhatsApp"
                            >
                              <MessageCircle className="w-4 h-4" />
                            </a>
                          )}
                          {row.email && (
                            <a
                              href={`mailto:${row.email}`}
                              className="icon-btn"
                              aria-label="Contactar por correo"
                              title="Contactar por correo"
                            >
                              <Mail className="w-4 h-4" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteCart(row)}
                            className="icon-btn danger"
                            aria-label="Borrar carrito completo"
                            title="Borrar carrito completo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No hay carritos sin completar</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-white/5">
            {filtered.map(row => {
              const items = (row.items as SnapshotItem[] | null) || [];
              const whatsappHref = row.phone
                ? `https://wa.me/${normalizeWhatsAppNumber(row.phone)}?text=${encodeURIComponent(buildWhatsAppText(row))}`
                : null;
              return (
                <div key={row.id} className="px-3 py-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium truncate">{clientLabel(row)}</span>
                    <span className="tnum text-sm">${(row.subtotal || 0).toFixed(2)}</span>
                  </div>
                  <div className="text-xs text-muted-foreground mb-1.5">
                    {row.is_guest ? 'Sin cuenta: no dejó datos de contacto' : (row.email || '—')}
                  </div>
                  <ul className="text-xs text-white/80 space-y-0.5 mb-2">
                    {items.map((item, idx) => (
                      <li key={idx} className="flex items-center gap-1.5">
                        {item.renewal && <RenewalTag />}
                        <span className="truncate">{item.name || 'Producto'} x{item.quantity || 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(row, idx)}
                          className="icon-btn danger shrink-0 !h-5 !w-5"
                          aria-label="Quitar producto del carrito"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] text-muted-foreground">
                      {row.updated_at ? formatDistanceToNow(new Date(row.updated_at), { addSuffix: true, locale: es }) : '—'}
                    </span>
                    <div className="flex items-center gap-2">
                      {whatsappHref && (
                        <a href={whatsappHref} target="_blank" rel="noreferrer" className="icon-btn" aria-label="Contactar por WhatsApp">
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      )}
                      {row.email && (
                        <a href={`mailto:${row.email}`} className="icon-btn" aria-label="Contactar por correo">
                          <Mail className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteCart(row)}
                        className="icon-btn danger"
                        aria-label="Borrar carrito completo"
                        title="Borrar carrito completo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-4 py-8 text-center text-muted-foreground">No hay carritos sin completar</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

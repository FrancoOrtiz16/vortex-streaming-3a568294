import { useEffect, useMemo, useState } from 'react';
import { Hash, RefreshCw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { MetricTile } from './MetricTile';

interface ProfileInfo {
  display_name: string | null;
  email: string | null;
  phone: string | null;
  profile_phone: string | null;
}

interface PurchaseReferenceRow {
  id: string;
  clientLabel: string;
  serviceName: string;
  createdAt: string | null;
  referenceDigits: string;
}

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

export function PurchaseReferencesSection() {
  const [rows, setRows] = useState<PurchaseReferenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  const fetchRows = async () => {
    const [subsRes, profilesRes] = await Promise.all([
      (supabase.from('subscriptions') as any)
        .select('id, user_id, service_name, created_at, client_phone')
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('user_id, display_name, email, phone, profile_phone'),
    ]);

    if (subsRes.error) {
      toast.error('Error cargando referencias de compra');
      setRows([]);
      return;
    }

    const profileMap = new Map<string, ProfileInfo>();
    (profilesRes.data ?? []).forEach((p: any) => profileMap.set(p.user_id, p));

    const mapped: PurchaseReferenceRow[] = (subsRes.data ?? []).map((s: any) => {
      const profile = profileMap.get(s.user_id) ?? null;
      return {
        id: s.id,
        clientLabel: profile?.display_name || profile?.email || 'Desconocido',
        serviceName: s.service_name,
        createdAt: s.created_at ?? null,
        referenceDigits: lastFourDigits(s.client_phone, profile?.phone, profile?.profile_phone) ?? '—',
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

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.clientLabel.toLowerCase().includes(query) ||
        r.serviceName.toLowerCase().includes(query) ||
        r.referenceDigits.includes(query),
    );
  }, [rows, search]);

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
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar..."
              className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary transition w-full sm:w-64"
            />
          </div>

          <div className="hidden md:block overflow-x-auto min-w-0">
            <table className="w-full min-w-full text-sm table-auto">
              <thead>
                <tr>
                  <th className="text-left">Cliente</th>
                  <th className="text-left">Servicio</th>
                  <th className="text-left">Hace cuánto</th>
                  <th className="text-right">Referencia</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td data-l="Cliente" className="tname truncate">{row.clientLabel}</td>
                    <td data-l="Servicio">{row.serviceName}</td>
                    <td data-l="Hace" className="text-muted-foreground whitespace-nowrap">
                      {row.createdAt ? formatDistanceToNow(new Date(row.createdAt), { addSuffix: true, locale: es }) : '—'}
                    </td>
                    <td data-l="Referencia" className="text-right tnum font-mono">{row.referenceDigits}</td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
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
                <div className="text-xs text-muted-foreground mb-1">{row.serviceName}</div>
                <div className="text-[10.5px] text-muted-foreground">
                  {row.createdAt ? formatDistanceToNow(new Date(row.createdAt), { addSuffix: true, locale: es }) : '—'}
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

import { useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { formatDistanceToNow, startOfDay, startOfMonth, subDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';
import { isBotUserAgent } from '@/lib/botDetection';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

type PageEvent = Tables<'page_events'>;

const PATH_LABELS: Record<string, string> = {
  '/': 'Inicio',
  '/catalog': 'Catálogo',
  '/cart': 'Carrito',
  '/auth': 'Login / Registro',
  '/dashboard': 'Panel de cliente',
  '/reseller': 'Panel de reseller',
  '/profile': 'Perfil',
  '/terminos': 'Términos',
};

const ACTION_LABELS: Record<string, string> = {
  add_to_cart: 'Agregó un producto al carrito',
  remove_from_cart: 'Quitó un producto del carrito',
  tutorial_completed: 'Completó el tutorial de bienvenida',
};

function describePath(path: string) {
  return PATH_LABELS[path] || path;
}

function describeEvent(event: PageEvent) {
  if (event.event_type === 'page_view') return `Visitó ${describePath(event.path)}`;
  return ACTION_LABELS[event.label || ''] || event.label || 'Acción';
}

// La actividad se reinicia cada 1° de mes: el rango mostrado siempre es
// "desde el comienzo del mes actual hasta hoy", nunca una ventana fija de
// días que arrastre datos del mes anterior.
const EVENT_TYPE_FILTERS: { value: 'all' | 'page_view' | 'action'; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'page_view', label: 'Visitas' },
  { value: 'action', label: 'Acciones' },
];

// Repetidos consecutivos de la misma sesión (ej. refrescos de "Inicio") se
// colapsan en una sola fila con un contador, dentro de esta ventana.
const GROUP_WINDOW_MS = 15 * 60 * 1000;

interface ActivityGroup {
  id: string;
  event: PageEvent;
  count: number;
  firstAt: string;
  lastAt: string;
}

export function ActivitySection() {
  const [events, setEvents] = useState<PageEvent[]>([]);
  const [botFilteredCount, setBotFilteredCount] = useState(0);
  const [profileNames, setProfileNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [eventTypeFilter, setEventTypeFilter] = useState<'all' | 'page_view' | 'action'>('all');

  const fetchEvents = async () => {
    const since = startOfMonth(new Date()).toISOString();
    const { data, error } = await supabase
      .from('page_events')
      .select('*')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(5000);

    if (error) {
      toast.error('Error cargando actividad de visitantes');
      setEvents([]);
      return;
    }

    const rawRows = (data as PageEvent[]) || [];
    // El tracker ya evita grabar bots conocidos desde ahora, pero esto
    // también limpia filas viejas que ya estaban en la tabla antes de ese
    // filtro (y cualquier evento insertado directo a la API sin pasar por
    // la app).
    const allRows = rawRows.filter(r => !isBotUserAgent(r.user_agent));
    setBotFilteredCount(rawRows.length - allRows.length);
    const userIds = Array.from(new Set(allRows.map(r => r.user_id).filter(Boolean))) as string[];

    // Un admin puede navegar la tienda para probarla, pero eso nunca debe
    // contar como actividad de un visitante/usuario normal.
    let adminIds = new Set<string>();
    if (userIds.length > 0) {
      const { data: adminRoles } = await supabase
        .from('user_roles')
        .select('user_id')
        .in('user_id', userIds)
        .eq('role', 'admin' as any);
      adminIds = new Set(((adminRoles || []) as Array<{ user_id: string }>).map(r => r.user_id));
    }

    const rows = allRows.filter(r => !r.user_id || !adminIds.has(r.user_id));
    setEvents(rows);

    const nonAdminUserIds = userIds.filter(id => !adminIds.has(id));
    if (nonAdminUserIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', nonAdminUserIds);
      const map: Record<string, string> = {};
      (profiles || []).forEach((p: { user_id: string; display_name: string | null; email: string | null }) => {
        map[p.user_id] = p.display_name || p.email || p.user_id.slice(0, 8);
      });
      setProfileNames(map);
    } else {
      setProfileNames({});
    }
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchEvents();
      setLoading(false);
    };
    void load();
  }, []);

  useRealtimeRefresh('admin-activity', ['page_events'], () => {
    void fetchEvents();
  }, { debounceMs: 1500 });

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchEvents();
    setRefreshing(false);
  };

  const todayStart = useMemo(() => startOfDay(new Date()), []);
  const currentMonthLabel = useMemo(() => {
    const label = format(new Date(), 'MMMM yyyy', { locale: es });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, []);

  const pageViews = useMemo(() => events.filter(e => e.event_type === 'page_view'), [events]);

  const visitsToday = useMemo(
    () => pageViews.filter(e => new Date(e.created_at) >= todayStart).length,
    [pageViews, todayStart],
  );

  const uniqueVisitorsToday = useMemo(() => {
    const sessions = new Set(
      pageViews.filter(e => new Date(e.created_at) >= todayStart).map(e => e.session_id),
    );
    return sessions.size;
  }, [pageViews, todayStart]);

  const actionsToday = useMemo(
    () => events.filter(e => e.event_type === 'action' && new Date(e.created_at) >= todayStart).length,
    [events, todayStart],
  );

  const chartData = useMemo(() => {
    const days: { day: string; visitas: number; visitantes: number }[] = [];
    const monthStart = startOfMonth(new Date());
    const today = startOfDay(new Date());
    for (let dayStart = monthStart; dayStart <= today; dayStart = subDays(dayStart, -1)) {
      const dayEnd = subDays(dayStart, -1);
      const dayEvents = pageViews.filter(e => {
        const created = new Date(e.created_at);
        return created >= dayStart && created < dayEnd;
      });
      days.push({
        day: format(dayStart, 'dd/MM'),
        visitas: dayEvents.length,
        visitantes: new Set(dayEvents.map(e => e.session_id)).size,
      });
    }
    return days;
  }, [pageViews]);

  const topPages = useMemo(() => {
    const counts = new Map<string, number>();
    pageViews.forEach(e => counts.set(e.path, (counts.get(e.path) || 0) + 1));
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [pageViews]);

  const filteredEvents = useMemo(() => {
    if (eventTypeFilter === 'all') return events;
    return events.filter(e => e.event_type === eventTypeFilter);
  }, [events, eventTypeFilter]);

  const groupedEvents = useMemo(() => {
    const groups: ActivityGroup[] = [];
    for (const e of filteredEvents) {
      const last = groups[groups.length - 1];
      const sameBucket = last
        && last.event.session_id === e.session_id
        && describeEvent(last.event) === describeEvent(e)
        && new Date(last.lastAt).getTime() - new Date(e.created_at).getTime() <= GROUP_WINDOW_MS;
      if (sameBucket) {
        last.count += 1;
        last.firstAt = e.created_at;
      } else {
        groups.push({ id: e.id, event: e, count: 1, firstAt: e.created_at, lastAt: e.created_at });
      }
    }
    return groups;
  }, [filteredEvents]);

  const recentEvents = groupedEvents.slice(0, 80);

  if (loading) return <div className="text-muted-foreground text-sm">Cargando actividad...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-3">
          <Activity className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Actividad de visitantes</h2>
        </div>
        <button type="button" onClick={handleRefresh} disabled={refreshing} className="admin-btn">
          <RefreshCw className={`w-3.5 h-3.5 inline-block mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>
      <p className="text-xs text-muted-foreground mb-6">
        No incluye tu propia navegación como admin ni bots/crawlers/monitores conocidos
        {botFilteredCount > 0 && (
          <> — <span className="text-white/70">{botFilteredCount} evento{botFilteredCount === 1 ? '' : 's'} de bot{botFilteredCount === 1 ? '' : 's'} filtrado{botFilteredCount === 1 ? '' : 's'}</span> este mes</>
        )}
        .
      </p>

      <div className="kpis">
        <MetricTile label="Visitas hoy" value={visitsToday} />
        <MetricTile label="Visitantes únicos hoy" value={uniqueVisitorsToday} color="var(--admin-blue)" />
        <MetricTile label="Acciones hoy" value={actionsToday} color="var(--admin-purple)" hint="Agregar al carrito, etc." />
        <MetricTile label="Visitas este mes" value={pageViews.length} color="var(--admin-green)" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2 rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Visitas — {currentMonthLabel}</h3>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ background: '#07070f', border: '0.5px solid rgba(255,255,255,0.1)', borderRadius: '12px', fontSize: '12px' }}
                  labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
                />
                <Bar dataKey="visitas" fill="#3b82f6" opacity={0.75} radius={[6, 6, 0, 0]} maxBarSize={22} name="Visitas" />
                <Line type="monotone" dataKey="visitantes" stroke="#34d399" strokeWidth={2} dot={false} name="Visitantes únicos" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Páginas más visitadas</h3>
          <div className="space-y-2">
            {topPages.length === 0 && <p className="text-xs text-muted-foreground">Sin datos aún</p>}
            {topPages.map(([path, count]) => (
              <div key={path} className="flex items-center justify-between text-sm">
                <span className="truncate text-white/80">{describePath(path)}</span>
                <span className="tnum text-muted-foreground">{count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="glass rounded-xl overflow-hidden">
        <div className="admin-table-card">
          <div className="card-header">
            <div>
              <p className="font-medium text-white">Actividad reciente</p>
              <p className="text-xs text-muted-foreground">Qué página visitaron y qué hicieron.</p>
            </div>
            <div className="flex gap-2">
              {EVENT_TYPE_FILTERS.map(f => (
                <FilterChip key={f.value} active={eventTypeFilter === f.value} onClick={() => setEventTypeFilter(f.value)}>
                  {f.label}
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto min-w-0">
            <table className="w-full min-w-full text-sm table-auto">
              <thead>
                <tr>
                  <th className="text-left">Fecha y hora</th>
                  <th className="text-left">Usuario</th>
                  <th className="text-left">Actividad</th>
                </tr>
              </thead>
              <tbody>
                {recentEvents.map(g => (
                  <tr key={g.id}>
                    <td data-l="Fecha" className="text-muted-foreground whitespace-nowrap">
                      {format(new Date(g.lastAt), "dd/MM/yyyy HH:mm", { locale: es })}
                      {g.count > 1 && (
                        <div className="text-[10px] text-white/30">desde {format(new Date(g.firstAt), 'HH:mm')}</div>
                      )}
                    </td>
                    <td data-l="Usuario" className="tname">
                      {g.event.user_id ? (profileNames[g.event.user_id] || g.event.user_id.slice(0, 8)) : 'Invitado'}
                    </td>
                    <td data-l="Actividad">
                      {describeEvent(g.event)}
                      {g.count > 1 && (
                        <span className="ml-2 inline-flex items-center rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground align-middle">
                          ×{g.count}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {recentEvents.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">Sin actividad registrada aún</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-white/5">
            {recentEvents.map(g => (
              <div key={g.id} className="px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium truncate">{g.event.user_id ? (profileNames[g.event.user_id] || g.event.user_id.slice(0, 8)) : 'Invitado'}</span>
                  <span className="text-[10.5px] text-muted-foreground whitespace-nowrap">
                    {formatDistanceToNow(new Date(g.lastAt), { addSuffix: true, locale: es })}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {describeEvent(g.event)}
                  {g.count > 1 && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium align-middle">
                      ×{g.count}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {recentEvents.length === 0 && (
              <div className="px-4 py-8 text-center text-muted-foreground">Sin actividad registrada aún</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

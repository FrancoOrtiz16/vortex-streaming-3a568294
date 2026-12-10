import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { getVETDateString } from '@/lib/trafficLightUtils';
import type { Database } from '@/integrations/supabase/types';
import { sidebarSections } from './AdminSidebar';
import { supportSidebarSections } from './supportNavigation';
import { supportSectionColumns } from './supportSectionColumns';

type SupportMember = Database['public']['Functions']['admin_support_members']['Returns'][number];
const perPage = 40;
const toSection = (url: string) => url.slice('/admin-access/'.length);
const permissionGroups = [...supportSidebarSections, ...sidebarSections.map(({ label, items }) => ({
  label, items: items.filter((item) => Object.prototype.hasOwnProperty.call(supportSectionColumns, toSection(item.url))),
}))].filter((group) => group.items.length);
const money = new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const date = new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Caracas' });

export function SupportPermissions() {
  const [selected, setSelected] = useState('');
  const members = useQuery({
    queryKey: ['admin-support', 'members'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_support_members');
      if (error) throw error;
      return data;
    },
  });
  const member = members.data?.find((person) => person.user_id === selected) ?? members.data?.[0];
  return (
    <section className="admin-card space-y-4 p-4">
      <h3 className="font-display font-bold text-lg">Permisos de Soporte</h3>
      {members.isPending && <p role="status">Cargando equipo…</p>}
      {members.isError && <p role="alert">No se pudieron cargar los permisos.</p>}
      {members.data?.length === 0 && <p>Asigna el rol de Soporte desde Usuarios para configurar sus accesos.</p>}
      {member && <>
        <label className="flex flex-wrap items-center gap-2 text-sm">Operador
          <select className="inl" value={member.user_id} onChange={(event) => setSelected(event.target.value)}>
            {members.data?.map((person) => <option key={person.user_id} value={person.user_id}>{person.name} {person.email && person.email !== person.name ? `· ${person.email}` : ''}</option>)}
          </select>
        </label>
        <PermissionEditor key={member.user_id} member={member} refresh={() => members.refetch()} />
      </>}
    </section>
  );
}

function PermissionEditor({ member, refresh }: { member: SupportMember; refresh: () => Promise<unknown> }) {
  const [sections, setSections] = useState(member.sections);
  const [percent, setPercent] = useState(member.commission_percent?.toString() ?? '');
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const { error } = await supabase.rpc('admin_save_support_access', {
        p_user_id: member.user_id, p_sections: sections, p_commission_percent: percent === '' ? null : Number(percent),
      });
      if (error) throw error;
      await refresh();
      toast.success('Permisos de Soporte guardados');
    } catch (error) {
      toast.error(error && typeof error === 'object' && 'message' in error ? String(error.message) : 'No se pudo guardar');
    } finally { setSaving(false); }
  }
  return (
    <form className="space-y-4" onSubmit={save}>
      <p className="text-sm text-muted-foreground">Las casillas muestran u ocultan cada sección para este operador. Las secciones administrativas delegadas se consultan en modo lectura.</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {permissionGroups.map((group) => (
          <fieldset key={group.label} className="rounded-xl border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{group.label}</legend>
            {group.items.map((item) => {
              const key = toSection(item.url);
              return <label key={key} className="flex items-center gap-2 py-1 text-sm">
                <input type="checkbox" checked={sections.includes(key)} disabled={saving} onChange={(event) => {
                  setSections(event.target.checked ? [...sections, key] : sections.filter((section) => section !== key));
                }} />{item.title}
              </label>;
            })}
          </fieldset>
        ))}
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">Comisión sobre ganancia positiva (%)
        <input type="number" className="inl w-24" inputMode="decimal" min={0} max={100} step={0.01} value={percent} disabled={saving}
          onChange={(event) => setPercent(event.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">El porcentaje se guarda con cada nueva aprobación. Si el campo está vacío, la comisión queda por definir.</p>
      <button type="submit" className="admin-btn primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar permisos'}</button>
    </form>
  );
}

const outcomes: Record<string, string> = { approved: 'Pago aprobado', rejected: 'Pago rechazado', delivered: 'Entrega', restock: 'Reposición', other: 'Otra acción' };
interface ActivityReport {
  summary: { approved: number; rejected: number; delivered: number; restock: number; cost_pending: number; commission_pending: number; margin_usd: number | null; commission_usd: number | null };
  operators: { id: string; name: string }[];
  rows: {
    id: string; operator_name: string; service_name: string; outcome: string; previous_status: string; new_status: string;
    created_at: string; commission_percent: number | null; margin_usd: number | null; commission_usd: number | null;
  }[];
}
const financial = (amount: number | null | undefined) => amount == null ? 'Pendiente' : money.format(amount);

export function SupportSupervision() {
  const [from, setFrom] = useState(() => getVETDateString(new Date(Date.now() - 6 * 86_400_000)));
  const [through, setThrough] = useState(() => getVETDateString());
  const [operator, setOperator] = useState('');
  const [outcome, setOutcome] = useState('');
  const [page, setPage] = useState(0);
  const valid = Boolean(from && through && from <= through && Date.parse(through) - Date.parse(from) <= 366 * 86_400_000);
  const report = useQuery({
    enabled: valid,
    queryKey: ['admin-support', 'activity', from, through, operator, outcome, page],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_support_activity', {
        p_from: from, p_through: through, p_operator: operator || undefined, p_outcome: outcome, p_offset: page * perPage,
      });
      if (error) throw error;
      return data as unknown as ActivityReport;
    },
    refetchInterval: 30_000,
  });
  const pending = useQuery({
    queryKey: ['admin-support', 'pending'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_workspace');
      if (error) throw error;
      return data as unknown as { receipts: number };
    },
    refetchInterval: 30_000,
  });
  const summary = report.data?.summary;
  const table = report.data?.rows ?? [];
  return (
    <div className="space-y-4">
      <div className="support-overview-metrics">
        {[
          ['Pagos aprobados', summary?.approved], ['Pagos rechazados', summary?.rejected],
          ['Comprobantes sin decidir · tienda', pending.data?.receipts], ['Entregas registradas', summary?.delivered],
          ['Margen registrado', summary && financial(summary.margin_usd)], ['Comisión calculada', summary && financial(summary.commission_usd)],
        ].map(([label, value]) => <div key={label} className="admin-card support-metric"><span className="kpi-value">{value ?? '—'}</span><span className="support-metric-label">{label}</span></div>)}
      </div>
      <section className="admin-table-card">
        <div className="card-header gap-2 flex-wrap"><h3 className="font-semibold">Actividad del equipo</h3>
          <Link className="admin-btn" to="/admin-access/receipts">Ver comprobantes</Link>
          {summary && <p className="text-xs text-muted-foreground">{summary.restock} reposiciones · {summary.cost_pending} márgenes pendientes · {summary.commission_pending} comisiones pendientes</p>}
          <button type="button" className="admin-btn" disabled={!valid || report.isFetching} onClick={() => { void report.refetch(); void pending.refetch(); }}>Actualizar</button>
        </div>
        <div className="search-row flex-wrap text-sm">
          <label>Desde <input type="date" className="inl" value={from} onChange={(event) => { setFrom(event.target.value); setPage(0); }} /></label>
          <label>Hasta <input type="date" className="inl" value={through} onChange={(event) => { setThrough(event.target.value); setPage(0); }} /></label>
          <label>Operador <select className="inl" value={operator} onChange={(event) => { setOperator(event.target.value); setPage(0); }}>
            <option value="">Todos</option>{report.data?.operators.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          <label>Acción <select className="inl" value={outcome} onChange={(event) => { setOutcome(event.target.value); setPage(0); }}>
            <option value="">Todas</option>{Object.entries(outcomes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        {!valid && <p className="support-table-message" role="alert">Selecciona un rango de fechas válido.</p>}
        {valid && report.isPending && <p className="support-table-message" role="status">Cargando actividad…</p>}
        {report.isError && <p className="support-table-message" role="alert">No se pudo consultar la actividad.</p>}
        {report.data && <PanelRows title="Actividad de Soporte" columns={['Fecha', 'Operador', 'Servicio', 'Acción', 'Ganancia', 'Comisión']}
          rows={table.slice(0, perPage).map((row) => ({ key: row.id, cells: [date.format(new Date(row.created_at)), row.operator_name, row.service_name,
            <><span className={'status-chip ' + (row.outcome === 'approved' ? 'success' : row.outcome === 'rejected' ? 'danger' : 'neutral')}>{outcomes[row.outcome]}</span>
              {row.outcome === 'other' && <small className="ml-1">{row.previous_status} → {row.new_status}</small>}</>,
            row.outcome === 'approved' ? financial(row.margin_usd) : '—', row.outcome === 'approved' ? `${financial(row.commission_usd)}${row.commission_percent == null ? '' : ` · ${row.commission_percent}%`}` : '—',
          ] }))} />}
        <Pages page={page} canAdvance={table.length > perPage} onChange={setPage} />
      </section>
    </div>
  );
}

type Cell = string | number | boolean | null;
function displayCell(value: Cell | undefined) {
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return date.format(parsed);
  }
  return value ?? '—';
}

export function SupportProjection({ section, title, userId }: { section: keyof typeof supportSectionColumns; title: string; userId: string }) {
  const [page, setPage] = useState(0);
  const columns = Object.entries(supportSectionColumns[section]);
  const result = useQuery({
    queryKey: ['support', userId, 'queue', 'section', section, page],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_section_rows', { p_section: section, p_offset: page * perPage });
      if (error) throw error;
      return data as Record<string, Cell>[];
    },
  });
  return (
    <section className="admin-table-card">
      <div className="card-header"><div><h2 className="font-display font-semibold">{title}</h2><p className="text-xs text-muted-foreground">Consulta</p></div>
        <button type="button" className="admin-btn" disabled={result.isFetching} onClick={() => void result.refetch()}>Actualizar</button></div>
      {result.isPending && <p className="support-table-message" role="status">Cargando…</p>}
      {result.isError && <p className="support-table-message" role="alert">No se pudo consultar esta sección.</p>}
      {result.data && <PanelRows title={title} columns={columns.map(([, label]) => label)}
        rows={result.data.slice(0, perPage).map((row, index) => ({ key: index.toString(), cells: columns.map(([key]) => displayCell(row[key])) }))} />}
      <Pages page={page} canAdvance={(result.data?.length ?? 0) > perPage} onChange={setPage} />
    </section>
  );
}

function PanelRows({ title, columns, rows }: { title: string; columns: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  if (!rows.length) return <p className="support-table-message text-muted-foreground">No hay registros en esta vista.</p>;
  return (
    <table className="text-left" aria-label={title}>
      <thead><tr>{columns.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td data-l={columns[index]} className="break-words" key={columns[index]}>{cell}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Pages({ page, canAdvance, onChange }: { page: number; canAdvance: boolean; onChange: (page: number) => void }) {
  if (page === 0 && !canAdvance) return null;
  return <div className="admin-paginator"><span>Página {page + 1}</span><div className="flex gap-2">
    {page > 0 && <button type="button" className="admin-btn" onClick={() => onChange(page - 1)}>Anterior</button>}
    {canAdvance && <button type="button" className="admin-btn" onClick={() => onChange(page + 1)}>Siguiente</button>}
  </div></div>;
}

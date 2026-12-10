import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, ChevronLeft, ChevronRight, Eye, EyeOff, KeyRound, ReceiptText, RefreshCw, Search } from 'lucide-react';
import { AdminDrawer, DrawerField, DrawerSection } from '@/components/admin/AdminDrawer';
import { ReceiptPreviewModal } from '@/components/admin/ReceiptPreviewModal';
import { SupportReceiptThumbnail, useSupportReceipt, type SupportReceipt } from './SupportReceiptThumbnail';
import { SupportOverview } from './SupportOverview';
import type { SupportWorkspace } from '@/hooks/admin/useSupportWorkspace';
import { supportPages, type SupportSection } from '@/components/admin/supportNavigation';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';

type Access = Database['public']['Functions']['support_subscription_access']['Returns'][number];
type Customer = Database['public']['Functions']['support_customers']['Returns'][number];
type Action = 'approve_receipt' | 'reject_receipt' | 'complete_order' | 'deliver_gaming' | 'deliver_subscription' | 'waiting_restock';

const pageSize = 40;
const statusLabels: Record<string, string> = {
  pending: 'Pendiente', pending_approval: 'Por aprobar', approved: 'Pago aprobado',
  processing_credentials: 'Pendiente de credenciales', procesando_credenciales: 'Pendiente de credenciales',
  esperando_reposicion: 'En espera de reposición', active: 'Activa', confirmed: 'Confirmada',
  completed: 'Completado', delivered: 'Entregada', processing: 'En preparación', expired: 'Vencida',
  cancelled: 'Cancelada', rejected: 'Rechazada', renewal_requested: 'Renovación solicitada',
  customer_active: 'Cuenta activa', customer_inactive: 'Cuenta inactiva',
};
const statusTones: Record<string, string> = {
  pending: 'warning', pending_approval: 'warning', renewal_requested: 'warning', esperando_reposicion: 'danger',
  approved: 'success', active: 'success', confirmed: 'success', completed: 'success', delivered: 'success',
  processing_credentials: 'warning', procesando_credenciales: 'warning', processing: 'info',
  expired: 'danger', cancelled: 'danger', rejected: 'danger', customer_active: 'success', customer_inactive: 'danger',
};
const dateFormat = new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeZone: 'America/Caracas' });
const amountFormat = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const subscriptionTabs = {
  all: 'Todas',
  pending_approval: 'Por aprobar',
  procesando_credenciales: 'Por entregar credenciales',
  esperando_reposicion: 'En reposición',
  active: 'Activas',
  expired: 'Vencidas',
} as const;
type SubscriptionTab = keyof typeof subscriptionTabs;
type QueueSection = Exclude<SupportSection, 'overview'>;
interface SubscriptionList {
  counts: Record<SubscriptionTab, number>;
  rows: {
    id: string;
    user_id: string;
    service_name: string;
    subscription_code: string | null;
    status: string;
    next_renewal: string | null;
    customer_name: string | null;
    customer_email: string | null;
  }[];
}

function paymentAmount(amount: number, notes: string | null) {
  let currency: string | undefined;
  try {
    const value = JSON.parse(notes || '{}')?.payment_currency;
    if (['VES', 'USD', 'USDT'].includes(value)) currency = value;
  } catch {
    // Older receipts can have plain-text notes.
  }
  return [amountFormat.format(amount), currency].filter(Boolean).join(' ');
}
interface Row {
  id: string;
  title: string;
  summary: string;
  createdAt?: string;
  status?: string;
  link?: { to: string; label: string };
  action?: { label: string; edit: Editor };
  reject?: Editor;
  receipt?: SupportReceipt | null;
  payment?: { method: string; amount: string };
  details?: GamingDetail[];
}

type GamingDetail = { label: string; value: string };

type Editor =
  | { kind: 'confirm'; id: string; title: string; prompt: string; action: Action; details?: GamingDetail[] }
  | { kind: 'gift'; id: string; title: string; details: GamingDetail[] }
  | { kind: 'access'; id: string; title: string; status: string }
  | { kind: 'customer'; id: string; title: string; customer: Customer };

async function loadRows(section: Exclude<QueueSection, 'subscriptions'>, offset: number, customer: string | null, gaming: string | null, search: string, filter: string, focus: string | null, allowed: ReadonlySet<string>): Promise<Row[]> {
  const end = offset + pageSize - 1;
  if (section === 'orders') {
    let query = supabase.from('orders')
      .select('id, user_id, product_name, customer_email, status, created_at')
      .in('status', ['pending', 'pending_approval', 'processing_credentials']);
    if (focus) query = query.eq('id', focus);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    return data.map((order) => ({
      id: order.id, title: order.product_name, summary: order.customer_email,
      status: order.status, createdAt: order.created_at,
      link: allowed.has('subscriptions') ? { to: '/admin-access/subscriptions?customer=' + order.user_id, label: 'Ver servicios' } : undefined,
      action: { label: 'Completar pedido', edit: { kind: 'confirm', id: order.id, title: order.product_name,
        prompt: 'Confirma que el pago ya se aprobó y que se entregaron todos los accesos del pedido.', action: 'complete_order' } },
    }));
  }
  if (section === 'receipts') {
    let query = supabase.from('payment_history').select(
      'id, user_id, method, amount, notes, status, is_renewal, receipt_url, created_at',
    ).eq('status', filter === 'approved' || filter === 'rejected' ? filter : 'pending_approval');
    if (filter !== 'approved' && filter !== 'rejected') query = query.is('merchant_payment_id', null);
    if (focus) query = query.eq('id', focus);
    if (gaming) query = query.eq('gaming_order_id', gaming);
    if (customer) query = query.eq('user_id', customer);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    const details = data.length ? await supabase.rpc('support_receipt_details', { p_payment_ids: data.map((payment) => payment.id) }) : null;
    if (details?.error) throw details.error;
    const byId = new Map(details?.data?.map((payment) => [payment.id, payment]));
    return data.map((payment) => {
      const detail = byId.get(payment.id);
      const title = detail?.title || 'Pago';
      const proof = payment.receipt_url || detail?.receipt_url;
      const receipt = proof ? { path: proof, userId: payment.user_id } : null;
      return {
        id: payment.id, title, status: payment.status, receipt,
        summary: [dateFormat.format(new Date(payment.created_at)), payment.is_renewal ? 'Renovación' : ''].filter(Boolean).join(' · '),
        payment: { method: payment.method || 'Método sin indicar', amount: paymentAmount(payment.amount, payment.notes) },
        reject: payment.status === 'pending_approval' && receipt ? { kind: 'confirm', id: payment.id, title,
          prompt: 'Confirma que el comprobante se debe rechazar. Se registrará la decisión en Supervisión.', action: 'reject_receipt' } : undefined,
        action: payment.status === 'pending_approval' && receipt
          ? { label: 'Aprobar pago', edit: { kind: 'confirm', id: payment.id, title,
            prompt: 'Verifica el comprobante y confirma que se recibió el monto indicado.', action: 'approve_receipt' } } : undefined,
      };
    });
  }
  if (section === 'gaming-orders') {
    let query = supabase.from('gaming_topup_orders')
      .select('id, user_id, category, product_name, player_id, server_id, quantity, status, order_code, receipt_url, gaming_products(package_name, denomination_amount)')
      .in('status', ['pending_approval', 'processing']);
    if (focus) query = query.eq('id', focus);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    const idsWithoutProof = data.filter((order) => !order.receipt_url).map((order) => order.id);
    const proofs = allowed.has('receipts') && idsWithoutProof.length
      ? await supabase.from('payment_history').select('gaming_order_id, receipt_url')
        .in('gaming_order_id', idsWithoutProof).in('status', ['pending_approval', 'approved'])
        .not('receipt_url', 'is', null).order('created_at')
      : null;
    if (proofs?.error) throw proofs.error;
    const paymentProofs = new Map(proofs?.data.map((proof) => [proof.gaming_order_id, proof.receipt_url]));
    return data.map((order) => {
      const path = allowed.has('receipts') ? order.receipt_url || paymentProofs.get(order.id) : null;
      const denomination = order.gaming_products?.denomination_amount ?? order.gaming_products?.package_name;
      const details = [
        { label: 'ID de jugador', value: order.player_id || 'Sin ID' },
        { label: 'Servidor', value: order.server_id || 'Sin servidor' },
        { label: 'Denominación', value: denomination == null ? order.product_name : String(denomination) },
        { label: 'Cantidad', value: String(order.quantity) },
      ];
      return {
        id: order.id, title: order.product_name, status: order.status,
        summary: order.order_code ?? '',
        receipt: path ? { path, userId: order.user_id } : null,
        details,
        link: order.status === 'pending_approval' && allowed.has('receipts')
          ? { to: '/admin-access/receipts?gaming=' + order.id, label: 'Revisar comprobante' } : undefined,
        action: order.status === 'processing' ? {
          label: 'Entregar recarga',
          edit: order.category === 'gift_card' ? { kind: 'gift', id: order.id, title: order.product_name, details }
            : { kind: 'confirm', id: order.id, title: order.product_name, details,
              prompt: 'Confirma que la recarga ya llegó a la cuenta del jugador.', action: 'deliver_gaming' },
        } : undefined,
      };
    });
  }
  const { data, error } = await supabase.rpc('support_customers', { p_search: search, p_offset: offset });
  if (error) throw error;
  return data.map((record) => ({
    id: record.user_id, title: record.display_name || record.email || 'Cliente',
    summary: [record.email, record.phone].filter(Boolean).join(' · '),
    status: record.is_active === false ? 'customer_inactive' : record.is_active ? 'customer_active' : undefined,
    link: allowed.has('subscriptions') ? { to: '/admin-access/subscriptions?customer=' + record.user_id, label: 'Ver suscripciones' } : undefined,
    action: { label: 'Editar contacto', edit: { kind: 'customer', id: record.user_id, title: 'Editar contacto', customer: record } },
  }));
}

export function SupportPanel({ section, userId, workspace, allowed }: {
  section: SupportSection; userId: string; workspace: UseQueryResult<SupportWorkspace>; allowed: ReadonlySet<string>;
}) {
  return (
    <div className="space-y-4">
      <h2 id="support-section-title" className="font-display font-bold text-xl">{supportPages[section].title}</h2>
      {section === 'overview'
        ? <SupportOverview workspace={workspace} allowed={allowed} />
        : <SupportQueue key={userId + ':' + section} section={section} userId={userId} allowed={allowed} />}
    </div>
  );
}

function SupportQueue({ section, userId, allowed }: { section: QueueSection; userId: string; allowed: ReadonlySet<string> }) {
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 1 && requestedPage <= 50000 ? requestedPage : 1;
  const offset = (page - 1) * pageSize;
  const customer = params.get('customer');
  const gaming = params.get('gaming');
  const search = params.get('q') ?? '';
  const filter = params.get('status') ?? '';
  const focusParam = params.get('focus');
  const focus = focusParam && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(focusParam) ? focusParam : null;
  const [searchText, setSearchText] = useState(search);
  const [searchTerm, setSearchTerm] = useState(search);
  useEffect(() => setSearchText(search), [search]);
  useEffect(() => {
    if (section !== 'subscriptions') return;
    const timer = setTimeout(() => setSearchTerm(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText, section]);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [preview, setPreview] = useState<(SupportReceipt & { title: string }) | null>(null);
  const receipt = useSupportReceipt(userId, preview);
  const queryClient = useQueryClient();
  const queue = useQuery({
    enabled: section !== 'subscriptions',
    queryKey: ['support', userId, 'queue', section, offset, customer, gaming, search, filter, focus, [...allowed].sort().join(',')],
    queryFn: () => section !== 'subscriptions' ? loadRows(section, offset, customer, gaming, search, filter, focus, allowed) : [],
  });
  const tab = Object.prototype.hasOwnProperty.call(subscriptionTabs, filter) ? filter as SubscriptionTab : 'all';
  const subscriptions = useQuery({
    enabled: section === 'subscriptions',
    queryKey: ['support', userId, 'queue', 'subscriptions', 'search', searchTerm, tab, offset, customer, focus],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_subscription_queue', {
        p_search: searchTerm, p_status: tab === 'all' ? '' : tab, p_offset: offset,
        ...(customer && { p_customer: customer }), ...(focus && { p_id: focus }),
      });
      if (error) throw error;
      return data as unknown as SubscriptionList;
    },
  });
  const state = section === 'subscriptions' ? subscriptions : queue;
  const { error, isPending, isFetching, refetch } = state;
  const data = section === 'subscriptions'
    ? subscriptions.data?.rows.map<Row>((sub) => ({
      id: sub.id, title: sub.service_name, status: sub.status,
      summary: [sub.customer_name, sub.customer_email, sub.subscription_code,
        sub.next_renewal ? 'Vence ' + dateFormat.format(new Date(sub.next_renewal)) : null].filter(Boolean).join(' · '),
      action: ['active', 'procesando_credenciales', 'esperando_reposicion'].includes(sub.status)
        ? { label: sub.status === 'procesando_credenciales' ? 'Asignar credenciales' : 'Gestionar accesos',
          edit: { kind: 'access', id: sub.id, title: sub.service_name, status: sub.status } }
        : undefined,
      link: sub.status === 'pending_approval' ? { to: '/admin-access/receipts?customer=' + sub.user_id, label: 'Revisar pagos' } : undefined,
    }))
    : queue.data;

  function changeFilter(status: string) {
    setParams((current) => { current.set('status', status); current.delete('page'); current.delete('focus'); return current; });
  }

  function changePage(page: number) {
    setParams((current) => { current.set('page', String(page)); return current; });
  }

  const { column, icon: SectionIcon } = supportPages[section];
  const showDate = section === 'orders';
  const hasPrevious = page > 1;
  const rowCount = data?.length ?? 0;
  const hasNext = rowCount === pageSize;
  const showCards = ['subscriptions', 'receipts', 'gaming-orders'].includes(section);
  const openReceipt = (row: Row) => {
    if (row.receipt) setPreview({ ...row.receipt, title: row.title });
  };
  const clearScope = () => {
    setSearchText('');
    setSearchTerm('');
    setParams(filter ? { status: filter } : {});
  };

  return (
    <section className="admin-table-card" aria-labelledby="support-section-title">
      {section === 'subscriptions' && (
        <div className="support-filter-tabs" role="group" aria-label="Estados de suscripción">
          {(Object.entries(subscriptionTabs) as [SubscriptionTab, string][]).map(([key, label]) => (
            <button type="button" key={key} className={'fchip' + (tab === key ? ' active' : '')} aria-pressed={tab === key} onClick={() => changeFilter(key)}>
              {label} <span className="support-tab-count">{subscriptions.data?.counts[key] ?? '—'}</span>
            </button>
          ))}
        </div>
      )}
      <div className="search-row support-toolbar">
        {section === 'customers' && (
          <form className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none" onSubmit={(event) => {
            event.preventDefault();
            setParams({ q: String(new FormData(event.currentTarget).get('q')).trim() });
          }}>
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input className="inl support-search" type="search" name="q" defaultValue={search} placeholder="Nombre, correo o teléfono" aria-label="Buscar clientes" />
            </div>
            <button type="submit" className="admin-btn">Buscar</button>
          </form>
        )}
        {section === 'subscriptions' && (
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input className="inl support-search" type="search" value={searchText} maxLength={120}
              aria-label="Buscar suscripciones" placeholder="Cliente, correo o servicio"
              onChange={(event) => {
                setSearchText(event.target.value);
                if (offset > 0 || focus) setParams((current) => { current.delete('page'); current.delete('focus'); return current; }, { replace: true });
              }} />
          </div>
        )}
        {section === 'receipts' && (
          <select className="inl support-filter" aria-label="Estado del comprobante" value={filter} onChange={(event) => changeFilter(event.target.value)}>
            <option value="">Por aprobar</option><option value="approved">Aprobados</option><option value="rejected">Rechazados</option>
          </select>
        )}
        {(gaming || customer || focus) && <button type="button" className="admin-btn" onClick={clearScope}>Ver todos</button>}
        <button type="button" className="admin-btn ml-auto" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={'h-3.5 w-3.5' + (isFetching ? ' animate-spin motion-reduce:animate-none' : '')} aria-hidden="true" />
          Actualizar
        </button>
      </div>
      {isPending && <p role="status" className="support-table-message">Cargando…</p>}
      {error && <p role="alert" className="support-table-message text-rose-300">No se pudo cargar esta sección. Vuelve a intentarlo.</p>}
      {data?.length === 0 && <p className="support-table-message text-slate-400">No hay registros en esta vista.</p>}
      {showCards && data && data.length > 0 && (
        <div className={'support-work-cards' + (section === 'receipts' ? ' support-receipt-grid' : '')}>
          {data.map((row) => (
            <article key={row.id} className="support-work-card">
              {section === 'receipts' && (
                row.receipt
                  ? <SupportReceiptThumbnail operatorId={userId} receipt={row.receipt} title={row.title} onOpen={() => openReceipt(row)} />
                  : <div className="support-receipt-thumbnail"><ReceiptText className="h-5 w-5" aria-hidden="true" /><span>Sin archivo adjunto</span></div>
              )}
              <div className="support-work-card-main">
                <div className="support-record">
                  {section !== 'receipts' && <span className="support-record-icon" aria-hidden="true"><SectionIcon className="h-4 w-4" /></span>}
                  <div className="support-record-label flex-1">
                    <h3 className="font-semibold">{row.title}</h3>
                    {row.summary && <p className="support-record-summary">{row.summary}</p>}
                  </div>
                  <span className={'status-chip ' + (statusTones[row.status ?? ''] ?? 'neutral')}>{statusLabels[row.status ?? ''] ?? row.status}</span>
                </div>
                {row.payment && <div className="support-payment"><span>{row.payment.method}</span><strong>{row.payment.amount}</strong></div>}
                {row.details && <GamingDetails details={row.details} />}
                <QueueActions row={row} openReceipt={openReceipt} edit={setEditor} />
              </div>
            </article>
          ))}
        </div>
      )}
      {!showCards && data && data.length > 0 && (
        <table className="support-table" aria-labelledby="support-section-title">
          <thead>
            <tr>
              <th scope="col" className="text-left">{column}</th>
              {showDate && <th scope="col" className="text-left">Fecha</th>}
              <th scope="col" className="text-left">Estado</th>
              <th scope="col" className="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.id}>
                <td className="tname">
                  <div className="support-record">
                    <span className="support-record-icon" aria-hidden="true"><SectionIcon className="h-4 w-4" /></span>
                    <div className="support-record-label">
                      <span className="block">{row.title}</span>
                      {row.summary && <span className="support-record-summary">{row.summary}</span>}
                    </div>
                  </div>
                </td>
                {showDate && (
                  <td data-l="Fecha" className="support-record-date">
                    {row.createdAt && <time dateTime={row.createdAt}>{dateFormat.format(new Date(row.createdAt))}</time>}
                  </td>
                )}
                <td data-l="Estado">
                  <span className={'status-chip ' + (statusTones[row.status ?? ''] ?? 'neutral')}>
                    {row.status ? statusLabels[row.status] ?? row.status : 'Sin estado'}
                  </span>
                </td>
                <td data-l="">
                  <QueueActions row={row} openReceipt={openReceipt} edit={setEditor} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(rowCount > 0 || hasPrevious) && (
        <div className="admin-paginator">
          <span>{rowCount > 0 ? `Mostrando ${offset + 1}–${offset + rowCount}` : `Página ${page}`}</span>
          <div className="support-actions">
            {hasPrevious && <button type="button" className="admin-btn" onClick={() => changePage(page - 1)}><ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />Anterior</button>}
            {hasNext && <button type="button" className="admin-btn" onClick={() => changePage(page + 1)}>Siguiente<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>}
          </div>
        </div>
      )}
      {preview && <ReceiptPreviewModal isOpen loading={receipt.isPending}
        error={!receipt.isPending && !receipt.data ? 'No se pudo abrir el comprobante.' : null}
        receiptUrl={receipt.data ?? null} ownerLabel={preview.title} onClose={() => setPreview(null)} />}
      {editor && <SupportEditor userId={userId} editor={editor} close={() => setEditor(null)} refresh={async () => {
        await Promise.all(['queue', 'workspace'].map((key) => queryClient.invalidateQueries({ queryKey: ['support', userId, key] })));
      }} />}
    </section>
  );
}

function QueueActions({ row, openReceipt, edit }: { row: Row; openReceipt: (row: Row) => void; edit: (editor: Editor) => void }) {
  return (
    <div className="support-actions">
      {row.receipt && <button type="button" className="admin-btn" onClick={() => openReceipt(row)}>Ver comprobante</button>}
      {row.link && <Link to={row.link.to} className="admin-btn">{row.link.label}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>}
      {row.reject && <button type="button" className="admin-btn text-rose-300" onClick={() => edit(row.reject!)}>Rechazar pago</button>}
      {row.action && <button type="button" className="admin-btn primary" onClick={() => edit(row.action.edit)}>{row.action.label}</button>}
    </div>
  );
}

function GamingDetails({ details }: { details: GamingDetail[] }) {
  return (
    <dl className="support-gaming-details">
      {details.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

function SupportEditor({ editor, close, refresh, userId }: { userId: string; editor: Editor; close: () => void; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [accessId, setAccessId] = useState<string | null>(null);
  const access = useQuery({
    enabled: editor.kind === 'access',
    queryKey: ['support', userId, 'access', editor.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_subscription_access', { p_subscription_id: editor.id });
      if (error) throw error;
      return data;
    },
  });
  const selected: Access | undefined = (accessId ? access.data?.find((item) => item.item_id === accessId) : undefined)
    ?? (editor.kind === 'access' ? access.data?.find((item) => item.status === editor.status) : undefined)
    ?? access.data?.[0];
  const queryClient = useQueryClient();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(new FormData(event.currentTarget));
  }

  async function save(values: FormData, restock = false) {
    if (busy) return;
    setBusy(true);
    try {
      if (editor.kind === 'customer') {
        const { error } = await supabase.rpc('support_update_customer_contact', {
          p_user_id: editor.id, p_display_name: String(values.get('display_name') ?? ''), p_phone: String(values.get('phone') ?? ''),
        });
        if (error) throw error;
      } else {
        const detail: Record<string, Json> = restock
          ? {}
          : Object.fromEntries([...values].map(([key, value]) => [key, String(value)]));
        if (selected?.item_id) detail.item_id = selected.item_id;
        const operation = editor.kind === 'confirm' ? editor.action
          : editor.kind === 'gift' ? 'deliver_gaming'
          : restock ? 'waiting_restock' : 'deliver_subscription';
        const { error } = await supabase.rpc('support_operate', { p_action: operation, p_id: editor.id, p_detail: detail });
        if (error) throw error;
      }
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['support', userId, 'access', editor.id] })]);
      toast.success('Cambio guardado');
      if (editor.kind !== 'access' || access.data?.length === 1) close();
    } catch (error) {
      toast.error(typeof error === 'object' && error && 'message' in error ? String(error.message) : 'No se pudo guardar el cambio');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminDrawer open onOpenChange={(open) => { if (!open && !busy) close(); }} title={editor.title}
      context={editor.kind === 'access' && selected ? statusLabels[selected.status] ?? selected.status : 'Acciones de soporte'}>
      <form className="space-y-3" onSubmit={submit}>
        {'details' in editor && editor.details && <GamingDetails details={editor.details} />}
        <DrawerSection title={editor.kind === 'access' ? 'Datos de acceso' : 'Confirmar cambios'} icon={editor.kind === 'access' ? KeyRound : undefined}>
          {editor.kind === 'confirm' && <p className="full text-sm">{editor.prompt}</p>}
          {editor.kind === 'gift' && <DrawerField label={<span id="gift-label">Código de la tarjeta</span>} full><textarea name="gift_card_data" aria-labelledby="gift-label" maxLength={4000} required /></DrawerField>}
          {editor.kind === 'customer' && <>
            <DrawerField label={<span id="name-label">Nombre</span>} full><input aria-labelledby="name-label" name="display_name" defaultValue={editor.customer.display_name ?? ''} maxLength={120} /></DrawerField>
            <DrawerField label={<span id="phone-label">Teléfono con código internacional</span>} full><input aria-labelledby="phone-label" name="phone" type="tel" defaultValue={editor.customer.phone ?? ''} placeholder="+584121234567" /></DrawerField>
          </>}
          {editor.kind === 'access' && access.isPending && <p role="status">Cargando accesos…</p>}
          {editor.kind === 'access' && access.error && <p role="alert">No se pudieron cargar los datos de acceso.</p>}
          {editor.kind === 'access' && selected && <>
            {(access.data?.length ?? 0) > 1 && <DrawerField label={<span id="component-label">Servicio del combo</span>} full>
              <select aria-labelledby="component-label" value={selected.item_id ?? ''} onChange={(event) => setAccessId(event.target.value)}>
                {access.data?.map((item) => <option key={item.item_id} value={item.item_id ?? ''}>{item.service_name} · {statusLabels[item.status] ?? item.status}</option>)}
              </select>
            </DrawerField>}
            <DrawerField key={'email-' + selected.item_id + '-' + selected.access_email} label={<span id="access-label">Correo de acceso</span>} full>
              <input aria-labelledby="access-label" name="email" type="email" defaultValue={selected.access_email ?? ''} maxLength={320} />
            </DrawerField>
            <SupportPasswordField key={'password-' + selected.item_id + '-' + access.dataUpdatedAt} hasPassword={selected.has_password} />
            <DrawerField key={'profile-' + selected.item_id + '-' + selected.profile_name} label={<span id="profile-label">Nombre del perfil</span>}>
              <input aria-labelledby="profile-label" name="profile_name" defaultValue={selected.profile_name ?? ''} maxLength={120} />
            </DrawerField>
            <DrawerField key={'pin-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="pin-label">Nuevo PIN</span>}>
              <input aria-labelledby="pin-label" name="pin" inputMode="numeric" type="password" maxLength={32} placeholder={selected.has_pin ? 'Vacío para conservarlo' : 'Opcional'} />
            </DrawerField>
          </>}
        </DrawerSection>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="admin-btn primary" disabled={busy || (editor.kind === 'access' && !selected)}>
            {editor.kind === 'access' ? 'Guardar y entregar' : editor.kind === 'confirm' ? 'Confirmar' : 'Guardar'}
          </button>
          {editor.kind === 'access' && <button type="button" className="admin-btn" onClick={() => void save(new FormData(), true)} disabled={busy || !selected || selected.status === 'esperando_reposicion'}>Poner en reposición</button>}
          <button type="button" className="admin-btn" disabled={busy} onClick={close}>Cerrar</button>
        </div>
      </form>
    </AdminDrawer>
  );
}

function SupportPasswordField({ hasPassword }: { hasPassword: boolean }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <DrawerField label={<span id="password-label">Nueva contraseña</span>} full>
      <div className="support-password-field">
        <input aria-labelledby="password-label" name="password" type={visible ? 'text' : 'password'}
          autoComplete="new-password" maxLength={1024} placeholder={hasPassword ? 'Vacío para conservar la contraseña' : 'Contraseña de la cuenta'} />
        <button type="button" className="icon-btn" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          onClick={() => setVisible((previous) => !previous)}><Icon className="h-4 w-4" aria-hidden="true" /></button>
      </div>
    </DrawerField>
  );
}

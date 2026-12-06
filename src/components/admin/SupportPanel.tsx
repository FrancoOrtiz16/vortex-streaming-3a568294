import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { AdminDrawer, DrawerField, DrawerSection } from '@/components/admin/AdminDrawer';
import { ReceiptPreviewModal } from '@/components/admin/ReceiptPreviewModal';
import { resolveReceiptPublicUrl } from '@/components/admin/receiptPreviewUtils';
import { supportPages, type SupportSection } from '@/components/admin/supportNavigation';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';

type Access = Database['public']['Functions']['support_subscription_access']['Returns'][number];
type Customer = Database['public']['Functions']['support_customers']['Returns'][number];
type Action = 'approve_receipt' | 'complete_order' | 'deliver_gaming' | 'deliver_subscription' | 'waiting_restock';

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
  pending: 'warning', pending_approval: 'warning', renewal_requested: 'warning', esperando_reposicion: 'warning',
  approved: 'success', active: 'success', confirmed: 'success', completed: 'success', delivered: 'success',
  processing_credentials: 'info', procesando_credenciales: 'info', processing: 'info',
  expired: 'danger', cancelled: 'danger', rejected: 'danger', customer_active: 'success', customer_inactive: 'danger',
};
const dateFormat = new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeZone: 'America/Caracas' });
const amountFormat = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const subscriptionFilters = ['', 'procesando_credenciales', 'esperando_reposicion', 'pending_approval', 'active', 'expired'];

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
  receipt?: { path: string; userId: string } | null;
}

type Editor =
  | { kind: 'confirm'; id: string; title: string; prompt: string; action: Action }
  | { kind: 'gift'; id: string; title: string }
  | { kind: 'access'; id: string; title: string }
  | { kind: 'customer'; id: string; title: string; customer: Customer };

async function loadRows(section: SupportSection, offset: number, customer: string | null, gaming: string | null, search: string, filter: string): Promise<Row[]> {
  const end = offset + pageSize - 1;
  if (section === 'orders') {
    const { data, error } = await supabase.from('orders')
      .select('id, user_id, product_name, customer_email, status, created_at')
      .in('status', ['pending', 'pending_approval', 'processing_credentials'])
      .order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    return data.map((order) => ({
      id: order.id, title: order.product_name, summary: order.customer_email,
      status: order.status, createdAt: order.created_at,
      link: { to: '/admin-access/subscriptions?customer=' + order.user_id, label: 'Ver servicios' },
      action: { label: 'Completar pedido', edit: { kind: 'confirm', id: order.id, title: order.product_name,
        prompt: 'Confirma que el pago ya se aprobó y que se entregaron todos los accesos del pedido.', action: 'complete_order' } },
    }));
  }
  if (section === 'receipts') {
    let query = supabase.from('payment_history').select(
      'id, user_id, method, amount, notes, status, is_renewal, receipt_url, created_at, subscription_id, gaming_order_id, gaming_topup_orders(product_name, receipt_url)',
    ).eq('status', filter === 'approved' ? 'approved' : 'pending_approval');
    if (gaming) query = query.eq('gaming_order_id', gaming);
    if (customer) query = query.eq('user_id', customer);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    const ids = [...new Set(data.flatMap((payment) => payment.subscription_id ? [payment.subscription_id] : []))];
    const subscriptions = ids.length ? await supabase.from('subscriptions').select('id, service_name, receipt_url').in('id', ids) : null;
    if (subscriptions?.error) throw subscriptions.error;
    const subscriptionById = new Map(subscriptions?.data.map((sub) => [sub.id, sub]));
    return data.map((payment) => {
      const sub = payment.subscription_id ? subscriptionById.get(payment.subscription_id) : undefined;
      const title = sub?.service_name || payment.gaming_topup_orders?.product_name || 'Pago';
      const proof = payment.receipt_url || (payment.status === 'pending_approval'
        ? sub?.receipt_url || payment.gaming_topup_orders?.receipt_url : null);
      const receipt = proof ? { path: proof, userId: payment.user_id } : null;
      return {
        id: payment.id, title, status: payment.status, receipt,
        summary: [payment.method, paymentAmount(payment.amount, payment.notes), dateFormat.format(new Date(payment.created_at)), payment.is_renewal ? 'Renovación' : ''].filter(Boolean).join(' · '),
        action: payment.status === 'pending_approval' && receipt
          ? { label: 'Aprobar pago', edit: { kind: 'confirm', id: payment.id, title,
            prompt: 'Verifica el comprobante y confirma que se recibió el monto indicado.', action: 'approve_receipt' } } : undefined,
      };
    });
  }
  if (section === 'subscriptions') {
    let query = supabase.from('subscriptions').select('id, service_name, subscription_code, status, next_renewal');
    if (customer) query = query.eq('user_id', customer);
    if (filter && subscriptionFilters.includes(filter)) query = query.eq('status', filter);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    return data.map((sub) => ({
      id: sub.id, title: sub.service_name, status: sub.status,
      summary: [sub.subscription_code, sub.next_renewal ? 'Vence ' + dateFormat.format(new Date(sub.next_renewal)) : ''].filter(Boolean).join(' · '),
      action: ['active', 'confirmed', 'procesando_credenciales', 'esperando_reposicion'].includes(sub.status)
        ? { label: 'Gestionar accesos', edit: { kind: 'access', id: sub.id, title: sub.service_name } } : undefined,
    }));
  }
  if (section === 'gaming-orders') {
    const { data, error } = await supabase.from('gaming_topup_orders')
      .select('id, category, product_name, player_id, server_id, quantity, status, order_code')
      .in('status', ['pending_approval', 'processing'])
      .order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    return data.map((order) => ({
      id: order.id, title: order.product_name, status: order.status,
      summary: [order.order_code, 'Cantidad ' + order.quantity, order.player_id && 'Jugador ' + order.player_id, order.server_id && 'Servidor ' + order.server_id].filter(Boolean).join(' · '),
      link: order.status === 'pending_approval'
        ? { to: '/admin-access/receipts?gaming=' + order.id, label: 'Revisar comprobante' } : undefined,
      action: order.status === 'processing' ? {
        label: 'Entregar recarga',
        edit: order.category === 'gift_card' ? { kind: 'gift', id: order.id, title: order.product_name }
          : { kind: 'confirm', id: order.id, title: order.product_name, prompt: 'Confirma que la recarga ya llegó a la cuenta del jugador.', action: 'deliver_gaming' },
      } : undefined,
    }));
  }
  const { data, error } = await supabase.rpc('support_customers', { p_search: search, p_offset: offset });
  if (error) throw error;
  return data.map((record) => ({
    id: record.user_id, title: record.display_name || record.email || 'Cliente',
    summary: [record.email, record.phone].filter(Boolean).join(' · '),
    status: record.is_active === false ? 'customer_inactive' : record.is_active ? 'customer_active' : undefined,
    link: { to: '/admin-access/subscriptions?customer=' + record.user_id, label: 'Ver suscripciones' },
    action: { label: 'Editar contacto', edit: { kind: 'customer', id: record.user_id, title: 'Editar contacto', customer: record } },
  }));
}

export function SupportPanel({ section, userId }: { section: SupportSection; userId: string }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['support', userId] }), [queryClient, userId]);

  return (
    <div className="space-y-4">
      {location.state?.restricted && (
        <p role="alert" className="rq-bar">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          Acceso restringido. Esta sección es exclusiva del administrador.
        </p>
      )}
      <h2 id="support-section-title" className="font-display font-bold text-xl">{supportPages[section].title}</h2>
      <SupportQueue key={userId + location.pathname + location.search} section={section} userId={userId} />
    </div>
  );
}

function SupportQueue({ section, userId }: { section: SupportSection; userId: string }) {
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 1 && requestedPage <= 50000 ? requestedPage : 1;
  const offset = (page - 1) * pageSize;
  const customer = params.get('customer');
  const gaming = params.get('gaming');
  const search = params.get('q') ?? '';
  const filter = params.get('status') ?? '';
  const [editor, setEditor] = useState<Editor | null>(null);
  const [preview, setPreview] = useState<{ path: string; userId: string; title: string } | null>(null);
  const receipt = useQuery({
    enabled: preview !== null,
    queryKey: ['support', userId, 'receipt', preview?.path, preview?.userId],
    queryFn: async () => {
      if (!preview) return null;
      const url = await resolveReceiptPublicUrl(preview.path, preview.userId);
      if (!url || new URL(url).origin !== new URL(import.meta.env.VITE_SUPABASE_URL).origin) return null;
      return url;
    },
    gcTime: 0,
    retry: false,
  });
  const queryClient = useQueryClient();
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ['support', userId, 'queue', section, offset, customer, gaming, search, filter],
    queryFn: () => loadRows(section, offset, customer, gaming, search, filter),
  });

  function changeFilter(status: string) {
    setParams((current) => { current.set('status', status); current.delete('page'); return current; });
  }

  function changePage(page: number) {
    setParams((current) => { current.set('page', String(page)); return current; });
  }

  const { column, icon: SectionIcon } = supportPages[section];
  const showDate = section === 'orders';
  const hasPrevious = page > 1;
  const rowCount = data?.length ?? 0;
  const hasNext = rowCount === pageSize;

  return (
    <section className="admin-table-card" aria-labelledby="support-section-title">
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
          <select className="inl support-filter" aria-label="Estado de suscripción" value={filter} onChange={(event) => changeFilter(event.target.value)}>
            {subscriptionFilters.map((status) => <option key={status} value={status}>{statusLabels[status] ?? 'Todas las suscripciones'}</option>)}
          </select>
        )}
        {section === 'receipts' && (
          <select className="inl support-filter" aria-label="Estado del comprobante" value={filter} onChange={(event) => changeFilter(event.target.value)}>
            <option value="">Por aprobar</option><option value="approved">Aprobados</option>
          </select>
        )}
        {(gaming || customer) && <Link className="admin-btn" to={'/admin-access/' + section}>Ver todos</Link>}
        <button type="button" className="admin-btn ml-auto" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={'h-3.5 w-3.5' + (isFetching ? ' animate-spin motion-reduce:animate-none' : '')} aria-hidden="true" />
          Actualizar
        </button>
      </div>
      {isPending && <p role="status" className="support-table-message">Cargando…</p>}
      {error && <p role="alert" className="support-table-message text-rose-300">No se pudo cargar esta sección. Vuelve a intentarlo.</p>}
      {data?.length === 0 && <p className="support-table-message text-slate-400">No hay registros en esta vista.</p>}
      {data && data.length > 0 && (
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
                  <div className="support-actions">
                    {row.receipt && (
                      <button type="button" className="admin-btn" onClick={() => row.receipt && setPreview({ ...row.receipt, title: row.title })}>
                        Ver comprobante
                      </button>
                    )}
                    {row.link && (
                      <Link className="admin-btn" to={row.link.to}>
                        {row.link.label}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                    {row.action && (
                      <button type="button" className="admin-btn primary" onClick={() => setEditor(row.action.edit)}>
                        {row.action.label}
                      </button>
                    )}
                  </div>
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
      {editor && <SupportEditor userId={userId} editor={editor} close={() => setEditor(null)} refresh={() => queryClient.invalidateQueries({ queryKey: ['support', userId, 'queue'] })} />}
    </section>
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
  const selected: Access | undefined = access.data?.find((item) => item.item_id === accessId) ?? access.data?.[0];
  const queryClient = useQueryClient();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    setBusy(true);
    try {
      if (editor.kind === 'customer') {
        const { error } = await supabase.rpc('support_update_customer_contact', {
          p_user_id: editor.id, p_display_name: String(values.get('display_name') ?? ''), p_phone: String(values.get('phone') ?? ''),
        });
        if (error) throw error;
      } else {
        const detail: Record<string, Json> = Object.fromEntries([...values].map(([key, value]) => [key, String(value)]));
        if (selected?.item_id) detail.item_id = selected.item_id;
        const operation = editor.kind === 'confirm' ? editor.action
          : editor.kind === 'gift' ? 'deliver_gaming'
          : action === 'waiting_restock' ? 'waiting_restock' : 'deliver_subscription';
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
    <AdminDrawer open onOpenChange={(open) => { if (!open && !busy) close(); }} title={editor.title} context="Acciones de soporte">
      <form className="space-y-3" onSubmit={submit}>
        <DrawerSection title={editor.kind === 'access' ? 'Datos de acceso' : 'Confirmar cambios'}>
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
            <DrawerField key={'password-' + selected.item_id + '-' + access.dataUpdatedAt} label={<span id="password-label">Nueva contraseña</span>} full>
              <input aria-labelledby="password-label" name="password" type="password" autoComplete="new-password" maxLength={1024} placeholder={selected.has_password ? 'Vacío para conservar la contraseña' : 'Contraseña de la cuenta'} />
            </DrawerField>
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
          {editor.kind === 'access' && <button type="submit" className="admin-btn" value="waiting_restock" formNoValidate disabled={busy || !selected || selected.status === 'esperando_reposicion'}>Poner en reposición</button>}
          <button type="button" className="admin-btn" disabled={busy} onClick={close}>Cerrar</button>
        </div>
      </form>
    </AdminDrawer>
  );
}

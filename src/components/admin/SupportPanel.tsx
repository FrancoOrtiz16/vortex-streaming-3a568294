import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, NavLink, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AdminDrawer, DrawerField, DrawerSection } from '@/components/admin/AdminDrawer';
import { ReceiptPreviewModal } from '@/components/admin/ReceiptPreviewModal';
import { resolveReceiptPublicUrl } from '@/components/admin/receiptPreviewUtils';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';

const sections = {
  orders: 'Pedidos pendientes',
  receipts: 'Comprobantes',
  subscriptions: 'Suscripciones',
  'gaming-orders': 'Recargas Gaming',
  customers: 'Gestión de Clientes',
};
type Section = keyof typeof sections;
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

async function loadRows(section: Section, offset: number, customer: string | null, gaming: string | null, search: string, filter: string): Promise<Row[]> {
  const end = offset + pageSize - 1;
  if (section === 'orders') {
    const { data, error } = await supabase.from('orders')
      .select('id, user_id, product_name, customer_email, status, created_at')
      .in('status', ['pending', 'pending_approval', 'processing_credentials'])
      .order('created_at', { ascending: false }).order('id').range(offset, end);
    if (error) throw error;
    return data.map((order) => ({
      id: order.id, title: order.product_name, summary: order.customer_email, status: order.status,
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
    summary: [record.email, record.phone, record.is_active === false ? 'Cuenta inactiva' : ''].filter(Boolean).join(' · '),
    link: { to: '/admin-access/subscriptions?customer=' + record.user_id, label: 'Ver suscripciones' },
    action: { label: 'Editar contacto', edit: { kind: 'customer', id: record.user_id, title: 'Editar contacto', customer: record } },
  }));
}

export function SupportPanel({ userId, onSignOut }: { userId: string; onSignOut: () => Promise<void> }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['support', userId] }), [queryClient, userId]);
  const root = '/admin-access';
  const page = location.pathname.slice(root.length).replace(/^\/|\/$/g, '');
  if (!Object.prototype.hasOwnProperty.call(sections, page)) {
    return <Navigate to={root + '/orders'} replace state={{ restricted: page !== '' }} />;
  }
  const section = page as Section;
  return (
    <div className="admin-root w-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="admin-topbar gap-2">
          <div className="left"><div className="title">Panel de Soporte</div></div>
          <div className="right"><Button size="sm" variant="ghost" onClick={onSignOut}>Cerrar sesión</Button></div>
        </header>
        <main className="admin-main">
          <nav aria-label="Secciones de soporte" className="mb-5 flex flex-wrap gap-2">
            {Object.entries(sections).map(([key, label]) => (
              <NavLink key={key} to={root + '/' + key} end className={({ isActive }) =>
                'rounded-lg border px-3 py-2 text-sm ' + (isActive ? 'border-primary text-primary' : 'border-border text-foreground hover:bg-muted')}>
                {label}
              </NavLink>
            ))}
          </nav>
          {location.state?.restricted && <p role="alert" className="mb-4 rounded-lg border border-amber-400/40 p-3 text-sm text-amber-300">Acceso restringido. Esta sección es exclusiva del administrador.</p>}
          <h1 className="mb-4 text-xl font-semibold">{sections[section]}</h1>
          <SupportQueue key={userId + location.pathname + location.search} section={section} userId={userId} />
        </main>
      </div>
    </div>
  );
}

function SupportQueue({ section, userId }: { section: Section; userId: string }) {
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page'));
  const offset = (Number.isSafeInteger(page) && page > 1 && page <= 50000 ? page - 1 : 0) * pageSize;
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
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['support', userId, 'queue', section, offset, customer, gaming, search, filter],
    queryFn: () => loadRows(section, offset, customer, gaming, search, filter),
  });

  function changeFilter(status: string) {
    setParams((current) => { current.set('status', status); current.delete('page'); return current; });
  }

  function changePage(page: number) {
    setParams((current) => { current.set('page', String(page)); return current; });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {section === 'customers' && (
          <form className="flex flex-wrap gap-2" onSubmit={(event) => {
            event.preventDefault();
            setParams({ q: String(new FormData(event.currentTarget).get('q')).trim() });
          }}>
            <input className="rounded-md border bg-background px-3 text-sm" type="search" name="q" defaultValue={search} placeholder="Nombre, correo o teléfono" aria-label="Buscar clientes" />
            <Button type="submit" variant="secondary" size="sm">Buscar</Button>
          </form>
        )}
        {section === 'subscriptions' && (
          <select className="rounded-md border bg-background px-2 py-1 text-sm" aria-label="Estado de suscripción" value={filter} onChange={(event) => changeFilter(event.target.value)}>
            {subscriptionFilters.map((status) => <option key={status} value={status}>{statusLabels[status] ?? 'Todas las suscripciones'}</option>)}
          </select>
        )}
        {section === 'receipts' && (
          <select className="rounded-md border bg-background px-2 py-1 text-sm" aria-label="Estado del comprobante" value={filter} onChange={(event) => changeFilter(event.target.value)}>
            <option value="">Por aprobar</option><option value="approved">Aprobados</option>
          </select>
        )}
        {(gaming || customer) && <Link className="text-sm text-primary hover:underline" to={'/admin-access/' + section}>Ver todos</Link>}
        <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Actualizar</Button>
      </div>
      {isPending && <p role="status">Cargando…</p>}
      {error && <p role="alert" className="text-destructive">No se pudo cargar esta sección. Vuelve a intentarlo.</p>}
      {data?.length === 0 && <p className="text-sm text-muted-foreground">No hay registros en esta vista.</p>}
      {data?.map((row) => (
        <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3" key={row.id}>
          <div className="min-w-0">
            <h2 className="break-words font-medium">{row.title}</h2>
            <p className="break-words text-sm text-muted-foreground">{row.summary}</p>
            {row.status && <p className="text-sm">{statusLabels[row.status] ?? row.status}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {row.receipt && <Button size="sm" variant="outline" onClick={() => row.receipt && setPreview({ ...row.receipt, title: row.title })}>Ver comprobante</Button>}
            {row.link && <Button asChild size="sm" variant="outline"><Link to={row.link.to}>{row.link.label}</Link></Button>}
            {row.action && <Button size="sm" onClick={() => setEditor(row.action.edit)}>{row.action.label}</Button>}
          </div>
        </article>
      ))}
      <div className="flex gap-2">
        {offset > 0 && <Button size="sm" variant="outline" onClick={() => changePage(offset / pageSize)}>Anterior</Button>}
        {data?.length === pageSize && <Button size="sm" variant="outline" onClick={() => changePage(offset / pageSize + 2)}>Siguiente</Button>}
      </div>
      {preview && <ReceiptPreviewModal isOpen loading={receipt.isPending}
        error={!receipt.isPending && !receipt.data ? 'No se pudo abrir el comprobante.' : null}
        receiptUrl={receipt.data ?? null} ownerLabel={preview.title} onClose={() => setPreview(null)} />}
      {editor && <SupportEditor userId={userId} editor={editor} close={() => setEditor(null)} refresh={() => queryClient.invalidateQueries({ queryKey: ['support', userId, 'queue'] })} />}
    </div>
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
          <Button type="submit" disabled={busy || (editor.kind === 'access' && !selected)}>
            {editor.kind === 'access' ? 'Guardar y entregar' : editor.kind === 'confirm' ? 'Confirmar' : 'Guardar'}
          </Button>
          {editor.kind === 'access' && <Button type="submit" value="waiting_restock" formNoValidate variant="outline" disabled={busy || !selected || selected.status === 'esperando_reposicion'}>Poner en reposición</Button>}
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cerrar</Button>
        </div>
      </form>
    </AdminDrawer>
  );
}

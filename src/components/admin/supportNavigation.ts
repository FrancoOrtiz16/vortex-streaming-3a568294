import { CalendarClock, ClipboardList, Gamepad2, ReceiptText, Users } from 'lucide-react';

export const supportPages = {
  orders: { title: 'Pedidos pendientes', shortTitle: 'Pedidos', subtitle: 'Revisa los pedidos y confirma su entrega', column: 'Pedido', icon: ClipboardList },
  receipts: { title: 'Comprobantes', shortTitle: 'Comprobantes', subtitle: 'Revisa y aprueba los comprobantes de pago', column: 'Pago', icon: ReceiptText },
  subscriptions: { title: 'Suscripciones', shortTitle: 'Suscripciones', subtitle: 'Gestiona accesos y reposiciones', column: 'Servicio', icon: CalendarClock },
  'gaming-orders': { title: 'Recargas Gaming', shortTitle: 'Gaming', subtitle: 'Revisa los pagos y registra las recargas entregadas', column: 'Recarga', icon: Gamepad2 },
  customers: { title: 'Gestión de Clientes', shortTitle: 'Clientes', subtitle: 'Encuentra clientes y actualiza sus datos de contacto', column: 'Cliente', icon: Users },
};

export type SupportSection = keyof typeof supportPages;

export function isSupportSection(value: string): value is SupportSection {
  return Object.prototype.hasOwnProperty.call(supportPages, value);
}

const destinations = Object.entries(supportPages).map(([key, page]) => ({
  url: '/admin-access/' + key,
  title: page.title,
  shortTitle: page.shortTitle,
  icon: page.icon,
}));

export const supportSidebarSections = [{ label: 'Día a día', items: destinations }];
export const supportBottomDestinations = destinations.slice(0, 4).map(({ shortTitle, url, icon }) => ({
  title: shortTitle,
  url,
  icon,
}));

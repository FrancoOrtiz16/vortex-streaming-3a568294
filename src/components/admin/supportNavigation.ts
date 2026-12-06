import { CalendarClock, ClipboardList, Gamepad2, Home, ReceiptText, Users } from 'lucide-react';
import type { SidebarNavItem } from './AdminSidebar';

export const supportPages = {
  overview: { title: 'Inicio', subtitle: 'Cola de atención y pendientes de Soporte', icon: Home },
  orders: { title: 'Pedidos pendientes', subtitle: 'Revisa los pedidos y confirma su entrega', column: 'Pedido', icon: ClipboardList, badgeKey: 'supportOrders' },
  receipts: { title: 'Comprobantes', subtitle: 'Revisa y aprueba los comprobantes de pago', column: 'Pago', icon: ReceiptText, badgeKey: 'supportReceipts' },
  'gaming-orders': { title: 'Recargas Gaming', subtitle: 'Revisa los pagos y registra las recargas entregadas', column: 'Recarga', icon: Gamepad2, badgeKey: 'supportGaming' },
  subscriptions: { title: 'Suscripciones', subtitle: 'Gestiona accesos y reposiciones', column: 'Servicio', icon: CalendarClock },
  customers: { title: 'Gestión de Clientes', subtitle: 'Encuentra clientes y actualiza sus datos de contacto', column: 'Cliente', icon: Users },
} as const;

export type SupportSection = keyof typeof supportPages;

export function isSupportSection(value: string): value is SupportSection {
  return Object.prototype.hasOwnProperty.call(supportPages, value);
}

function destination(key: SupportSection, shortTitle?: string): SidebarNavItem {
  const page = supportPages[key];
  return {
    url: '/admin-access/' + key,
    title: shortTitle ?? page.title,
    icon: page.icon,
    ...('badgeKey' in page && { badgeKey: page.badgeKey, badgeRequiresAction: true }),
  };
}

export const supportSidebarSections = [
  { label: 'Atención inmediata', items: [destination('overview'), destination('orders'), destination('receipts'), destination('gaming-orders')] },
  { label: 'Gestión operativa', items: [destination('subscriptions'), destination('customers')] },
];
export const supportBottomDestinations = [
  destination('overview'), destination('orders', 'Pedidos'), destination('receipts'), destination('gaming-orders', 'Gaming'),
];

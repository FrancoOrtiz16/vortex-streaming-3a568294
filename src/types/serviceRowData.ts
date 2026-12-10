/**
 * Forma de una fila de suscripción tal como la consume el panel admin
 * (AdminSubscriptionsNew, UserSubscriptionGroupComponent, EditSubscriptionModal,
 * TransferSubscriptionModal) y los cálculos de costo/ganancia
 * (subscriptionCostUtils.ts). Vivía antes como export nombrado de
 * ServiceRow.tsx — un componente que ya no se renderiza en ningún lado
 * (el flujo actual usa UserSubscriptionGroupComponent), pero cuyo tipo sí
 * se seguía importando en ~7 archivos. Se extrae acá para poder borrar ese
 * componente muerto sin arrastrar el tipo con él.
 */
export interface ServiceRowData {
  id: string;
  user_id: string;
  service_name: string;
  status: string | null;
  next_renewal: string | null;
  last_renewal: string | null;
  /** Marca que deja renewExistingSubscription: esta fila pendiente es una
   * RENOVACIÓN de una suscripción ya existente, no una compra nueva. Al
   * aprobarla se suman los días del plan sobre la fecha de vencimiento
   * vigente (los días que al cliente aún le quedaban). */
  renewal_requested_at?: string | null;
  credential_email: string | null;
  credential_password: string | null;
  has_credential_password?: boolean;
  is_combo?: boolean;
  combo_access_count?: number;
  requested_email?: string | null;
  profile_name: string | null;
  profile_pin: string | null;
  profile_display_name?: string | null;
  profile_email?: string | null;
  subscription_code?: string | null;
  receipt_url?: string | null;
  phone?: string | null;
  profile_phone?: string | null;
  /** Teléfono real del cliente que compró ESTA suscripción puntual —
   * distinto de `phone`/`profile_phone` de arriba, que son los de la
   * CUENTA (necesario para cuentas genéricas usadas con clientes sin
   * registro propio, ver UserSubscriptionGroupComponent.tsx). */
  client_phone?: string | null;
  service_id?: string | null;
  profit?: number | null;
  profit_is_estimated?: boolean;
  profit_revenue_pending?: boolean;
  custom_price?: number | null;
  /** Prueba gratuita creada manualmente desde el admin: no cuenta como
   * venta en los dashboards de ventas/ranking mientras sea true. Se limpia
   * al aprobar el pago de una renovación (ver approvePayment en
   * orderService.ts). */
  is_trial?: boolean | null;
  discount_percentage?: number | null;
  promo_code_id?: string | null;
  client_label: string;
  order_id?: string | null;
}

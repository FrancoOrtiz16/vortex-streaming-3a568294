/**
 * Regla única de "¿a qué teléfono le escribimos por WhatsApp?".
 *
 * Antes cada pantalla del panel priorizaba `subscriptions.client_phone`
 * (el teléfono que carga quien creó la suscripción) por sobre el teléfono
 * de la cuenta dueña. Eso está bien SOLO para la cuenta especializada que
 * carga clientes sin registro propio: para un reseller, `client_phone` es
 * el teléfono de SU cliente final, así que escribirle ahí significa que el
 * panel le escribe al cliente del reseller en vez de al reseller.
 *
 * Regla:
 *  - Cuenta especializada (CLIENT_PHONE_OWNER_EMAIL): client_phone primero.
 *  - Reseller: siempre el teléfono de su propia cuenta.
 *  - Cliente normal: su teléfono de cuenta y, si no tiene, client_phone
 *    (que en ese caso es el suyo, cargado en el checkout).
 */
export const CLIENT_PHONE_OWNER_EMAIL = 'fg25012005@gmail.com';

export function usesSubscriptionContact(ownerEmail?: string | null): boolean {
  return (ownerEmail ?? '').trim().toLowerCase() === CLIENT_PHONE_OWNER_EMAIL;
}

export interface MessagingPhoneInput {
  /** Email de la cuenta dueña de la suscripción (profiles.email). */
  ownerEmail?: string | null;
  /** La cuenta dueña tiene rol reseller. */
  ownerIsReseller?: boolean;
  /** subscriptions.client_phone */
  clientPhone?: string | null;
  /** profiles.phone ?? profiles.profile_phone */
  accountPhone?: string | null;
}

const clean = (value?: string | null) => (value ?? '').trim() || null;

export function pickMessagingPhone({
  ownerEmail,
  ownerIsReseller,
  clientPhone,
  accountPhone,
}: MessagingPhoneInput): string | null {
  const client = clean(clientPhone);
  const account = clean(accountPhone);

  if (usesSubscriptionContact(ownerEmail)) {
    return client || account;
  }
  if (ownerIsReseller) {
    return account;
  }
  return account || client;
}

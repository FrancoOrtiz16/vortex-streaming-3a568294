import { formatDate, formatDateLong, type ComboCredentialItem, type ResellerSubscription } from './resellerUtils';
import { resolveServiceTerms } from '@/lib/serviceTerms';

export type ResellerMessageTemplateType =
  | 'send_credentials'
  | 'notify_renewal'
  | 'notify_renewal_approved'
  | 'price_catalog'
  | 'gaming_price_catalog';

export const TEMPLATE_TYPES: ResellerMessageTemplateType[] = [
  'send_credentials',
  'notify_renewal',
  'notify_renewal_approved',
  'price_catalog',
  'gaming_price_catalog',
];

/** Mensajes por suscripción, mostrados desde el botón "Mensajes" del dashboard. */
export const CLIENT_MESSAGE_TEMPLATE_TYPES: ResellerMessageTemplateType[] = [
  'send_credentials',
  'notify_renewal',
  'notify_renewal_approved',
];

/** Mensaje de catálogo, mostrado desde "Editar mensaje" en la comparativa de precios. */
export const PRICE_CATALOG_TEMPLATE_TYPES: ResellerMessageTemplateType[] = ['price_catalog'];

/** Mensaje de catálogo gaming, mostrado desde "Editar mensaje" en la comparativa de precios gaming. */
export const GAMING_PRICE_CATALOG_TEMPLATE_TYPES: ResellerMessageTemplateType[] = ['gaming_price_catalog'];

export const TEMPLATE_LABELS: Record<ResellerMessageTemplateType, string> = {
  send_credentials: 'Enviar credenciales',
  notify_renewal: 'Notificar renovación',
  notify_renewal_approved: 'Renovación aprobada',
  price_catalog: 'Catálogo de precios',
  gaming_price_catalog: 'Catálogo de precios gaming',
};

export const TEMPLATE_DESCRIPTIONS: Record<ResellerMessageTemplateType, string> = {
  send_credentials: 'Se envía cuando le compartes al cliente el correo y la contraseña de su servicio.',
  notify_renewal: 'Recordatorio para avisarle al cliente que su servicio está por vencer.',
  notify_renewal_approved: 'Aviso de que su renovación ya fue aprobada, con la nueva fecha de vencimiento.',
  price_catalog: 'Mensaje que copias y envías a tus clientes con tu lista de precios actual.',
  gaming_price_catalog: 'Mensaje que copias y envías a tus clientes con tu lista de precios de recargas gaming.',
};

/** Tokens disponibles para usar dentro de cada tipo de plantilla. */
export const TEMPLATE_PLACEHOLDERS_BY_TYPE: Record<ResellerMessageTemplateType, { token: string; description: string }[]> = {
  send_credentials: [
    { token: '{{cliente}}', description: 'Nombre del cliente/perfil' },
    { token: '{{servicio}}', description: 'Nombre del servicio o combo' },
    { token: '{{correo}}', description: 'Correo de acceso' },
    { token: '{{contrasena}}', description: 'Contraseña de acceso' },
    { token: '{{perfil}}', description: 'Nombre del perfil' },
    { token: '{{pin}}', description: 'PIN del perfil' },
    { token: '{{duracion}}', description: 'Duración del plan (ej. 1 Mes)' },
    { token: '{{fecha_renovacion}}', description: 'Fecha de vencimiento (corta)' },
    { token: '{{fecha_renovacion_larga}}', description: 'Fecha de vencimiento (larga)' },
    { token: '{{vencimiento_texto}}', description: 'Ej. "vence hoy" / "vence en 3 días"' },
    { token: '{{terminos}}', description: 'Términos y condiciones de ese servicio (los configura Vortex por servicio)' },
  ],
  notify_renewal: [
    { token: '{{cliente}}', description: 'Nombre del cliente/perfil' },
    { token: '{{servicio}}', description: 'Nombre del servicio o combo' },
    { token: '{{correo}}', description: 'Correo de acceso' },
    { token: '{{perfil}}', description: 'Nombre del perfil' },
    { token: '{{fecha_renovacion}}', description: 'Fecha de vencimiento (corta)' },
    { token: '{{fecha_renovacion_larga}}', description: 'Fecha de vencimiento (larga)' },
    { token: '{{vencimiento_texto}}', description: 'Ej. "vence hoy" / "vence en 3 días"' },
  ],
  notify_renewal_approved: [
    { token: '{{cliente}}', description: 'Nombre del cliente/perfil' },
    { token: '{{servicio}}', description: 'Nombre del servicio o combo' },
    { token: '{{correo}}', description: 'Correo de acceso' },
    { token: '{{duracion}}', description: 'Duración del plan (ej. 1 Mes)' },
    { token: '{{fecha_renovacion}}', description: 'Fecha de vencimiento (corta)' },
    { token: '{{fecha_renovacion_larga}}', description: 'Fecha de vencimiento (larga)' },
  ],
  price_catalog: [
    { token: '{{lista_precios}}', description: 'Se reemplaza por tu lista de precios completa, agrupada por categoría' },
    { token: '{{tasa}}', description: 'Tasa del día (Bs. por USD) configurada en el sistema' },
  ],
  gaming_price_catalog: [
    { token: '{{lista_precios}}', description: 'Se reemplaza por tu lista de precios de recargas gaming, agrupada por juego' },
    { token: '{{tasa}}', description: 'Tasa del día (Bs. por USD) configurada en el sistema' },
  ],
};

export const DEFAULT_TEMPLATES: Record<ResellerMessageTemplateType, string> = {
  send_credentials: `_❤️Muchas gracias por su confianza, a continuación les dejaré sus datos; con lo cual podrá ingresar a su PANTALLA   *{{servicio}}*_*❤️
*Correo:* {{correo}}
🥳 *Contraseña:* {{contrasena}}
🌀  _Su pantalla que va a usar se encuentran identificada como:_
👤 Perfil: {{perfil}}
✅ _Pin:_ *{{pin}}*
🕒_Su fecha de renovación será el dia: *{{fecha_renovacion_larga}}*
-----------------------------------------
 _*TÉRMINOS Y CONDICIONES*_
{{terminos}}
      ❤️ _Disfruta en familia_ ❤️
*#No olvides Recomendarnos🙏🏻*`,
  notify_renewal: `✨ ¡Hola {{perfil}}! ✨

💖 Te recordamos con cariño que tu suscripción de *{{servicio}}* {{vencimiento_texto}}.

📧 Correo: {{correo}}
📆 Fecha de expiración: {{fecha_renovacion_larga}}
👤 Perfil: {{perfil}}

¡Pero no te preocupes! La diversión no tiene por qué detenerse. 🥳🎉

No dejes a medias tus series favoritas, renueva y sigue disfrutando. 🎬🍿

¡Muchas gracias por tu preferencia y por ser parte de nuestra familia! 🎀🌈`,
  notify_renewal_approved: `♻️ ¡RENOVACIÓN EXITOSA! ♻️

Hola {{cliente}}, tu renovación se ha procesado correctamente.

📌 DETALLE DEL SERVICIO:
🎥 Servicio: {{servicio}}
📧 Correo: {{correo}}
📅 Tiempo: {{duracion}}
📆 Nueva Exp: {{fecha_renovacion_larga}}

✨ ¡Gracias por tu preferencia!`,
  price_catalog: `🌟 VORTEX STREAMING 🌟
🎬 Tu entretenimiento sin límites ni complicaciones
📺 Pantallas & servicios activos 💯🥳✨

{{lista_precios}}

🔐 Garantía total + atención personalizada ✅
Soy tu proveedor de confianza 👩🏻‍💻💫
👩🏻‍💻 ¡Escríbeme y activa hoy mismo! 💫`,
  gaming_price_catalog: `🎮 VORTEX GAMING 🎮
🕹️ Recargas para tus juegos favoritos
💎 Diamantes, UC y más al mejor precio 💯🔥

{{lista_precios}}

🔐 Entrega rápida + atención personalizada ✅
Soy tu proveedor de confianza 👩🏻‍💻💫
👩🏻‍💻 ¡Escríbeme y recarga hoy mismo! 💫`,
};

export const getDurationLabel = (days?: number | null): string => {
  if (!days) return '—';
  switch (days) {
    case 15:
      return '15 Días';
    case 30:
      return '1 Mes';
    case 90:
      return '3 Meses';
    case 180:
      return '6 Meses';
    case 365:
      return '1 Año';
    default:
      return `${days} Días`;
  }
};

const daysRemainingText = (days: number | null): string => {
  if (days === null) return 'está por vencer';
  if (days < 0) return 'ya venció';
  if (days === 0) return 'vence hoy';
  if (days === 1) return 'vence mañana';
  return `vence en ${days} días`;
};

/** Arma los valores de reemplazo para una suscripción, listos para usar en cualquiera de las 3 plantillas. */
export const buildTemplateContext = (
  sub: ResellerSubscription,
  daysRemaining: number | null,
  overrides?: { email?: string | null; password?: string | null; nextRenewal?: string | null; terms?: string | null },
  /** Si la suscripción es un combo, cada servicio tiene su propia credencial (no hay una sola {{correo}}/{{contrasena}}). */
  comboItems?: ComboCredentialItem[],
): Record<string, string> => {
  const profileName = sub.profile_name || 'Cliente';
  const nextRenewal = overrides?.nextRenewal ?? sub.next_renewal ?? null;
  const items = comboItems ?? [];
  const isCombo = items.length > 0;

  const email = isCombo
    ? items.map((item) => `🔸 ${item.service_name}: ${item.credential_email || 'Sin correo'}`).join('\n')
    : overrides?.email ?? sub.credential_email ?? '-';
  const password = isCombo
    ? items.map((item) => `🔸 ${item.service_name}: ${item.credential_password || 'Sin contraseña'}`).join('\n')
    : overrides?.password ?? sub.credential_password ?? '-';

  return {
    cliente: profileName,
    servicio: sub.service_name || 'servicio',
    correo: email || '-',
    contrasena: password || '-',
    perfil: profileName,
    pin: sub.profile_pin || '-',
    duracion: getDurationLabel(sub.duration_days),
    fecha_renovacion: formatDate(nextRenewal),
    fecha_renovacion_larga: formatDateLong(nextRenewal),
    vencimiento_texto: daysRemainingText(daysRemaining),
    terminos: resolveServiceTerms({ name: sub.service_name, terms: overrides?.terms }),
  };
};

/** Términos por defecto del mensaje de credenciales del reseller (si el
 * servicio no tiene los suyos en Admin → Inventario). */
export const DEFAULT_RESELLER_TERMS =
  ' 🤝🏻  _*Ten en cuenta que estás adquiriendo 1 PANTALLA, Por ende solo la puedes utilizar en 1 DISPOSITIVO en caso de dectectar 2 dispositivos se suspende el servicio perdiendo la garantía*._ ✅';

export const renderMessageTemplate = (template: string, context: Record<string, string>): string =>
  template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => {
    const value = context[key.toLowerCase()];
    return value !== undefined ? value : match;
  });

/** Legacy saved templates must not override inventory conditions with fixed rules. */
export const renderCredentialMessage = (template: string, context: Record<string, string>): string => {
  let current = template.replace(DEFAULT_RESELLER_TERMS, '{{terminos}}');
  current = current.replace(
    /(⚠️[^\n]*REGLAS DE USO:[ \t]*\n)(?:[ \t\u200b]*[•*-][^\n]*(?:\n|$))+/giu,
    '$1{{terminos}}\n',
  );
  if (!/\{\{\s*terminos\s*\}\}/i.test(current)) {
    current += '\n\n📜 Términos y Condiciones:\n{{terminos}}';
  }
  return renderMessageTemplate(current, context);
};

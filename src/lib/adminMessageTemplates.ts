import { supabase } from '@/integrations/supabase/client';

const labels: Record<string, string> = {
  cliente: 'Nombre del cliente', servicio: 'Servicio o combo', correo: 'Correo de acceso',
  contrasena: 'Contraseña', perfil: 'Perfil', pin: 'PIN', correo_anterior: 'Correo anterior',
  detalle_acceso: 'Datos de acceso por servicio', cuentas: 'Correos de las cuentas',
  fecha: 'Fecha de vencimiento', duracion: 'Duración del plan', vencimiento: 'Cuándo vence',
  enlace: 'Enlace de renovación', terminos: 'Términos vigentes del producto',
};

const access = ['correo', 'contrasena', 'perfil', 'pin', 'detalle_acceso'];

export const adminMessageTemplates = {
  credentials: {
    label: 'Nuevas credenciales',
    tokens: ['cliente', 'servicio', 'fecha', ...access, 'terminos'],
    message: '📦 *Información de tu pedido*\n\nHola {{cliente}}, estos son tus accesos de *{{servicio}}*.\n📅 Vencimiento: {{fecha}}\n\n{{detalle_acceso}}\n\n📜 *Términos y condiciones*\n{{terminos}}',
  },
  credential_change: {
    label: 'Cambio de credenciales',
    tokens: ['cliente', 'servicio', 'fecha', ...access, 'correo_anterior'],
    message: '🔐 *Actualización de credenciales*\n\nHola {{cliente}}, actualizamos los datos de acceso de *{{servicio}}*.\n📅 Vencimiento: {{fecha}}\n\n{{detalle_acceso}}',
  },
  renewal_confirmed: {
    label: 'Renovación confirmada',
    tokens: ['cliente', 'servicio', 'fecha', 'duracion', 'correo', 'cuentas'],
    message: '♻️ *¡Renovación exitosa!*\n\nHola {{cliente}}, tu renovación de *{{servicio}}* se ha procesado correctamente.\n📅 Duración: {{duracion}}\n📆 Nuevo vencimiento: {{fecha}}\n{{cuentas}}\n\n¡Gracias por tu preferencia!',
  },
  renewal_reminder: {
    label: 'Recordatorio de renovación',
    tokens: ['cliente', 'servicio', 'fecha', 'vencimiento', 'correo', 'cuentas', 'enlace'],
    message: '⏳ *Recordatorio de renovación*\n\nHola {{cliente}}, tu servicio *{{servicio}}* {{vencimiento}}.\n{{cuentas}}\n\n💳 Renueva aquí: {{enlace}}',
  },
  expired: {
    label: 'Servicio vencido',
    tokens: ['cliente', 'servicio', 'fecha', 'correo', 'cuentas'],
    message: '⏰ *Servicio vencido*\n\nHola {{cliente}}, tu servicio *{{servicio}}* venció.\n{{cuentas}}\n\nSi quieres renovar, contacta con tu proveedor.',
  },
  cancelled: {
    label: 'Servicio cancelado',
    tokens: ['cliente', 'servicio', 'fecha', 'correo', 'cuentas'],
    message: '🚫 *Servicio cancelado*\n\nHola {{cliente}}, tu servicio *{{servicio}}* se ha cancelado.\n{{cuentas}}',
  },
} satisfies Record<string, { label: string; tokens: string[]; message: string }>;

export type AdminMessageType = keyof typeof adminMessageTemplates;
export const adminMessageTypes = Object.keys(adminMessageTemplates) as AdminMessageType[];
export const adminMessageKey = (type: AdminMessageType) => `admin_message_${type}`;
export const adminMessageTokens = (type: AdminMessageType) =>
  adminMessageTemplates[type].tokens.map((key) => ({ token: `{{${key}}}`, label: labels[key] }));

const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/gi;

export function validateAdminMessage(type: AdminMessageType, template: string): string | null {
  if (!template.trim() || template.length > 3000) return 'Escribe un mensaje de hasta 3000 caracteres.';
  const { tokens } = adminMessageTemplates[type];
  for (const [, token] of template.matchAll(TOKEN)) {
    if (!tokens.includes(token.toLowerCase())) return `La variable {{${token}}} no está disponible en este mensaje.`;
  }
  if (type === 'credential_change') {
    const normalized = template.normalize('NFD').replace(/\p{Diacritic}/gu, '');
    if (/terminos\s*(?:y|&)\s*condiciones|reglas\s+de\s+uso/i.test(normalized)) {
      return 'Quita el bloque de términos y condiciones de este mensaje.';
    }
  }
  return null;
}

export function renderAdminMessage(type: AdminMessageType, custom: string | null | undefined, values: Record<string, string>) {
  const definition = adminMessageTemplates[type];
  let template = custom && !validateAdminMessage(type, custom) ? custom.trim() : definition.message;
  if (values.combo_access === 'true') {
    if ((type === 'credentials' || type === 'credential_change') && values.detalle_acceso
      && !/\{\{\s*detalle_acceso\s*\}\}/i.test(template)) {
      template += '\n\n{{detalle_acceso}}';
    }
    if (definition.tokens.includes('cuentas') && values.cuentas && !/\{\{\s*(cuentas|correo)\s*\}\}/i.test(template)) {
      template += '\n\n{{cuentas}}';
    }
  }
  if (type === 'credentials' && !/\{\{\s*terminos\s*\}\}/i.test(template)) {
    template += '\n\n📜 *Términos y condiciones*\n{{terminos}}';
  }
  return template.replace(TOKEN, (_, token: string) => {
    const key = token.toLowerCase();
    return definition.tokens.includes(key) ? values[key] ?? '' : '';
  }).trim();
}

export async function fetchAdminMessage(type: AdminMessageType, values: Record<string, string>) {
  const { data, error } = await supabase.from('app_settings').select('value')
    .eq('key', adminMessageKey(type)).maybeSingle();
  if (error) throw error;
  return renderAdminMessage(type, data?.value, values);
}

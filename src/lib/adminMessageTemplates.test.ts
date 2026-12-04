import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { renderAdminMessage, validateAdminMessage } from './adminMessageTemplates';

describe('admin WhatsApp templates', () => {
  it('uses the saved template and only renders fields allowed for that message', () => {
    const message = renderAdminMessage('renewal_confirmed', 'Hola {{cliente}}. Vence {{ fecha }}.', {
      cliente: 'Ana', fecha: '4 de enero',
    });
    expect(message).toBe('Hola Ana. Vence 4 de enero.');
  });

  it('includes the current terms when delivering new credentials with a custom template', () => {
    const message = renderAdminMessage('credentials', 'Tu acceso es {{correo}}.', {
      correo: 'buyer@example.test', terminos: 'Condiciones del producto en Inventario.',
    });
    expect(message).toContain('buyer@example.test');
    expect(message).toContain('Condiciones del producto en Inventario.');
  });

  it('rejects terms tokens and terms sections in credential updates', () => {
    const terms = 'Condiciones del producto en Inventario.';
    const values = { cliente: 'Ana', servicio: 'Servicio', detalle_acceso: 'Contraseña nueva', terminos: terms };
    for (const template of ['Actualización {{terminos}}', 'Actualización\nTÉRMINOS Y CONDICIONES\n' + terms, '⚠️ REGLAS DE USO:\n' + terms]) {
      expect(validateAdminMessage('credential_change', template)).not.toBeNull();
      const rendered = renderAdminMessage('credential_change', template, values);
      expect(rendered).not.toContain(terms);
      expect(rendered).toContain('Contraseña nueva');
    }
    expect(renderAdminMessage('credential_change', '{{detalle_acceso}}', values)).toBe('Contraseña nueva');
  });
});

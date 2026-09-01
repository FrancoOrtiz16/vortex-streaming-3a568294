import { describe, expect, it } from 'vitest';
import {
  getProviderAccountResyncConfirmMessage,
  getProviderAccountResyncFeedbackMessage,
} from './providerAccounts.utils';

describe('provider account resync helpers', () => {
  it('builds the confirmation prompt with service and email', () => {
    expect(getProviderAccountResyncConfirmMessage('Netflix', 'admin@example.com')).toBe(
      '¿Repartir la contraseña actual de Netflix a todas las suscripciones con el correo admin@example.com?'
    );
  });

  it('returns a success message for affected subscriptions and an error message for zero matches', () => {
    expect(getProviderAccountResyncFeedbackMessage(3)).toBe(
      'Contraseña repartida a 3 suscripciones (incluye servicios dentro de combos).'
    );
    expect(getProviderAccountResyncFeedbackMessage(0)).toBe(
      '0 suscripciones coincidieron con esta cuenta. Verifica que estén vinculadas a esta cuenta de proveedor.'
    );
  });
});

export const getProviderAccountResyncConfirmMessage = (serviceName: string, email: string) =>
  `¿Repartir la contraseña actual de ${serviceName} a todas las suscripciones con el correo ${email}?`;

export const getProviderAccountResyncFeedbackMessage = (affectedCount: number) => {
  if (affectedCount > 0) {
    return `Contraseña repartida a ${affectedCount} suscripciones (incluye servicios dentro de combos).`;
  }

  return '0 suscripciones coincidieron con esta cuenta. Verifica que estén vinculadas a esta cuenta de proveedor.';
};

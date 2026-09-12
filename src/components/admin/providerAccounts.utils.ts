export const getProviderAccountResyncConfirmMessage = (serviceName: string, email: string) =>
  `¿Repartir el correo y la contraseña actuales de ${serviceName} (${email}) a todas las suscripciones vinculadas a esta cuenta?`;

export const getProviderAccountResyncFeedbackMessage = (affectedCount: number) => {
  if (affectedCount > 0) {
    return `Correo y contraseña repartidos a ${affectedCount} suscripciones (incluye servicios dentro de combos).`;
  }

  return '0 suscripciones coincidieron con esta cuenta. Verifica que estén vinculadas a esta cuenta de proveedor.';
};

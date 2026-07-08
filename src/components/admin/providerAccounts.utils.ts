export const getProviderAccountResyncConfirmMessage = (serviceName: string, email: string) =>
  `¿Repartir la contraseña actual de ${serviceName} a todas las suscripciones con el correo ${email}?`;

export const getProviderAccountResyncFeedbackMessage = (affectedCount: number) => {
  if (affectedCount > 0) {
    return `Contraseña repartida a ${affectedCount} suscripciones.`;
  }

  return '0 suscripciones coincidieron con este correo. Verifica que el correo esté escrito exactamente igual en las suscripciones vinculadas.';
};

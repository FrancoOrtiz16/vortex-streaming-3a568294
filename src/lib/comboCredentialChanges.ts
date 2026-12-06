export interface ComboAccess {
  id: string;
  service_name: string;
  credential_email: string;
  credential_password: string;
  profile_name: string;
  profile_pin: string;
}

export function getEditedComboAccesses(current: ComboAccess[], saved: ComboAccess[], editedIds: ReadonlySet<string>) {
  const savedById = new Map(saved.map((item) => [item.id, item]));
  return current.filter((item) => {
    const before = savedById.get(item.id);
    return editedIds.has(item.id) && before && (
      item.credential_email.trim() !== before.credential_email.trim() ||
      item.credential_password !== before.credential_password ||
      item.profile_name.trim() !== before.profile_name.trim() ||
      item.profile_pin.trim() !== before.profile_pin.trim()
    );
  });
}

export function getLatestSavedComboAccesses(saved: ComboAccess[], changedAtById: Record<string, string | null>) {
  // PostgREST devuelve timestamps en la misma zona. Conserva los microsegundos
  // para distinguir dos cambios guardados dentro del mismo milisegundo.
  const latest = saved.map((item) => changedAtById[item.id])
    .filter((timestamp): timestamp is string => Boolean(timestamp)).sort().pop();
  return latest ? saved.filter((item) => changedAtById[item.id] === latest) : [];
}

export function formatAccessDetails(email: string, password: string, profile: string, pin: string) {
  return `📧 Correo: ${email}\n🔑 Contraseña: ${password}\n👤 Perfil: ${profile}\n🔢 PIN: ${pin}`;
}

export function getComboChangeMessageValues(items: ComboAccess[]) {
  const valuesByService = (field: 'credential_email' | 'credential_password' | 'profile_name' | 'profile_pin') => {
    const value = (item: ComboAccess) => item[field] || '—';
    return items.length === 1 ? value(items[0]) : items.map((item) => `${item.service_name}: ${value(item)}`).join('\n');
  };

  return {
    servicio: items.map((item) => item.service_name).join(', '),
    correo: valuesByService('credential_email'),
    contrasena: valuesByService('credential_password'),
    perfil: valuesByService('profile_name'),
    pin: valuesByService('profile_pin'),
    detalle_acceso: items.map((item) => `▶️ ${item.service_name}\n${formatAccessDetails(
      item.credential_email || '—', item.credential_password || '—', item.profile_name || '—', item.profile_pin || '—',
    )}`).join('\n\n'),
  };
}

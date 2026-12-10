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

export function formatComboAccounts(items: Pick<ComboAccess, 'service_name' | 'credential_email'>[]) {
  return items.map((item) => `${item.service_name}: ${item.credential_email.trim() || 'Correo pendiente'}`);
}

export function getComboAccessMessageValues(items: ComboAccess[]) {
  const valuesByService = (field: 'credential_email' | 'credential_password' | 'profile_name' | 'profile_pin') => {
    const value = (item: ComboAccess) => item[field] || '—';
    return items.length === 1 ? value(items[0]) : items.map((item) => `${item.service_name}: ${value(item)}`).join('\n');
  };
  const accounts = formatComboAccounts(items);
  return {
    combo_access: 'true',
    correo: accounts.join('\n'),
    cuentas: accounts.map((account) => `📧 ${account}`).join('\n'),
    contrasena: valuesByService('credential_password'),
    perfil: valuesByService('profile_name'),
    pin: valuesByService('profile_pin'),
    detalle_acceso: items.map((item, index) => {
      const heading = items.length > 2 ? `▶️ *${index + 1}. ${item.service_name}*` : `▶️ ${item.service_name}`;
      return `${heading}\n${formatAccessDetails(item.credential_email || '—', item.credential_password || '—', item.profile_name || '—', item.profile_pin || '—')}`;
    }).join('\n\n'),
  };
}

export function getComboChangeMessageValues(items: ComboAccess[]) {
  const values = getComboAccessMessageValues(items);
  return {
    ...values,
    combo_access: items.length > 1 ? values.combo_access : '',
    correo: items.length === 1 ? items[0].credential_email || '—' : values.correo,
    servicio: items.map((item) => item.service_name).join(', '),
  };
}

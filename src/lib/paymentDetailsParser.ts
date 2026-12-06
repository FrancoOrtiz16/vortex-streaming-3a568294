export interface PaymentDetail {
  label: string;
  value: string;
}

/** Only explicit HTTPS payment links may become checkout navigation. */
export function getPaymentDetailLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Parsea `account_info` (texto libre, una línea o dato por coma/salto de
 * línea) y separa los datos conocidos (cédula, teléfono, banco, etc.) en
 * filas individuales — usado tanto para mostrarlos copiables en el checkout
 * como para precargar el formulario de admin al editar un método existente.
 */
export function parsePaymentDetails(accountInfo: string): PaymentDetail[] {
  const rawFields = accountInfo
    .split(accountInfo.includes('\n') ? /\n/ : /,/) // conserva comas dentro de direcciones multilínea
    .map((field) => field.trim())
    .filter(Boolean);

  const patterns = {
    phone: /^(?:\+?\d{1,3}[-.\s]?)?\d{7,14}$/,
    cedula: /^[VE]\.?\s?\d{1,3}\.?\d{1,3}\.\d{3,4}$/i,
    account: /^\d{10,20}$/,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  };

  const normalized: Record<string, PaymentDetail | undefined> = {};
  const generic: PaymentDetail[] = [];

  rawFields.forEach((field) => {
    const normalizedField = field.replace(/\s+/g, ' ').trim();
    if (!normalizedField) return;

    const [keyRaw, ...rest] = normalizedField.split(':');
    const labelCandidate = keyRaw.trim();
    const valueCandidate = rest.length > 0 ? rest.join(':').trim() : normalizedField;
    const lower = normalizedField.toLowerCase();

    // Labels that contain "bank" or "account" but are not the bank name
    // or account number must remain separate, including both addresses.
    if (rest.length > 0 && /^(direcci[oó]n\b|address\b|tipo de cuenta$|account type$|moneda\b|currency$|routing\b)/i.test(labelCandidate)) {
      generic.push({ label: labelCandidate, value: valueCandidate });
      return;
    }

    const trySet = (key: string, label: string, value: string) => {
      if (!normalized[key]) {
        normalized[key] = {
          label,
          value: value.trim(),
        };
      }
    };

    if (/\b(cedula|cédula|rif|identidad)\b/i.test(lower)) {
      trySet('cedula', 'Cédula', valueCandidate || labelCandidate);
      return;
    }

    if (/\b(teléfono|telefono|phone|whatsapp|celular|movil)\b/i.test(lower)) {
      trySet('phone', 'Teléfono', valueCandidate || labelCandidate);
      return;
    }

    if (/\b(banco|bank)\b/i.test(lower)) {
      trySet('bank', 'Banco', valueCandidate || labelCandidate);
      return;
    }

    if (/\b(titular|nombre|propietario)\b/i.test(lower)) {
      trySet('holder', 'Titular', valueCandidate || labelCandidate);
      return;
    }

    if (/\b(correo|email|mail)\b/i.test(lower)) {
      trySet('email', 'Correo', valueCandidate || labelCandidate);
      return;
    }

    if (/\b(cuenta|numero de cuenta|número de cuenta|account)\b/i.test(lower)) {
      trySet('account', 'Número de Cuenta', valueCandidate || labelCandidate);
      return;
    }

    // El formato de un email es inconfundible, así que se detecta siempre.
    // Cédula/Teléfono/Cuenta son solo números y sí pueden confundirse con
    // valores sueltos como "Pay ID" o "Usuario", por eso solo se adivinan
    // por forma cuando no vienen con un "Label: valor" explícito.
    if (patterns.email.test(valueCandidate) && !normalized.email) {
      trySet('email', 'Email', valueCandidate);
      return;
    }

    if (rest.length === 0) {
      if (patterns.cedula.test(valueCandidate) && !normalized.cedula) {
        trySet('cedula', 'Cédula', valueCandidate);
        return;
      }

      if (patterns.phone.test(valueCandidate) && !normalized.phone) {
        trySet('phone', 'Teléfono', valueCandidate);
        return;
      }

      if (patterns.account.test(valueCandidate) && !normalized.account) {
        trySet('account', 'Número de Cuenta', valueCandidate);
        return;
      }
    }

    generic.push({
      label: labelCandidate === valueCandidate ? 'Detalle' : labelCandidate,
      value: valueCandidate,
    });
  });

  const orderedKeys = ['phone', 'cedula', 'bank', 'email', 'holder', 'account'];
  const details: PaymentDetail[] = orderedKeys
    .map((key) => normalized[key])
    .filter(Boolean) as PaymentDetail[];

  return [...details, ...generic];
}

export interface StructuredPaymentFields {
  phone?: string;
  cedula?: string;
  bank?: string;
  email?: string;
  holder?: string;
  account?: string;
  extra?: string;
}

const FIELD_LABELS: Record<Exclude<keyof StructuredPaymentFields, 'extra'>, string> = {
  phone: 'Teléfono',
  cedula: 'Cédula',
  bank: 'Banco',
  email: 'Correo',
  holder: 'Titular',
  account: 'Número de Cuenta',
};

const FIELD_ORDER: Exclude<keyof StructuredPaymentFields, 'extra'>[] = [
  'phone', 'cedula', 'bank', 'email', 'holder', 'account',
];

// Arma el account_info final ("Label: valor" por línea) a partir de los
// campos separados del formulario de admin.
export function serializePaymentDetails(fields: StructuredPaymentFields): string {
  const lines: string[] = [];
  FIELD_ORDER.forEach((key) => {
    const value = fields[key]?.trim();
    if (value) lines.push(`${FIELD_LABELS[key]}: ${value}`);
  });
  const extra = fields.extra?.trim();
  if (extra) lines.push(extra);
  return lines.join('\n');
}

const LABEL_TO_FIELD: Record<string, Exclude<keyof StructuredPaymentFields, 'extra'>> = {
  'Teléfono': 'phone',
  'Cédula': 'cedula',
  'Banco': 'bank',
  'Correo': 'email',
  'Email': 'email',
  'Titular': 'holder',
  'Número de Cuenta': 'account',
};

// Inverso de serializePaymentDetails: reconstruye los campos separados a
// partir de un account_info existente, para precargar el formulario al
// editar un método ya guardado. Lo que no matchea ningún campo conocido cae
// en "extra" (texto libre), sin perder datos.
export function deserializePaymentDetails(accountInfo: string): StructuredPaymentFields {
  if (!accountInfo?.trim()) return {};

  const details = parsePaymentDetails(accountInfo);
  const result: StructuredPaymentFields = {};
  const extraLines: string[] = [];

  details.forEach((detail) => {
    const field = LABEL_TO_FIELD[detail.label];
    if (field && !result[field]) {
      result[field] = detail.value;
    } else {
      extraLines.push(detail.label === 'Detalle' ? detail.value : `${detail.label}: ${detail.value}`);
    }
  });

  if (extraLines.length > 0) result.extra = extraLines.join('\n');
  return result;
}

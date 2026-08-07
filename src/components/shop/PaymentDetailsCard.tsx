import { Copy, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface PaymentDetail {
  label: string;
  value: string;
  icon?: string;
}

interface PaymentDetailsCardProps {
  methodName: string;
  methodType: string;
  accountInfo: string;
  instructions?: string | null;
  onCopy?: (value: string) => void;
  onChangeMethod?: () => void;
}

/**
 * Parsea el account_info y extrae los detalles de Pago Móvil en filas separadas.
 * Prioriza Cédula, Teléfono y Banco, pero conserva otros datos si existen.
 */
function parsePaymentDetails(accountInfo: string): PaymentDetail[] {
  const rawFields = accountInfo
    .split(/\n|,/) // soporta líneas y comas como separadores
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
const PaymentDetailsCard = ({
  methodName,
  methodType,
  accountInfo,
  instructions,
  onCopy,
  onChangeMethod,
}: PaymentDetailsCardProps) => {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const details = parsePaymentDetails(accountInfo);

  const handleCopy = (value: string, index: number) => {
    navigator.clipboard.writeText(value);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
    toast.success('¡Copiado!');
    onCopy?.(value);
  };

  return (
    <div className="space-y-2">
      {/* Header con nombre del método */}
      <div className="rounded-xl border border-border bg-secondary/30 p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-sm font-bold shrink-0">
            {methodName.charAt(0)}
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm text-foreground truncate">
              {methodName}
            </h3>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mt-0.5 truncate">
              {methodType}
            </p>
          </div>
        </div>
        {onChangeMethod && (
          <button
            type="button"
            onClick={onChangeMethod}
            className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground border border-border rounded-lg px-2.5 py-1.5 transition-colors"
          >
            ← Cambiar
          </button>
        )}
      </div>

      {/* Detalles estructurados */}
      <div className="space-y-1.5">
        {details.map((detail, idx) => (
          <div
            key={`${detail.label}-${detail.value}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 p-3"
          >
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-0.5 truncate">
                {detail.label}
              </p>
              <p className="text-sm font-semibold text-foreground break-all leading-tight">
                {detail.value}
              </p>
            </div>

            <button
              onClick={() => handleCopy(detail.value, idx)}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {copiedIndex === idx ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              Copiar
            </button>
          </div>
        ))}
      </div>

      {/* Instrucciones adicionales (si existen) */}
      {instructions && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-[10px] font-medium text-amber-200 uppercase tracking-widest mb-0.5">
            Instrucciones
          </p>
          <p className="text-xs text-foreground/90 leading-snug break-words">
            {instructions}
          </p>
        </div>
      )}
    </div>
  );
};

export default PaymentDetailsCard;

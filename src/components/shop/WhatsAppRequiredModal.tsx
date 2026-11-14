import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from '@/components/ui/dialog';
import { saveProfileWhatsAppPhone, validateWhatsAppDigits, sanitizePhoneDigitsInput, COUNTRY_CODES } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';

interface WhatsAppRequiredModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (phone: string) => void;
}

// Bloquea la confirmación de una compra hasta que el usuario cargue su
// WhatsApp — variante enfocada solo en el teléfono (sin pedir nombre) del
// aviso de onboarding que ya existe en el catálogo. No usa el Dialog de
// Radix a propósito (no se cierra tocando afuera ni tiene X), pero copia el
// mismo marco visual (hoja inferior en celular, ventana centrada en PC).
const FIELD_CLASS =
  "h-11 rounded-[12px] border border-[#283042] bg-white/[0.03] text-[14px] text-white placeholder:text-[#647086] transition-colors focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15";

export function WhatsAppRequiredModal({ open, onOpenChange, onSaved }: WhatsAppRequiredModalProps) {
  const { user } = useAuth();
  const [phoneCountryCode, setPhoneCountryCode] = useState('+58');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async () => {
    const cleanedDigits = sanitizePhoneDigitsInput(phoneDigits, phoneCountryCode);
    setPhoneError('');

    const validationError = validateWhatsAppDigits(cleanedDigits);
    if (validationError) {
      setPhoneError(validationError);
      return;
    }
    if (!user?.id) {
      setPhoneError('No se pudo validar tu sesión.');
      return;
    }

    const fullPhone = `${phoneCountryCode}${cleanedDigits}`;

    setSaving(true);
    try {
      const { error } = await saveProfileWhatsAppPhone(user.id, fullPhone);
      if (error) throw error;
      onSaved(fullPhone);
      onOpenChange(false);
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : 'No se pudo guardar el número.';
      setPhoneError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className={cn(DIALOG_OVERLAY_CLASS, 'animate-in fade-in-0')} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whatsapp-required-title"
        aria-describedby="whatsapp-required-desc"
        className={cn(
          DIALOG_CONTENT_CLASS,
          'animate-in fade-in-0 slide-in-from-bottom sm:max-w-md sm:slide-in-from-bottom-4 sm:zoom-in-[0.97]',
        )}
      >
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-300">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 id="whatsapp-required-title" className="font-display text-[19px] font-bold leading-tight tracking-tight text-white">
              Te falta añadir tu WhatsApp
            </h2>
            <p id="whatsapp-required-desc" className="text-[13.5px] leading-relaxed text-[#98a1b3]">
              Necesitamos tu número para confirmar esta compra y darte soporte.
            </p>
          </div>
        </div>

        <div className="min-w-0">
          <label htmlFor="whatsapp-required-phone" className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">
            Número de WhatsApp
          </label>
          <div className="flex min-w-0 gap-2">
            <select
              value={phoneCountryCode}
              onChange={(e) => {
                const newCode = e.target.value;
                setPhoneCountryCode(newCode);
                setPhoneDigits((prev) => sanitizePhoneDigitsInput(prev, newCode));
              }}
              aria-label="Prefijo del país"
              className={`${FIELD_CLASS} w-[104px] shrink-0 px-2.5 [&>option]:bg-[#0f131b]`}
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.code}
                </option>
              ))}
            </select>
            <input
              id="whatsapp-required-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              value={phoneDigits}
              onChange={(e) => setPhoneDigits(sanitizePhoneDigitsInput(e.target.value, phoneCountryCode))}
              placeholder="4121234567"
              className={`${FIELD_CLASS} min-w-0 flex-1 px-3.5 tabular-nums`}
            />
          </div>
          {phoneError && <p className="mt-1.5 text-xs text-red-400">{phoneError}</p>}
        </div>

        <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#2563eb] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#1d4ed8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#2563eb]"
          >
            {saving ? 'Guardando...' : 'Guardar y continuar'}
          </button>
        </div>
      </div>
    </>
  );
}

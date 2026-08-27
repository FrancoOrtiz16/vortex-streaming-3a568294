import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { saveProfileWhatsAppPhone, COUNTRY_CODES } from '@/lib/profilePhone';
import { useAuth } from '@/hooks/useAuth';

interface WhatsAppRequiredModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (phone: string) => void;
}

// Bloquea la confirmación de una compra hasta que el usuario cargue su
// WhatsApp — variante enfocada solo en el teléfono (sin pedir nombre) del
// aviso de onboarding que ya existe en el catálogo.
export function WhatsAppRequiredModal({ open, onOpenChange, onSaved }: WhatsAppRequiredModalProps) {
  const { user } = useAuth();
  const [phoneCountryCode, setPhoneCountryCode] = useState('+58');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async () => {
    const cleanedDigits = phoneDigits.replace(/\D/g, '');
    setPhoneError('');

    if (!cleanedDigits) {
      setPhoneError('Ingresa tu número de WhatsApp.');
      return;
    }
    if (cleanedDigits.length < 7) {
      setPhoneError('Ingresa un número válido.');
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
      <div className="max-w-md w-full glass neon-border rounded-2xl p-6 sm:p-7 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-neon/10 border border-neon/30">
          <MessageCircle className="w-5 h-5 text-neon" />
        </div>
        <h3 className="font-display text-lg font-bold mb-2">
          Te falta añadir tu <span className="neon-text">WhatsApp</span>
        </h3>
        <p className="text-sm text-muted-foreground mb-5">
          Necesitamos tu número para poder confirmar esta compra y darte soporte.
        </p>
        <div className="text-left">
          <label className="text-xs text-muted-foreground mb-1.5 block">Número de WhatsApp</label>
          <div className="flex gap-2">
            <select
              value={phoneCountryCode}
              onChange={(e) => setPhoneCountryCode(e.target.value)}
              aria-label="Prefijo del país"
              className="w-[104px] shrink-0 px-2 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.code}
                </option>
              ))}
            </select>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              value={phoneDigits}
              onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, ''))}
              placeholder="4121234567"
              className="w-full px-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
            />
          </div>
          {phoneError && <p className="mt-1 text-xs text-red-400">{phoneError}</p>}
        </div>
        <div className="flex gap-3 justify-center mt-5">
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-neon text-white font-semibold shadow-[var(--glow-neon-border)] hover:brightness-110 transition disabled:opacity-50 disabled:hover:brightness-100"
          >
            {saving ? 'Guardando...' : 'Guardar y continuar'}
          </button>
          <button
            onClick={() => onOpenChange(false)}
            className="px-5 py-2.5 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/70 transition"
          >
            Ahora no
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { X, Gift } from 'lucide-react';

interface DeliverGiftCardModalProps {
  isOpen: boolean;
  productLabel: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (giftCardData: string) => void;
}

export function DeliverGiftCardModal({ isOpen, productLabel, saving, onClose, onConfirm }: DeliverGiftCardModalProps) {
  const [value, setValue] = useState('');

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (!value.trim()) return;
    onConfirm(value.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-[#030712] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-fuchsia-400" />
            <div>
              <p className="text-sm font-semibold text-white">Cargar datos de la gift card</p>
              <p className="text-xs text-slate-400">{productLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-300 hover:bg-white/10 transition"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <label className="text-xs text-slate-400 block">
            Código / PIN / enlace de canje que se le enviará al cliente por WhatsApp.
          </label>
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={4}
            autoFocus
            placeholder="Ej. Código: XXXX-XXXX-XXXX"
            className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 bg-secondary text-secondary-foreground text-sm font-semibold hover:bg-secondary/70 transition"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={saving || !value.trim()}
              className="rounded-xl px-4 py-2 bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Confirmar entrega'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

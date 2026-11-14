import { useState } from 'react';
import { Gift } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface DeliverGiftCardModalProps {
  isOpen: boolean;
  productLabel: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (giftCardData: string) => void;
}

const BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[120px]';

export function DeliverGiftCardModal({ isOpen, productLabel, saving, onClose, onConfirm }: DeliverGiftCardModalProps) {
  const [value, setValue] = useState('');

  const handleConfirm = () => {
    if (!value.trim()) return;
    onConfirm(value.trim());
  };

  return (
    <Dialog open={isOpen} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex-row items-center gap-3 space-y-0">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <Gift className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>Entregar gift card</DialogTitle>
            <DialogDescription className="truncate">{productLabel}</DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-w-0 space-y-1.5">
          <label htmlFor="dlg-giftcard-data" className="block text-[11.5px] font-medium text-[#98a1b3]">
            Código, PIN o enlace de canje
          </label>
          <textarea
            id="dlg-giftcard-data"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={4}
            autoFocus
            placeholder="Ej. Código: XXXX-XXXX-XXXX"
            className="w-full resize-none rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 py-3 text-[14px] text-white transition-colors placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
          />
          <p className="text-[12px] text-[#647086]">Se le enviará al cliente por WhatsApp.</p>
        </div>

        <DialogFooter className="pt-1">
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_BASE} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={saving || !value.trim()}
            className={`${BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}
          >
            {saving ? 'Guardando...' : 'Confirmar entrega'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

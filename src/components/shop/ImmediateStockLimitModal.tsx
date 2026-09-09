import { AlertTriangle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import { getWhatsAppUrl } from '@/lib/whatsapp';

interface ImmediateStockLimitModalProps {
  serviceName: string | null;
  onClose: () => void;
}

export function ImmediateStockLimitModal({ serviceName, onClose }: ImmediateStockLimitModalProps) {
  if (!serviceName) return null;

  const message = `Hola, quiero consultar si pueden reponer stock de ${serviceName}. Ya tengo una unidad en el carrito, pero necesito otra más y me aparece sin cupo para entrega inmediata.`;

  return (
    <Dialog open={!!serviceName} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="glass border-border sm:rounded-2xl max-w-md" style={{ background: '#0d0d1a', color: '#fff' }}>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
            <DialogTitle className="font-display">Nos quedamos sin stock inmediato</DialogTitle>
          </div>
        </DialogHeader>
        <p className="text-sm text-slate-300">
          La unidad de <strong>{serviceName}</strong> que ya tenés en el carrito está garantizada,
          pero no tenemos otra cuenta/perfil libre para entregarte una segunda unidad de forma
          inmediata.
        </p>
        <p className="text-sm text-slate-300 mt-2">
          Podés consultarnos por WhatsApp si podemos reponer stock pronto.
        </p>
        <DialogFooter>
          <div className="flex gap-2 w-full">
            <a
              href={getWhatsAppUrl(message)}
              target="_blank"
              rel="noreferrer"
              className="flex-1 bg-blue-600 hover:bg-blue-500 text-white rounded-md py-2 font-semibold text-center"
            >
              Consultar por WhatsApp
            </a>
            <button
              onClick={onClose}
              className="flex-1 border border-slate-400 text-slate-200 bg-transparent rounded-md py-2 font-semibold"
            >
              Entendido
            </button>
          </div>
        </DialogFooter>
        <DialogClose />
      </DialogContent>
    </Dialog>
  );
}

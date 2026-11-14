import { AlertTriangle, MessageCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { getWhatsAppUrl, useBusinessWhatsAppNumber } from '@/lib/whatsapp';

interface ImmediateStockLimitModalProps {
  serviceName: string | null;
  /** true: ya tenía otra unidad de este servicio en el carrito (esa sigue
   * garantizada) y esta 2ª es la que no se pudo reclamar. false: era su
   * primer intento y justo se quedó sin cupo (otro cliente se lo llevó, o
   * ya no había). */
  alreadyInCart: boolean;
  onClose: () => void;
}

const BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] px-4 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] sm:flex-1';

export function ImmediateStockLimitModal({ serviceName, alreadyInCart, onClose }: ImmediateStockLimitModalProps) {
  const whatsappNumber = useBusinessWhatsAppNumber();
  if (!serviceName) return null;

  const message = alreadyInCart
    ? `Hola, quiero consultar si pueden reponer stock de ${serviceName}. Ya tengo una unidad en el carrito, pero necesito otra más y me aparece sin cupo para entrega inmediata.`
    : `Hola, quiero consultar si pueden reponer stock de ${serviceName}. Justo se agotó cuando intenté agregarlo al carrito.`;

  return (
    <Dialog open={!!serviceName} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex-row items-start gap-3 space-y-0">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-amber-400/[0.12] text-amber-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <DialogTitle>Nos quedamos sin stock inmediato</DialogTitle>
            <DialogDescription>
              {alreadyInCart ? (
                <>
                  La unidad de <strong className="font-semibold text-white">{serviceName}</strong> que ya tienes en el carrito
                  está garantizada, pero no tenemos otra cuenta/perfil libre para entregarte una segunda de forma inmediata.
                </>
              ) : (
                <>
                  Se agotó el stock de entrega inmediata de <strong className="font-semibold text-white">{serviceName}</strong>:
                  probablemente otro cliente se llevó el último cupo unos segundos antes.
                </>
              )}
            </DialogDescription>
          </div>
        </DialogHeader>

        <p className="flex items-center gap-2 rounded-[12px] border border-[#283042] bg-white/[0.02] px-3 py-2.5 text-[13px] text-[#98a1b3]">
          <MessageCircle className="h-4 w-4 shrink-0 text-[#5aaeff]" />
          Puedes consultarnos por WhatsApp si podemos reponer stock pronto.
        </p>

        <DialogFooter className="mt-1">
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_BASE} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`}
          >
            Entendido
          </button>
          <a
            href={getWhatsAppUrl(message, whatsappNumber)}
            target="_blank"
            rel="noreferrer"
            className={`${BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}
          >
            Consultar por WhatsApp
          </a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

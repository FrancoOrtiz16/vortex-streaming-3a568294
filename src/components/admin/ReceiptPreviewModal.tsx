import { Loader2, Receipt, Trash2, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import ReceiptImageViewer from './ReceiptImageViewer';

interface ReceiptPreviewModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  receiptUrl: string | null;
  ownerLabel: string;
  deleting?: boolean;
  onClose: () => void;
  onDelete?: () => void;
}

const BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[120px]';

export function ReceiptPreviewModal({
  isOpen,
  loading,
  error,
  receiptUrl,
  ownerLabel,
  deleting,
  onClose,
  onDelete,
}: ReceiptPreviewModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader className="flex-row items-center gap-3 space-y-0">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <Receipt className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>Comprobante</DialogTitle>
            <DialogDescription className="truncate">{ownerLabel || 'Comprobante de pago'}</DialogDescription>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex min-h-[240px] items-center justify-center rounded-[16px] border border-[#1c2230] bg-[#0f131b]">
            <Loader2 className="h-6 w-6 animate-spin text-[#5aaeff]" />
          </div>
        ) : error ? (
          <div className="flex items-start gap-2.5 rounded-[14px] border border-red-500/25 bg-red-500/[0.08] px-3.5 py-3 text-[13px] text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        ) : receiptUrl ? (
          <>
            <div className="flex min-w-0 items-center justify-center overflow-hidden rounded-[16px] border border-[#1c2230] bg-[#0f131b] p-2">
              <ReceiptImageViewer
                receiptUrl={receiptUrl}
                altText="Comprobante de pago"
                className="mx-auto h-auto max-h-[60dvh] min-h-[200px] w-full rounded-[12px] object-contain"
              />
            </div>
            <DialogFooter>
              {onDelete && <button
                type="button"
                onClick={onDelete}
                disabled={deleting}
                className={`${BTN_BASE} border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20 sm:mr-auto`}
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? 'Eliminando...' : 'Eliminar comprobante'}
              </button>}
              <button
                type="button"
                onClick={onClose}
                className={`${BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}
              >
                Cerrar
              </button>
            </DialogFooter>
          </>
        ) : (
          <div className="rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-6 text-center text-[13.5px] text-[#98a1b3]">
            No se encontró ningún comprobante para esta suscripción.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

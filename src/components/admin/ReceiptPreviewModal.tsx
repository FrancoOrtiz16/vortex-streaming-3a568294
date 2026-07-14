import { X, Loader2 } from 'lucide-react';
import ReceiptImageViewer from './ReceiptImageViewer';

interface ReceiptPreviewModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  receiptUrl: string | null;
  ownerLabel: string;
  deleting: boolean;
  onClose: () => void;
  onDelete: () => void;
}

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
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#030712] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-white">Previsualizar comprobante</p>
            <p className="text-xs text-slate-400">{ownerLabel || 'Comprobante de pago'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-300 hover:bg-white/10 transition"
            aria-label="Cerrar previsualización"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="min-h-[260px] max-h-[calc(100vh-10rem)] overflow-auto p-5">
          {loading ? (
            <div className="flex min-h-[240px] items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : error ? (
            <div className="rounded-3xl border border-destructive/20 bg-destructive/10 p-6 text-center text-sm text-destructive">
              {error}
            </div>
          ) : receiptUrl ? (
            <div className="space-y-4">
              <ReceiptImageViewer
                receiptUrl={receiptUrl}
                altText="Comprobante de pago"
                className="w-full h-auto max-h-[70vh] object-contain"
              />
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={deleting}
                  className="w-full rounded-xl px-4 py-3 bg-destructive/10 border border-destructive/30 text-destructive text-sm font-semibold hover:bg-destructive/20 transition disabled:opacity-50"
                >
                  {deleting ? 'Eliminando...' : '🗑️ Eliminar comprobante'}
                </button>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl px-4 py-2 bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-300">
              No se encontró ningún comprobante para esta suscripción.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { FileText, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useTermsText } from '@/hooks/useTermsText';

interface TermsDialogProps {
  children: React.ReactNode;
}

// Líneas tipo "1. Título" / "2) Título" se muestran como encabezado de sección.
const SECTION_HEADING_RE = /^\s*\d+(\.\d+)*[.)-]?\s+\S/;

function TermsBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-2 text-[14px] leading-relaxed text-[#c3c9d5]">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" aria-hidden="true" />;
        if (SECTION_HEADING_RE.test(line) && line.trim().length <= 90) {
          return (
            <h3 key={i} className="pt-2 font-display text-[15px] font-semibold leading-snug text-white first:pt-0">
              {line.trim()}
            </h3>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            {line}
          </p>
        );
      })}
    </div>
  );
}

export function TermsDialog({ children }: TermsDialogProps) {
  const { termsText, loading } = useTermsText();

  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 pt-0 sm:max-w-xl sm:p-0">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-[#1c2230] px-5 pb-4 pr-14 pt-7 sm:px-6 sm:pt-6">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>Términos y Condiciones</DialogTitle>
            <DialogDescription>Léelos antes de comprar.</DialogDescription>
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-6">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-[#647086]" />
            </div>
          ) : termsText ? (
            <TermsBody text={termsText} />
          ) : (
            <p className="text-[14px] text-[#98a1b3]">Términos y condiciones no disponibles aún.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

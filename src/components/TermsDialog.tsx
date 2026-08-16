import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useTermsText } from '@/hooks/useTermsText';

interface TermsDialogProps {
  children: React.ReactNode;
}

export function TermsDialog({ children }: TermsDialogProps) {
  const { termsText, loading } = useTermsText();

  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="glass border-border sm:rounded-2xl max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Términos y Condiciones</DialogTitle>
          <DialogDescription className="sr-only">Términos y condiciones de uso del servicio</DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
            {termsText || 'Términos y condiciones no disponibles aún.'}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

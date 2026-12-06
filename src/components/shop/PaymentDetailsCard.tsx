import { Copy, CheckCircle2, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { getPaymentDetailLink, parsePaymentDetails } from '@/lib/paymentDetailsParser';
import { Button } from '@/components/ui/button';

interface PaymentDetailsCardProps {
  methodName: string;
  methodType: string;
  accountInfo: string;
  instructions?: string | null;
  onCopy?: (value: string) => void;
  onChangeMethod?: () => void;
  /** Carrito lateral: filas más compactas y "Copiar" solo con ícono. */
  compact?: boolean;
}

const PaymentDetailsCard = ({
  methodName,
  methodType,
  accountInfo,
  instructions,
  onCopy,
  onChangeMethod,
  compact = false,
}: PaymentDetailsCardProps) => {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const details = parsePaymentDetails(accountInfo);

  const handleCopy = (value: string, index: number) => {
    navigator.clipboard.writeText(value);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
    toast.success('¡Copiado!');
    onCopy?.(value);
  };

  return (
    <div className="space-y-2">
      {/* Header con nombre del método */}
      <div className="rounded-xl border border-border bg-secondary/30 p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-sm font-bold shrink-0">
            {methodName.charAt(0)}
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm text-foreground truncate">
              {methodName}
            </h3>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mt-0.5 truncate">
              {methodType}
            </p>
          </div>
        </div>
        {onChangeMethod && (
          <button
            type="button"
            onClick={onChangeMethod}
            className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground border border-border rounded-lg px-2.5 py-1.5 transition-colors"
          >
            ← Cambiar
          </button>
        )}
      </div>

      {details.filter((detail) => getPaymentDetailLink(detail.value)).map((detail) => (
        <Button key={`link-${detail.value}`} asChild className="w-full">
          <a href={getPaymentDetailLink(detail.value) ?? undefined} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" />
            {methodType.toLowerCase() === 'airtm' ? 'Pagar en Airtm' : 'Abrir enlace de pago'}
          </a>
        </Button>
      ))}

      {/* Detalles estructurados */}
      <div className="space-y-1.5">
        {details.map((detail, idx) => (
          <div
            key={`${detail.label}-${detail.value}`}
            className={`flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 ${compact ? 'px-3 py-2' : 'p-3'}`}
          >
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-0.5 truncate">
                {detail.label}
              </p>
              <p className="text-sm font-semibold text-foreground break-all leading-tight">
                {detail.value}
              </p>
            </div>

            <button
              onClick={() => handleCopy(detail.value, idx)}
              aria-label={`Copiar ${detail.label}`}
              className={`shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary/70 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors ${compact ? 'h-8 w-8' : 'px-2.5 py-1.5'}`}
            >
              {copiedIndex === idx ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {!compact && 'Copiar'}
            </button>
          </div>
        ))}
      </div>

      {/* Instrucciones adicionales (si existen) */}
      {instructions && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-[10px] font-medium text-amber-200 uppercase tracking-widest mb-0.5">
            Instrucciones
          </p>
          <p className="text-xs text-foreground/90 leading-snug break-words">
            {instructions}
          </p>
        </div>
      )}
    </div>
  );
};

export default PaymentDetailsCard;

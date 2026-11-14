import * as React from 'react';
import { AlertTriangle } from 'lucide-react';

interface CheckoutErrorBoundaryProps {
  children: React.ReactNode;
}

interface CheckoutErrorBoundaryState {
  hasError: boolean;
}

export class CheckoutErrorBoundary extends React.Component<
  CheckoutErrorBoundaryProps,
  CheckoutErrorBoundaryState
> {
  constructor(props: CheckoutErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[CheckoutErrorBoundary] Captured error:', error, errorInfo);
  }

  // Antes había un componentDidUpdate que reseteaba hasError apenas
  // `children` cambiaba de referencia — pero JSX crea un elemento nuevo en
  // CADA render del padre (CartPage.tsx), sin importar si su contenido
  // cambió, así que esa condición era casi siempre verdadera: cualquier
  // re-render de CartPage (p. ej. el notify() que dispara cartStore en
  // cualquier mutación del carrito) volvía a intentar `this.props.children`
  // — si el error era determinístico, volvía a tirar de inmediato y el
  // fallback parpadeaba en vez de quedarse estable. El remount real ya lo
  // da la `key` que CartPage.tsx le pone al padre de este boundary cada vez
  // que se abre/cierra el checkout (una instancia nueva empieza siempre con
  // hasError:false); el botón "Reintentar" de abajo cubre el resto.
  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-[#02040a]/75 backdrop-blur-[3px] sm:items-center sm:px-4">
          <div className="w-full space-y-4 rounded-t-[24px] border border-[#283042] bg-[linear-gradient(180deg,#10141d_0%,#0a0d14_100%)] px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-7 text-white shadow-[0_30px_80px_rgba(0,0,0,0.6)] sm:max-w-md sm:rounded-[22px] sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-red-500/[0.12] text-red-400">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="font-display text-[19px] font-bold leading-tight tracking-tight text-white">
                  Algo salió mal al mostrar el pago.
                </p>
                <p className="text-[13.5px] leading-relaxed text-[#98a1b3]">
                  Cierra esta ventana y vuelve a intentarlo. Si el problema sigue, escríbenos por WhatsApp.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="h-11 w-full rounded-[12px] border border-[#283042] bg-white/[0.03] px-5 text-[14px] font-semibold text-white transition hover:bg-white/[0.07]"
            >
              Reintentar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

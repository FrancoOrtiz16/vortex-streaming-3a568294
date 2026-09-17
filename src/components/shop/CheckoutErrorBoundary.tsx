import * as React from 'react';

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
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
          <div className="max-w-md w-full glass neon-border rounded-2xl p-6 sm:p-7 text-center space-y-3">
            <p className="text-sm font-semibold text-destructive">
              Algo salió mal al mostrar el pago.
            </p>
            <p className="text-xs text-muted-foreground">
              Cerrá esta ventana y volvé a intentarlo. Si el problema sigue, escribinos por WhatsApp.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="px-5 py-2.5 rounded-xl bg-secondary text-secondary-foreground text-sm font-semibold hover:bg-secondary/70 transition-colors"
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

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

  componentDidUpdate(prevProps: CheckoutErrorBoundaryProps) {
    if (this.state.hasError && prevProps.children !== this.props.children) {
      this.setState({ hasError: false });
    }
  }

  render() {
    // Antes devolvía siempre this.props.children, sin mirar hasError: React
    // ya había desmontado ese subárbol por el error, así que el cliente
    // veía el checkout en blanco sin ninguna forma de recuperarse desde acá
    // (solo se arreglaba si el padre cambiaba la key y forzaba un remount).
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-destructive">
            Algo salió mal al mostrar el pago.
          </p>
          <p className="text-xs text-muted-foreground">
            Cerrá esta ventana y volvé a intentarlo. Si el problema sigue, escribinos por WhatsApp.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="px-4 py-2 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold hover:bg-secondary/70 transition-colors"
          >
            Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

import { createContext, useContext, type ReactNode } from 'react';

const ResellerDemoModeContext = createContext(false);

/**
 * Envuelve la tienda real (Header, CombosSection, StandaloneCatalog, etc.)
 * para forzar que useResellerPrice() muestre precios y badges de reseller
 * sin necesitar sesión — usado por la página pública /hazte-reseller.
 */
export function ResellerDemoModeProvider({ children }: { children: ReactNode }) {
  return <ResellerDemoModeContext.Provider value={true}>{children}</ResellerDemoModeContext.Provider>;
}

export function useResellerDemoMode(): boolean {
  return useContext(ResellerDemoModeContext);
}

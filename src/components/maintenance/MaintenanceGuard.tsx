import type { ReactNode } from 'react';
import { Wrench } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useMaintenanceMode } from '@/hooks/useMaintenanceMode';
import { MAINTENANCE_RENEWALS_ONLY_MESSAGE } from '@/lib/maintenanceStore';

/**
 * Modo mantenimiento: la tienda sigue abierta para que los clientes puedan
 * renovar sus servicios, pero no se aceptan compras nuevas (ver
 * maintenanceStore.ts). Antes bloqueaba todo el sitio con una pantalla de
 * "Volvemos pronto" y nadie podía renovar.
 *
 * Mientras se consulta la bandera ya no se deja la pantalla en blanco: la web
 * se muestra de inmediato y el aviso aparece cuando llega la respuesta.
 */
const MaintenanceGuard = ({ children }: { children: ReactNode }) => {
  const { isAdmin } = useAuth();
  const { maintenance } = useMaintenanceMode();

  return (
    <>
      {maintenance && (
        <div
          role="status"
          className="relative z-[61] flex items-center justify-center gap-2 border-b border-amber-400/30 bg-[#1a1408] px-4 py-2 text-center text-[12.5px] font-medium text-amber-200"
        >
          <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {isAdmin
              ? 'Modo mantenimiento activo: los clientes solo pueden renovar, no comprar.'
              : MAINTENANCE_RENEWALS_ONLY_MESSAGE}
          </span>
        </div>
      )}
      {children}
    </>
  );
};

export default MaintenanceGuard;

import type { ReactNode } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useMaintenanceMode } from '@/hooks/useMaintenanceMode';
import MaintenanceScreen from './MaintenanceScreen';

/**
 * Punto de control único: si el modo mantenimiento está activo,
 * solo admins y resellers ven el contenido normal.
 */
const MaintenanceGuard = ({ children }: { children: ReactNode }) => {
  const { isAdmin, isReseller, loading } = useAuth();
  const { maintenance, checking } = useMaintenanceMode();

  if (checking) {
    return (
      <div style={{ minHeight: '100vh' }} role="status">
        <span className="sr-only">Cargando Vortex Streaming...</span>
      </div>
    );
  }

  if (maintenance) {
    if (loading) {
      return (
        <div style={{ minHeight: '100vh' }} role="status">
          <span className="sr-only">Cargando Vortex Streaming...</span>
        </div>
      );
    }
    if (!isAdmin && !isReseller) return <MaintenanceScreen />;
  }

  return <>{children}</>;
};

export default MaintenanceGuard;
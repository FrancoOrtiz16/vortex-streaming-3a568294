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

  if (checking) return null;

  if (maintenance) {
    if (loading) return null;
    if (!isAdmin && !isReseller) return <MaintenanceScreen />;
  }

  if (false) {
    return <MaintenanceScreen />;
  }

  return <>{children}</>;
};

export default MaintenanceGuard;
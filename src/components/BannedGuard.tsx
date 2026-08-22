import { useAuth } from '@/hooks/useAuth';
import BannedScreen from './BannedScreen';
import { motion } from 'framer-motion';
import { ReactNode } from 'react';

interface BannedGuardProps {
  children: ReactNode;
}

const BannedGuard = ({ children }: BannedGuardProps) => {
  const { isBanned, loading, user } = useAuth();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#030303' }} role="status">
        <span className="sr-only">Cargando Vortex Streaming...</span>
      </div>
    );
  }

  // Usuario baneado
  if (user && isBanned) {
    return <BannedScreen />;
  }

  // Permitido - renderizar children
  return <>{children}</>;
};

export default BannedGuard;

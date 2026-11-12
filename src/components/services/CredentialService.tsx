import React, { useState, useEffect } from 'react';
import { Key, Eye, EyeOff, AlertCircle, Loader2, Lock, Mail, KeyRound, UserRound, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useCredentialData } from '@/hooks/useCredentialData';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getDaysUntilExpiry, getTrafficLightStatus } from '@/lib/trafficLightUtils';

interface CredentialServiceProps {
  subscriptionId?: string;
  serviceName?: string;
  triggerLabel?: string;
  /** 'card': botón a todo el ancho con el estilo de las tarjetas del panel
   * del cliente (ClientDashboard). */
  variant?: 'button' | 'icon-only' | 'card';
}

/**
 * CredentialService Component - Interfaz modular segura para mostrar credenciales
 * 
 * Estética: Vortex (Oscuro/Neón)
 * Características:
 * - Soporte para múltiples servicios (combos)
 * - Ojo para ver/ocultar contraseña
 * - Manejo de credenciales pendientes
 * - Optional chaining en todas las referencias
 * - Mensaje amigable si no hay credenciales
 */
const CredentialService: React.FC<CredentialServiceProps> = ({
  subscriptionId,
  serviceName,
  triggerLabel = 'Ver credenciales',
  variant = 'button',
}) => {
  const { credentials, hasCredentials, isLoading, isDecrypting, error, refetch, ensureDecrypted } = useCredentialData(subscriptionId);
  const DIALOG_STATE_KEY = subscriptionId ? `credential_dialog_state_${subscriptionId}_v1` : null;
  const [showPassword, setShowPassword] = useState(() => {
    if (typeof window === 'undefined' || !DIALOG_STATE_KEY) return false;
    try {
      const raw = window.sessionStorage.getItem(DIALOG_STATE_KEY);
      return raw ? JSON.parse(raw).showPassword ?? false : false;
    } catch {
      return false;
    }
  });
  const [showPin, setShowPin] = useState(() => {
    if (typeof window === 'undefined' || !DIALOG_STATE_KEY) return false;
    try {
      const raw = window.sessionStorage.getItem(DIALOG_STATE_KEY);
      return raw ? JSON.parse(raw).showPin ?? false : false;
    } catch {
      return false;
    }
  });
  const [isOpen, setIsOpen] = useState(() => {
    if (typeof window === 'undefined' || !DIALOG_STATE_KEY) return false;
    try {
      const raw = window.sessionStorage.getItem(DIALOG_STATE_KEY);
      return raw ? JSON.parse(raw).isOpen ?? false : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !DIALOG_STATE_KEY) return;
    try {
      const raw = window.sessionStorage.getItem(DIALOG_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      setShowPassword(parsed.showPassword ?? false);
      setShowPin(parsed.showPin ?? false);
      setIsOpen(parsed.isOpen ?? false);
    } catch {
      // ignore parse failures
    }
  }, [DIALOG_STATE_KEY]);

  useEffect(() => {
    if (typeof window === 'undefined' || !DIALOG_STATE_KEY) return;
    try {
      window.sessionStorage.setItem(
        DIALOG_STATE_KEY,
        JSON.stringify({ isOpen, showPassword, showPin }),
      );
    } catch {
      // ignore write failures
    }
  }, [DIALOG_STATE_KEY, isOpen, showPassword, showPin]);

  // El descifrado real (RPC, caro) solo se pide cuando el diálogo está
  // abierto — incluye el caso de reabrir una sesión con el diálogo ya
  // marcado como abierto en sessionStorage.
  useEffect(() => {
    if (isOpen) ensureDecrypted();
  }, [isOpen, ensureDecrypted]);

  // Estados calculados
  const daysUntilExpiry = getDaysUntilExpiry(credentials?.next_renewal);
  const isExpired = credentials?.next_renewal ? daysUntilExpiry <= 0 : false;
  const trafficLightStatus = getTrafficLightStatus(credentials?.next_renewal);
  const isActiveStatus = ['active', 'Activo', 'confirmed'].includes(credentials?.status || '');

  // ✅ SEGURIDAD: Bloqueo solo cuando vence hoy o ya está vencido
  const isVencido = isExpired || credentials?.status === 'expired';
  const isCancelledStatus = credentials?.status === 'cancelled';
  const isExpiredStatus = credentials?.status === 'expired';
  const isInactiveService = isCancelledStatus || isExpiredStatus;

  // Estado visual del icono
  const getKeyState = () => {
    if (isInactiveService || isVencido) return 'expired'; // Rojo/candado - BLOQUEADO
    if (hasCredentials && !isExpired) return 'active'; // Mantener acceso mientras la suscripción sigue vigente
    if (isActiveStatus && hasCredentials) return 'active'; // Azul/neón - ACCESO PERMITIDO
    return 'pending'; // Gris - EN PREPARACIÓN
  };

  const keyState = getKeyState();

  // Realtime updates
  useEffect(() => {
    if (!subscriptionId) return;

    const channel = supabase
      .channel(`subscription-${subscriptionId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'subscriptions',
          filter: `id=eq.${subscriptionId}`,
        },
        (payload) => {
          console.log('[CredentialService] Realtime update:', payload);
          refetch();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [subscriptionId, refetch]);

  if (!subscriptionId) {
    return null;
  }

  // Estado de carga
  if (isLoading) {
    return (
      <button
        disabled
        className={variant === 'card'
          ? 'inline-flex h-10 w-full items-center justify-center gap-2 rounded-[11px] border border-[#283042] bg-white/[0.02] text-[13px] font-semibold text-[#647086] cursor-not-allowed'
          : 'inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-secondary/50 text-sm font-semibold text-white opacity-50 cursor-not-allowed'}
        aria-label="Cargando credenciales"
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        {variant !== 'icon-only' && 'Cargando...'}
      </button>
    );
  }

  // Tooltip basado en estado
  const getTooltip = () => {
    if (isCancelledStatus) {
      return 'Este servicio no está activo. Contáctanos para renovar tu suscripción.';
    }
    if (keyState === 'expired') {
      if (credentials?.status === 'pending_approval') {
        return 'Acceso bloqueado. Tu pago está pendiente de confirmación. El admin actualizará el estado pronto.';
      }
      return 'Acceso bloqueado. Renueva tu suscripción para ver las credenciales';
    }
    if (keyState === 'pending') return 'Credenciales en preparación. El admin las entregará pronto...';
    return '✅ Acceso disponible - Haz clic para ver credenciales';
  };

  // Botón trigger con estados visuales mejorados
  const triggerButton = (
    <motion.button
      type="button"
      whileHover={{ scale: keyState !== 'expired' && keyState !== 'pending' ? 1.05 : 1 }}
      whileTap={{ scale: keyState !== 'expired' && keyState !== 'pending' ? 0.95 : 1 }}
      onClick={() => {
        if (keyState === 'expired') {
          if (credentials?.status === 'pending_approval') {
            toast.error('⏳ Acceso bloqueado. Tu pago está pendiente de confirmación por el administrador.');
            return;
          }
          setIsOpen(true);
          return;
        }
        if (keyState === 'pending') {
          toast.info('⏳ Tus credenciales aún están siendo preparadas. El admin las entregará pronto.');
          return;
        }
        if (keyState === 'active') {
          setIsOpen(true);
        }
      }}
      className={variant === 'card' ? `inline-flex h-10 w-full items-center justify-center gap-2 rounded-[11px] border text-[13px] font-semibold transition-colors ${
        keyState === 'expired'
          ? 'border-red-500/30 bg-red-500/10 text-red-400'
          : keyState === 'active'
          ? 'border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]'
          : 'border-[#283042] bg-white/[0.02] text-[#647086] cursor-not-allowed'
      }` : `inline-flex items-center gap-2 px-3 py-2 rounded-xl font-semibold transition-all duration-300 ${
        keyState === 'expired'
          ? 'bg-red-500/20 text-red-400 border border-red-500/30 opacity-90'
          : keyState === 'active'
          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50 hover:bg-cyan-500/30 hover:shadow-lg hover:shadow-cyan-500/25 opacity-100'
          : 'bg-gray-500/20 text-gray-400 border border-gray-500/30 cursor-not-allowed opacity-60 hover:opacity-60'
      } ${variant === 'icon-only' ? 'p-2' : 'text-sm'}`}
      title={getTooltip()}
      disabled={keyState === 'pending'}
      aria-label={getTooltip()}
      data-credential-blocked={keyState === 'expired'}
    >
      {keyState === 'expired' ? (
        <Lock className="w-4 h-4" />
      ) : (
        <Key className={`w-4 h-4 ${keyState === 'active' && variant !== 'card' ? 'animate-pulse' : ''}`} />
      )}
      {variant === 'card' && (keyState === 'expired' ? 'Bloqueado' : keyState === 'active' ? 'Credenciales' : 'Pendiente')}
      {variant === 'button' && (
        keyState === 'expired' 
          ? '🔒 Bloqueado' 
          : keyState === 'active' 
          ? '✓ Credenciales' 
          : '⏳ Pendiente'
      )}
    </motion.button>
  );

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        {triggerButton}
      </DialogTrigger>

      <DialogContent className="glass border border-primary/20 sm:rounded-2xl max-w-lg backdrop-blur-2xl shadow-2xl shadow-primary/10">
        <DialogHeader>
          <DialogTitle className="font-display text-lg text-white">
            {credentials?.service_name ? `Credenciales: ${credentials.service_name}` : 'Credenciales de Acceso'}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {subscriptionId ? `ID: VORTEX-${subscriptionId?.slice(0, 8)?.toUpperCase()}` : 'Acceso seguro'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 mt-6">
          {/* Estado de error */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3 flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive">Error cargando credenciales</p>
                <p className="text-xs text-destructive/80">{error?.message}</p>
              </div>
            </motion.div>
          )}

          {/* Credenciales pendientes */}
          {keyState === 'pending' && !error && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-3xl border border-amber-500/30 bg-amber-500/5 p-6 text-center"
            >
              <div className="flex justify-center mb-3">
                <Key className="w-8 h-8 text-amber-400" />
              </div>
              <p className="text-sm font-semibold text-amber-300 mb-1">Credenciales en preparación</p>
              <p className="text-xs text-amber-300/70">
                Tus credenciales están siendo preparadas por el administrador. Recibirás una notificación cuando estén listas.
              </p>
            </motion.div>
          )}

          {/* Suscripción cancelada o expirada */}
          {(isCancelledStatus || isExpiredStatus) && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-3xl border border-slate-500/20 bg-slate-950/80 p-6 text-center text-slate-400"
            >
              <div className="text-5xl mb-3">{isCancelledStatus ? '🚫' : '⏰'}</div>
              <p className="text-sm font-semibold text-slate-100 mb-1">Este servicio no está activo.</p>
              <p className="text-xs text-slate-400">
                Contáctanos para renovar tu suscripción.
              </p>
            </motion.div>
          )}

          {/* Suscripción vencida por fecha */}
          {!isCancelledStatus && !isExpiredStatus && keyState === 'expired' && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-3xl border border-red-500/30 bg-red-500/5 p-6 text-center"
            >
              <div className="flex justify-center mb-3">
                <Lock className="w-8 h-8 text-red-400" />
              </div>
              <p className="text-sm font-semibold text-red-300 mb-1">Suscripción vencida</p>
              <p className="text-xs text-red-300/70">
                Tu suscripción ha expirado. Renueva tu servicio para volver a acceder a tus credenciales.
              </p>
            </motion.div>
          )}

          {/* Credenciales disponibles */}
          {keyState === 'active' && credentials && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-3xl border border-cyan-500/30 bg-cyan-500/5 p-4 shadow-xl shadow-cyan-500/10"
            >
              {trafficLightStatus === 'yellow' && (
                <div className="mb-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
                  Tu servicio vence pronto. ¡No olvides renovar para no perder el acceso!
                </div>
              )}

              {isDecrypting && !credentials?.password_cuenta ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/25 p-6 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Descifrando credenciales...
                </div>
              ) : (
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/25">
                <CredentialField
                  label="Usuario/Correo"
                  value={credentials?.email_cuenta}
                  copyable={true}
                  icon={Mail}
                />

                <CredentialField
                  label="Contraseña"
                  value={credentials?.password_cuenta}
                  isPassword={true}
                  showPassword={showPassword}
                  onTogglePassword={() => setShowPassword(!showPassword)}
                  copyable={true}
                  icon={KeyRound}
                />

                <CredentialField
                  label="Perfil"
                  value={credentials?.perfil}
                  icon={UserRound}
                />

                <CredentialField
                  label="PIN"
                  value={credentials?.pin}
                  isPassword={true}
                  showPassword={showPin}
                  onTogglePassword={() => setShowPin(!showPin)}
                  icon={Lock}
                />
              </div>
              )}

              <div className="mt-3 border-t border-white/10 pt-3 text-center">
                <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">
                  No compartas estos datos con terceros
                </p>
              </div>
            </motion.div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Componente auxiliar para cada campo de credencial
 */
interface CredentialFieldProps {
  label: string;
  value?: string | null;
  isPassword?: boolean;
  showPassword?: boolean;
  onTogglePassword?: () => void;
  copyable?: boolean;
  icon: React.ElementType;
}

const CredentialField: React.FC<CredentialFieldProps> = ({
  label,
  value,
  isPassword = false,
  showPassword = false,
  onTogglePassword,
  copyable = false,
  icon: Icon,
}) => {
  const displayValue = !value ? 'Pendiente de entrega' : value;
  const isHidden = isPassword && !showPassword;
  const maskedValue = isHidden && value ? '•'.repeat(Math.min(value.length, 16)) : displayValue;

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success('¡Copiado!');
    } catch (err) {
      console.error('[CredentialService] Copy error:', err);
      toast.error('Error al copiar');
    }
  };

  return (
    <div className="flex items-center gap-3 border-b border-white/10 px-3 py-3 last:border-b-0" role="group">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-cyan-300">
        <Icon className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground font-semibold">
          {label}
        </p>
        <p className={`mt-1 truncate text-sm text-white ${!value ? 'text-slate-400' : ''}`} title={value ?? undefined}>
          {maskedValue}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {isPassword && value && (
          <button
            type="button"
            onClick={onTogglePassword}
            className="rounded-xl p-2 text-muted-foreground transition-colors hover:bg-white/10 hover:text-primary"
            aria-label={showPassword ? 'Ocultar' : 'Mostrar'}
          >
            {isHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
        {copyable && value && (
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-xl p-2 text-muted-foreground transition-colors hover:bg-white/10 hover:text-cyan-300"
            aria-label={`Copiar ${label}`}
            title="Copiar"
          >
            <Copy className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default CredentialService;

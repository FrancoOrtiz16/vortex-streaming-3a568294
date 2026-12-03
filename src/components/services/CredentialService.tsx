import React, { useState, useEffect } from 'react';
import { Key, Eye, EyeOff, AlertCircle, Loader2, Lock, Mail, KeyRound, UserRound, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useCredentialData } from '@/hooks/useCredentialData';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getDaysUntilExpiry, getTrafficLightStatus } from '@/lib/trafficLightUtils';
import { useServices } from '@/hooks/useServices';
import { resolveServiceTerms } from '@/lib/serviceTerms';
import { ProfileNameEditor } from './ProfileNameEditor';

interface CredentialServiceProps {
  subscriptionId?: string;
  serviceName?: string;
  triggerLabel?: string;
  allowProfileEdit?: boolean;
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
  allowProfileEdit = false,
  variant = 'button',
}) => {
  const { credentials, hasCredentials, isLoading, isDecrypting, error, refetch, ensureDecrypted } = useCredentialData(subscriptionId);
  // Términos propios del servicio (Admin → Inventario) o los por defecto.
  const { services: termsServices } = useServices();
  const [showTerms, setShowTerms] = useState(false);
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

      <DialogContent className="sm:max-w-md">
        <DialogHeader className="flex-row items-start gap-3 space-y-0">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <Key className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <DialogTitle className="break-words">
              {credentials?.service_name ? `Credenciales: ${credentials.service_name}` : 'Credenciales de Acceso'}
            </DialogTitle>
            <DialogDescription className="truncate font-mono text-[12.5px]">
              {subscriptionId ? `ID: VORTEX-${subscriptionId?.slice(0, 8)?.toUpperCase()}` : 'Acceso seguro'}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-w-0 space-y-3">
          {/* Estado de error */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-start gap-3 rounded-[12px] border border-red-500/30 bg-red-500/[0.07] px-3 py-2.5"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-red-300">Error cargando credenciales</p>
                <p className="break-words text-[12.5px] text-red-300/80">{error?.message}</p>
              </div>
            </motion.div>
          )}

          {/* Credenciales pendientes */}
          {keyState === 'pending' && !error && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-[14px] border border-amber-400/30 bg-amber-400/[0.07] px-4 py-5 text-center"
            >
              <div className="flex justify-center mb-3">
                <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-amber-400/[0.12] text-amber-300">
                  <Key className="h-5 w-5" />
                </span>
              </div>
              <p className="mb-1 text-[14px] font-semibold text-amber-200">Credenciales en preparación</p>
              <p className="text-[13px] leading-relaxed text-amber-200/75">
                Tus credenciales están siendo preparadas por el administrador. Recibirás una notificación cuando estén listas.
              </p>
            </motion.div>
          )}

          {/* Suscripción cancelada o expirada */}
          {(isCancelledStatus || isExpiredStatus) && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-[14px] border border-[#283042] bg-[#0f131b] px-4 py-5 text-center text-[#98a1b3]"
            >
              <div className="mb-2 text-4xl">{isCancelledStatus ? '🚫' : '⏰'}</div>
              <p className="mb-1 text-[14px] font-semibold text-white">Este servicio no está activo.</p>
              <p className="text-[13px] text-[#98a1b3]">
                Contáctanos para renovar tu suscripción.
              </p>
            </motion.div>
          )}

          {/* Suscripción vencida por fecha */}
          {!isCancelledStatus && !isExpiredStatus && keyState === 'expired' && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-[14px] border border-red-500/30 bg-red-500/[0.06] px-4 py-5 text-center"
            >
              <div className="flex justify-center mb-3">
                <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-red-500/[0.12] text-red-400">
                  <Lock className="h-5 w-5" />
                </span>
              </div>
              <p className="mb-1 text-[14px] font-semibold text-red-300">Suscripción vencida</p>
              <p className="text-[13px] leading-relaxed text-red-300/75">
                Tu suscripción ha expirado. Renueva tu servicio para volver a acceder a tus credenciales.
              </p>
            </motion.div>
          )}

          {/* Credenciales disponibles */}
          {keyState === 'active' && credentials && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="min-w-0 space-y-3"
            >
              {trafficLightStatus === 'yellow' && (
                <div className="rounded-[12px] border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[13px] text-amber-200">
                  Tu servicio vence pronto. ¡No olvides renovar para no perder el acceso!
                </div>
              )}

              {isDecrypting && !credentials?.password_cuenta ? (
                <div className="flex items-center justify-center gap-2 rounded-[14px] border border-[#283042] bg-[#0f131b] p-6 text-[13.5px] text-[#98a1b3]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Descifrando credenciales...
                </div>
              ) : (
              <div className="overflow-hidden rounded-[14px] border border-[#283042] bg-[#0f131b]">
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

              {allowProfileEdit && (isActiveStatus || credentials.status === 'renewal_requested') && (
                <ProfileNameEditor subscriptionId={subscriptionId} name={credentials.perfil} onSaved={() => void refetch()} />
              )}

              {(() => {
                const name = credentials?.service_name || serviceName || '';
                if (!name) return null;
                const service = termsServices.find((s) => s.name === name);
                const text = resolveServiceTerms(service, name);
                return (
                  <div className="rounded-[14px] border border-[#283042] bg-white/[0.02]">
                    <button
                      type="button"
                      onClick={() => setShowTerms((v) => !v)}
                      aria-expanded={showTerms}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13px] font-semibold text-white"
                    >
                      Términos de este servicio
                      <span className="text-xs font-medium text-[#5aaeff]">{showTerms ? 'Ocultar' : 'Ver'}</span>
                    </button>
                    {showTerms && (
                      <p className="whitespace-pre-line border-t border-[#1c2230] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#98a1b3]">{text}</p>
                    )}
                  </div>
                );
              })()}

              <p className="flex items-center justify-center gap-1.5 text-center text-[12px] text-[#647086]">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                No compartas estos datos con terceros
              </p>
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
    <div className="flex min-w-0 items-center gap-3 border-b border-[#1c2230] px-3.5 py-3 last:border-b-0" role="group">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
        <Icon className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-[#98a1b3]">
          {label}
        </p>
        <p className={`mt-0.5 truncate text-[14px] ${!value ? 'text-[#647086]' : 'font-mono text-white'}`} title={value ?? undefined}>
          {maskedValue}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {isPassword && value && (
          <button
            type="button"
            onClick={onTogglePassword}
            className="grid h-9 w-9 place-items-center rounded-[10px] border border-[#283042] bg-white/[0.03] text-[#98a1b3] transition-colors hover:bg-white/[0.08] hover:text-white"
            aria-label={showPassword ? 'Ocultar' : 'Mostrar'}
          >
            {isHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
        {copyable && value && (
          <button
            type="button"
            onClick={handleCopy}
            className="grid h-9 w-9 place-items-center rounded-[10px] border border-[#283042] bg-white/[0.03] text-[#98a1b3] transition-colors hover:bg-white/[0.08] hover:text-white"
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

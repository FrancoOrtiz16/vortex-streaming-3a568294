import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface CredentialData {
  id: string;
  service_name: string;
  email_cuenta: string | null;
  password_cuenta: string | null;
  perfil: string | null;
  pin: string | null;
  user_id?: string;
  status?: string;
  next_renewal?: string | null;
}

interface StatusRow {
  id: string;
  user_id?: string;
  service_name: string;
  profile_name: string | null;
  profile_pin: string | null;
  status?: string;
  next_renewal?: string | null;
  hasPassword: boolean;
}

interface DecryptedRow {
  email: string | null;
  password: string | null;
}

interface UseCredentialDataResult {
  credentials: CredentialData | null;
  /** true si la suscripción ya tiene una contraseña cargada (columna
   * cifrada no vacía) — NO implica que ya se haya descifrado para
   * mostrarla, solo alcanza para decidir el estado visual del botón
   * (pendiente/activo) sin pagar el costo del descifrado hasta que el
   * usuario realmente abra el diálogo. */
  hasCredentials: boolean;
  /** true mientras corre el fetch barato inicial (mismo gate que antes
   * usaba el botón de la lista para mostrar el spinner). */
  isLoading: boolean;
  /** true mientras corre el RPC de descifrado real (solo tras
   * ensureDecrypted()) — para un indicador de carga DENTRO del diálogo,
   * sin ocultar el trigger ya abierto. */
  isDecrypting: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
  /** Dispara el descifrado real (RPC get_subscription_credentials) — se
   * llama recién cuando el usuario abre el diálogo, no en el mount. */
  ensureDecrypted: () => void;
  isReady: boolean; // False if credentials still being prepared
}

/**
 * Hook seguro para traer credenciales de una suscripción.
 *
 * Antes, el mount de este hook (uno por cada CredentialService de la lista
 * del dashboard, sin esperar a que el usuario abriera nada) disparaba
 * SIEMPRE el RPC de descifrado (`get_subscription_credentials`, que hace
 * `pgp_sym_decrypt`) — con N suscripciones activas eso son N descifrados
 * apenas carga el dashboard, aunque el usuario nunca llegue a mirar
 * ninguna. Ahora se separan dos fases: un `select` barato (solo trae si
 * HAY una contraseña cargada, sin descifrarla) que sí corre siempre para
 * poder mostrar el estado del botón (🔒/⏳/✓), y el RPC de descifrado real,
 * que solo se dispara vía `ensureDecrypted()` cuando el diálogo se abre.
 */
export const useCredentialData = (subscriptionId?: string): UseCredentialDataResult => {
  const [statusRow, setStatusRow] = useState<StatusRow | null>(null);
  const [decrypted, setDecrypted] = useState<DecryptedRow | null>(null);
  const [wantsDecrypted, setWantsDecrypted] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const timedOutRef = useRef(false);

  const fetchStatus = useCallback(async () => {
    if (!subscriptionId) {
      setStatusRow(null);
      setStatusLoading(false);
      return;
    }

    setStatusLoading(true);
    try {
      const { data, error: supabaseError } = await supabase
        .from('subscriptions')
        .select('id, user_id, service_name, profile_name, profile_pin, status, next_renewal, receipt_url, credential_password')
        .eq('id', subscriptionId)
        .maybeSingle();

      if (supabaseError) {
        console.error('[useCredentialData] Supabase error:', supabaseError);
        setError(new Error(supabaseError.message || 'Error cargando credenciales'));
        setStatusRow(null);
        return;
      }

      if (!data) {
        console.warn('[useCredentialData] No credentials found for subscription:', subscriptionId?.slice(0, 8) + '...');
        setStatusRow(null);
        return;
      }

      const d = data as any;
      setStatusRow({
        id: d?.id || subscriptionId,
        user_id: d?.user_id,
        service_name: d?.service_name || '',
        profile_name: d?.profile_name ?? null,
        profile_pin: d?.profile_pin ?? null,
        status: d?.status,
        next_renewal: d?.next_renewal ?? null,
        hasPassword: Boolean(d?.credential_password && String(d.credential_password).trim() !== ''),
      });
    } catch (err) {
      console.error('[useCredentialData] fetchStatus catch error:', err);
      setError(err instanceof Error ? err : new Error('Error desconocido'));
      setStatusRow(null);
    } finally {
      setStatusLoading(false);
    }
  }, [subscriptionId]);

  const fetchDecrypted = useCallback(async () => {
    if (!subscriptionId) return;

    timedOutRef.current = false;
    setIsDecrypting(true);
    setError(null);

    try {
      const { data: credData, error: credError } = await supabase.rpc(
        'get_subscription_credentials',
        { _subscription_id: subscriptionId }
      );

      if (credError) {
        if (timedOutRef.current) return;
        console.error('[useCredentialData] RPC error:', credError);
        setError(new Error('No se pudieron descifrar las credenciales. Contacta soporte.'));
        return;
      }

      const credRow = Array.isArray(credData) ? credData[0] : credData;
      if (timedOutRef.current) return;

      setDecrypted({
        email: credRow?.credential_email ?? null,
        password: credRow?.credential_password ?? null,
      });
      console.debug('[useCredentialData] Credentials decrypted successfully');
    } catch (err) {
      if (timedOutRef.current) return;
      console.error('[useCredentialData] fetchDecrypted catch error:', err);
      setError(err instanceof Error ? err : new Error('Error desconocido'));
    } finally {
      setIsDecrypting(false);
    }
  }, [subscriptionId]);

  // Fetch barato inicial y refetch cuando cambia el ID — siempre corre, es
  // solo el estado (¿hay contraseña cargada? ¿vencida? ¿cancelada?), nunca
  // descifra nada.
  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  // El descifrado real solo se dispara una vez que algo pidió verlo
  // (ensureDecrypted, llamado al abrir el diálogo).
  useEffect(() => {
    if (!wantsDecrypted) return;

    const timer = setTimeout(() => {
      setIsDecrypting((current) => {
        if (!current) return current;
        console.warn('[useCredentialData] Loading timeout reached');
        timedOutRef.current = true;
        setError(new Error('Tiempo de espera agotado. Reintente.'));
        return false;
      });
    }, 3000);
    void fetchDecrypted();
    return () => clearTimeout(timer);
  }, [wantsDecrypted, fetchDecrypted]);

  const ensureDecrypted = useCallback(() => setWantsDecrypted(true), []);

  const refetch = useCallback(async () => {
    await fetchStatus();
    if (wantsDecrypted) await fetchDecrypted();
  }, [fetchStatus, fetchDecrypted, wantsDecrypted]);

  const credentials: CredentialData | null = statusRow
    ? {
        id: statusRow.id,
        service_name: statusRow.service_name,
        email_cuenta: decrypted?.email ?? null,
        password_cuenta: decrypted?.password ?? null,
        perfil: statusRow.profile_name,
        pin: statusRow.profile_pin,
        user_id: statusRow.user_id,
        status: statusRow.status,
        next_renewal: statusRow.next_renewal,
      }
    : null;

  // Verificar si las credenciales están listas (tiene contraseña ya descifrada)
  const isReady = Boolean(credentials?.password_cuenta && credentials.password_cuenta.trim() !== '');

  return {
    credentials,
    hasCredentials: Boolean(statusRow?.hasPassword),
    isLoading: statusLoading,
    isDecrypting,
    error,
    refetch,
    ensureDecrypted,
    isReady,
  };
};

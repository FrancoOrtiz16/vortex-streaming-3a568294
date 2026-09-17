import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, Loader2, Copy } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';

interface TotpFactor {
  id: string;
  status: 'verified' | 'unverified';
}

export function TwoFactorSection() {
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [loadingFactors, setLoadingFactors] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [pendingFactorId, setPendingFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmingDisable, setConfirmingDisable] = useState(false);
  const [disableCode, setDisableCode] = useState('');

  const fetchFactors = async () => {
    setLoadingFactors(true);
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (!error) setFactors((data?.totp as TotpFactor[]) ?? []);
    setLoadingFactors(false);
  };

  useEffect(() => {
    fetchFactors();
  }, []);

  const verifiedFactor = factors.find((f) => f.status === 'verified');

  const startEnroll = async () => {
    setSaving(true);
    try {
      // Limpia intentos anteriores sin confirmar para no acumular factores huérfanos.
      const stale = factors.filter((f) => f.status === 'unverified');
      for (const f of stale) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }

      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (error) throw error;
      setPendingFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setSecret(data.totp.secret);
      setEnrolling(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo iniciar la configuración');
    } finally {
      setSaving(false);
    }
  };

  const confirmEnroll = async () => {
    if (!pendingFactorId) return;
    if (code.trim().length !== 6) {
      toast.error('Ingresa el código de 6 dígitos');
      return;
    }
    setSaving(true);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: pendingFactorId,
      });
      if (challengeError) throw challengeError;

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: pendingFactorId,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verifyError) throw verifyError;

      toast.success('Verificación en dos pasos activada');
      setEnrolling(false);
      setQrCode(null);
      setSecret(null);
      setPendingFactorId(null);
      setCode('');
      fetchFactors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Código inválido, intenta de nuevo');
    } finally {
      setSaving(false);
    }
  };

  const cancelEnroll = async () => {
    if (pendingFactorId) {
      await supabase.auth.mfa.unenroll({ factorId: pendingFactorId });
    }
    setEnrolling(false);
    setQrCode(null);
    setSecret(null);
    setPendingFactorId(null);
    setCode('');
  };

  const startDisable = () => {
    setConfirmingDisable(true);
    setDisableCode('');
  };

  const cancelDisable = () => {
    setConfirmingDisable(false);
    setDisableCode('');
  };

  // Pide el código TOTP vigente antes de desactivar, en vez de un simple
  // window.confirm: si la sesión del panel queda abierta sin vigilancia
  // (dispositivo compartido, sesión robada), quien la tenga no puede apagar
  // la protección con un solo click — necesita probar que todavía tiene la
  // app de autenticación a mano.
  const disable2FA = async () => {
    if (!verifiedFactor) return;
    if (disableCode.trim().length !== 6) {
      toast.error('Ingresa el código de 6 dígitos de tu app de autenticación');
      return;
    }
    setSaving(true);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: verifiedFactor.id,
      });
      if (challengeError) throw challengeError;

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: verifiedFactor.id,
        challengeId: challenge.id,
        code: disableCode.trim(),
      });
      if (verifyError) throw verifyError;

      const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
      if (error) throw error;
      toast.success('Verificación en dos pasos desactivada');
      setConfirmingDisable(false);
      setDisableCode('');
      fetchFactors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Código inválido, intenta de nuevo');
      setDisableCode('');
    } finally {
      setSaving(false);
    }
  };

  const copySecret = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      toast.success('Clave copiada');
    } catch {
      toast.error('No se pudo copiar. Copia la clave manualmente.');
    }
  };

  return (
    <div className="admin-card">
      <div className="flex items-start gap-3 mb-4">
        <div
          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
            verifiedFactor ? 'bg-emerald-500/15 text-emerald-400' : 'bg-white/5 text-white/60'
          }`}
        >
          {verifiedFactor ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
        </div>
        <div>
          <h3 className="font-display font-semibold text-sm text-white flex items-center gap-2">
            Verificación en dos pasos
            {verifiedFactor && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-black">
                ACTIVA
              </span>
            )}
          </h3>
          <p className="text-xs text-white/50 leading-relaxed mt-1 max-w-md">
            Pide un código de tu app de autenticación (Google Authenticator, Authy, etc.) además de la
            contraseña al entrar al panel admin.
          </p>
        </div>
      </div>

      {loadingFactors ? (
        <Loader2 className="w-4 h-4 animate-spin text-white/40" />
      ) : verifiedFactor && !enrolling && confirmingDisable ? (
        <div className="space-y-3">
          <p className="text-xs text-white/60">
            Para desactivar, confirmá con el código de 6 dígitos de tu app de autenticación.
          </p>
          <InputOTP maxLength={6} value={disableCode} onChange={setDisableCode}>
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={disable2FA}
              disabled={saving || disableCode.trim().length !== 6}
              className="text-xs font-semibold text-white bg-red-500 hover:bg-red-500/90 rounded-lg px-4 py-2 disabled:opacity-50"
            >
              {saving ? 'Verificando...' : 'Confirmar y desactivar'}
            </button>
            <button
              type="button"
              onClick={cancelDisable}
              disabled={saving}
              className="text-xs font-medium text-white/60 hover:text-white disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : verifiedFactor && !enrolling ? (
        <button
          type="button"
          onClick={startDisable}
          disabled={saving}
          className="text-xs font-medium text-red-400 hover:text-red-300 disabled:opacity-50"
        >
          Desactivar verificación en dos pasos
        </button>
      ) : !enrolling ? (
        <button
          type="button"
          onClick={startEnroll}
          disabled={saving}
          className="text-xs font-semibold text-white bg-[#1a6fff] hover:bg-[#1a6fff]/90 rounded-lg px-4 py-2 disabled:opacity-50"
        >
          {saving ? 'Preparando...' : 'Activar verificación en dos pasos'}
        </button>
      ) : (
        <div className="space-y-4">
          {qrCode && (
            <div className="flex flex-col sm:flex-row items-start gap-4">
              <img
                src={qrCode}
                alt="Código QR para configurar la verificación en dos pasos"
                className="w-40 h-40 bg-white rounded-lg p-2 shrink-0"
              />
              <div className="text-xs text-white/60 space-y-2">
                <p>Escanea el código con tu app de autenticación, o ingresa esta clave manualmente:</p>
                <div className="flex items-center gap-2">
                  <code className="bg-[#080810] border border-white/10 rounded px-2 py-1 text-white/80 break-all">
                    {secret}
                  </code>
                  <button type="button" onClick={copySecret} className="text-white/50 hover:text-white">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-white/60 mb-2 block">Código de 6 dígitos</label>
            <InputOTP maxLength={6} value={code} onChange={setCode}>
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={confirmEnroll}
              disabled={saving || code.trim().length !== 6}
              className="text-xs font-semibold text-white bg-[#1a6fff] hover:bg-[#1a6fff]/90 rounded-lg px-4 py-2 disabled:opacity-50"
            >
              {saving ? 'Verificando...' : 'Confirmar y activar'}
            </button>
            <button
              type="button"
              onClick={cancelEnroll}
              disabled={saving}
              className="text-xs font-medium text-white/60 hover:text-white disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

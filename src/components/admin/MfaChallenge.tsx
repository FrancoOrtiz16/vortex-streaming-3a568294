import { useState } from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';

interface MfaChallengeProps {
  onVerified: () => void;
  onCancel: () => void;
}

export function MfaChallenge({ onVerified, onCancel }: MfaChallengeProps) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);

  const handleVerify = async () => {
    if (code.trim().length !== 6) {
      toast.error('Ingresa el código de 6 dígitos');
      return;
    }
    setLoading(true);
    try {
      const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const factor = factorsData?.totp?.find((f) => f.status === 'verified');
      if (!factor) throw new Error('No se encontró un método de verificación activo.');

      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: factor.id,
      });
      if (challengeError) throw challengeError;

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: factor.id,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verifyError) throw verifyError;

      onVerified();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Código inválido, intenta de nuevo');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[#030303] text-white">
      <div className="w-full max-w-sm glass rounded-2xl p-8 text-center">
        <ShieldCheck className="mx-auto mb-4 w-10 h-10 text-[#1a6fff]" />
        <h1 className="text-xl font-bold mb-2">Verificación en dos pasos</h1>
        <p className="text-sm text-white/50 mb-6">
          Ingresa el código de 6 dígitos de tu app de autenticación para entrar al panel.
        </p>

        <div className="flex justify-center mb-6">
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

        <button
          type="button"
          onClick={handleVerify}
          disabled={loading || code.trim().length !== 6}
          className="w-full bg-[#1a6fff] hover:bg-[#1a6fff]/90 disabled:opacity-50 text-white font-semibold text-sm rounded-lg py-2.5 mb-3 inline-flex items-center justify-center gap-2"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          Verificar
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="text-xs text-white/50 hover:text-white disabled:opacity-50"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

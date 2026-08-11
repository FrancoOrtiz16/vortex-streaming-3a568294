import { useState } from 'react';
import { BellRing, Loader2, Send, BellOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminPushNotifications } from '@/hooks/useAdminPushNotifications';

export function AdminPushCard() {
  const { supported, status, busy, enable, disable, sendTest } = useAdminPushNotifications();
  const [testing, setTesting] = useState(false);

  const handleEnable = async () => {
    try {
      await enable();
      toast.success('Notificaciones activadas en este dispositivo');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron activar las notificaciones');
    }
  };

  const handleDisable = async () => {
    try {
      await disable();
      toast.success('Notificaciones desactivadas en este dispositivo');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron desactivar');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await sendTest();
      toast.success(`Notificación de prueba enviada a ${res?.sent ?? 0} dispositivo(s)`);
    } catch (err: any) {
      toast.error(err?.message || 'Error enviando la prueba');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="admin-card lg:col-span-1">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-[#22c55e] shrink-0">
          <BellRing className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-display font-semibold text-sm text-white">Alertas al administrador</h3>
          <p className="text-xs text-white/50 leading-relaxed mt-1">
            Recibe un aviso en este dispositivo cuando alguien compre o deje una reseña, incluso con la app cerrada.
          </p>
        </div>
      </div>

      {!supported || status === 'unsupported' ? (
        <p className="text-xs text-amber-400/90">
          Este navegador no soporta notificaciones push. En iPhone debes instalar la app en la pantalla de inicio.
        </p>
      ) : status === 'blocked' ? (
        <p className="text-xs text-red-400/90">
          Las notificaciones están bloqueadas. Habilítalas en los ajustes del navegador para este sitio.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`w-2 h-2 rounded-full ${status === 'on' ? 'bg-[#22c55e]' : 'bg-white/30'}`}
            />
            <span className="text-white/70">
              {status === 'on' ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo'}
            </span>
          </div>

          {status === 'on' ? (
            <>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Enviar prueba
              </button>
              <button
                type="button"
                onClick={handleDisable}
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-white/5 border border-white/10 text-white/70 text-sm font-medium hover:bg-white/10 transition-colors disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellOff className="w-4 h-4" />}
                Desactivar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleEnable}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-full bg-gradient-to-r from-[#1a6fff] to-[#6d8bff] text-white text-sm font-semibold shadow-lg shadow-[#1a6fff]/20 hover:from-[#1e76ff] hover:to-[#8ba6ff] transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
              Activar notificaciones
            </button>
          )}

          <p className="text-[11px] text-white/40 leading-relaxed">
            Debes activarlas en cada dispositivo donde quieras recibirlas. Funciona en la app publicada (instálala como PWA para mejores resultados).
          </p>
        </div>
      )}
    </div>
  );
}

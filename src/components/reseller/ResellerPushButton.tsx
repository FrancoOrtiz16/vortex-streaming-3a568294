import { BellOff, BellRing, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useResellerPushNotifications } from '@/hooks/useResellerPushNotifications';

export function ResellerPushButton() {
  const { supported, status, busy, enable, disable } = useResellerPushNotifications();

  const handleClick = async () => {
    if (status === 'unsupported') {
      toast.error('Este navegador no soporta notificaciones push.');
      return;
    }
    if (status === 'blocked') {
      toast.error('Las notificaciones están bloqueadas. Habilítalas en los ajustes del navegador para este sitio.');
      return;
    }

    try {
      if (status === 'on') {
        await disable();
        toast.success('Notificaciones desactivadas en este dispositivo');
      } else {
        await enable();
        toast.success('Notificaciones activadas: te avisaremos aquí cuando ajustemos tus precios');
      }
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron actualizar las notificaciones');
    }
  };

  const isOn = status === 'on';

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy || !supported}
      title={
        status === 'blocked'
          ? 'Notificaciones bloqueadas en este navegador'
          : 'Te avisamos aquí cuando ajustemos tus precios de reseller'
      }
      className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
        isOn
          ? 'border-white/10 bg-white/5 text-white hover:bg-white/10'
          : 'border-transparent bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] text-white hover:brightness-110'
      }`}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : isOn ? (
        <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {isOn ? 'Desactivar notificaciones' : 'Activar notificaciones'}
    </button>
  );
}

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
          : isOn
            ? 'Toca para desactivar los avisos en este dispositivo'
            : 'Te avisamos aquí cuando ajustemos tus precios de reseller'
      }
      className="inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] border border-[#283042] bg-white/[0.03] px-2.5 text-[13px] sm:px-3 font-semibold text-white transition hover:bg-white/[0.07] disabled:opacity-50 sm:flex-none"
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : isOn ? (
        <BellRing className="h-4 w-4 text-emerald-400" aria-hidden="true" />
      ) : (
        <BellOff className="h-4 w-4 text-[#5aaeff]" aria-hidden="true" />
      )}
      <span className="sm:hidden">Avisos</span>
      <span className="hidden sm:inline">{isOn ? 'Avisos activos' : 'Activar avisos'}</span>
    </button>
  );
}

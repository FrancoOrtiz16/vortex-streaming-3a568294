import { useEffect, useState } from 'react';
import { ChevronRight, Globe, MessageCircle, Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  buildWhatsAppAppUrl,
  buildWhatsAppWebUrl,
  closeWhatsAppChooser,
  installWhatsAppLinkInterceptor,
  useWhatsAppChooserRequest,
} from '@/lib/whatsappChooser';

/**
 * Diálogo único (montado en App.tsx) que pregunta con qué WhatsApp enviar un
 * mensaje: la app nativa o WhatsApp Web. Ver src/lib/whatsappChooser.ts.
 */
export function WhatsAppChooserDialog() {
  const request = useWhatsAppChooserRequest();
  // Tras elegir la app: si whatsapp:// no está registrado (app no
  // instalada), el navegador no avisa nada — se queda el diálogo ofreciendo
  // WhatsApp Web, y se cierra solo si la app sí se abrió (la pestaña pierde el foco).
  const [appRequested, setAppRequested] = useState(false);

  useEffect(() => installWhatsAppLinkInterceptor(), []);

  useEffect(() => {
    setAppRequested(false);
  }, [request]);

  useEffect(() => {
    if (!appRequested) return;
    const onLeave = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) closeWhatsAppChooser();
    };
    window.addEventListener('blur', onLeave);
    document.addEventListener('visibilitychange', onLeave);
    return () => {
      window.removeEventListener('blur', onLeave);
      document.removeEventListener('visibilitychange', onLeave);
    };
  }, [appRequested]);

  if (!request) return null;
  const dismissible = request.dismissible !== false;

  const openApp = () => {
    setAppRequested(true);
    window.location.href = buildWhatsAppAppUrl(request);
  };

  const openWeb = () => {
    window.open(buildWhatsAppWebUrl(request), '_blank', 'noopener,noreferrer');
    closeWhatsAppChooser();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) closeWhatsAppChooser(); }}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(event) => { if (!dismissible) event.preventDefault(); }}
        onEscapeKeyDown={(event) => { if (!dismissible) event.preventDefault(); }}
      >
        <DialogHeader className="flex-row items-start gap-3 space-y-0">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-400">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <DialogTitle>¿Cómo quieres enviar el mensaje?</DialogTitle>
            <DialogDescription>
              {request.reason ?? 'Elige si abrir WhatsApp en la app o en WhatsApp Web.'}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="grid gap-2">
          <button
            type="button"
            onClick={openApp}
            className="group flex w-full min-w-0 items-center gap-3 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3 text-left transition-colors hover:border-[#1a8cff]/50 hover:bg-white/[0.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-400">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-white">App de WhatsApp</span>
              <span className="block truncate text-[12.5px] text-[#98a1b3]">La app instalada en este dispositivo</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#647086] transition-colors group-hover:text-white" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={openWeb}
            className="group flex w-full min-w-0 items-center gap-3 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3 text-left transition-colors hover:border-[#1a8cff]/50 hover:bg-white/[0.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-400">
              <Globe className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-white">WhatsApp Web</span>
              <span className="block truncate text-[12.5px] text-[#98a1b3]">En una pestaña nueva del navegador</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#647086] transition-colors group-hover:text-white" aria-hidden="true" />
          </button>
        </div>

        {appRequested && (
          <p className="rounded-[12px] border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[13px] text-amber-200">
            ¿No se abrió la app? Puede que no esté instalada en este dispositivo: usa WhatsApp Web.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

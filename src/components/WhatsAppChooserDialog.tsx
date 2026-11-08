import { useEffect, useState } from 'react';
import { Globe, Smartphone } from 'lucide-react';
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
        className="max-w-sm"
        onInteractOutside={(event) => { if (!dismissible) event.preventDefault(); }}
        onEscapeKeyDown={(event) => { if (!dismissible) event.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>¿Cómo quieres enviar el mensaje?</DialogTitle>
          <DialogDescription>
            {request.reason ?? 'Elige si abrir WhatsApp en la app o en WhatsApp Web.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <button
            type="button"
            onClick={openApp}
            className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3 text-left text-sm transition-colors hover:bg-secondary"
          >
            <Smartphone className="h-5 w-5 shrink-0 text-green-500" />
            <span>
              <span className="block font-semibold">App de WhatsApp</span>
              <span className="block text-xs text-muted-foreground">La aplicación instalada en este dispositivo</span>
            </span>
          </button>
          <button
            type="button"
            onClick={openWeb}
            className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3 text-left text-sm transition-colors hover:bg-secondary"
          >
            <Globe className="h-5 w-5 shrink-0 text-green-500" />
            <span>
              <span className="block font-semibold">WhatsApp Web</span>
              <span className="block text-xs text-muted-foreground">En una pestaña nueva del navegador</span>
            </span>
          </button>
        </div>

        {appRequested && (
          <p className="text-xs text-muted-foreground">
            ¿No se abrió la app? Puede que no esté instalada en este dispositivo: usa WhatsApp Web.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

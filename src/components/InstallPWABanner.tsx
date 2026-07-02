import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'vortex_pwa_dismissed';

export function InstallPWABanner() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Already installed (standalone) or previously dismissed → never show
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      // iOS Safari legacy flag
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isStandalone) return;
    if (localStorage.getItem(DISMISS_KEY) === '1') return;

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      setDeferred(null);
    };

    window.addEventListener('beforeinstallprompt', onPrompt as EventListener);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt as EventListener);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!visible || !deferred) return null;

  const handleInstall = async () => {
    try {
      await deferred.prompt();
      const result = await deferred.userChoice;
      if (result.outcome === 'accepted') {
        setVisible(false);
      }
    } catch {
      /* ignore */
    } finally {
      setDeferred(null);
    }
  };

  const handleDismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setVisible(false);
  };

  return (
    <div className="flex items-center gap-2 px-3 py-2 bg-[#0a1428] border-b border-[rgba(59,130,246,0.35)] text-xs sm:text-sm text-white">
      <Download className="w-4 h-4 text-[#3B82F6] shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="font-medium truncate">Instala Vortex como app</div>
        <div className="text-[11px] sm:text-xs text-white/50 hidden sm:block">
          Accede al panel desde tu inicio, funciona en Android y escritorio.
        </div>
      </div>
      <button
        type="button"
        onClick={handleInstall}
        className="px-3 py-1.5 rounded-md bg-[#3B82F6] hover:bg-[#2563eb] text-white text-xs font-semibold whitespace-nowrap"
      >
        Instalar
      </button>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Cerrar"
        className="p-1.5 rounded-md text-white/50 hover:text-white hover:bg-white/10"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
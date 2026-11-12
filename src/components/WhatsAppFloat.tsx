import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import { getWhatsAppUrl, getWhatsAppSupportMessage, useBusinessWhatsAppNumber } from '@/lib/whatsapp';

/** aboveTabBar: en páginas con MobileTabBar sube el botón para no taparla. */
const WhatsAppFloat = ({ aboveTabBar = false }: { aboveTabBar?: boolean }) => {
  const [mounted, setMounted] = useState(false);
  const whatsappNumber = useBusinessWhatsAppNumber();

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return createPortal(
    <a
      id="tour-whatsapp"
      href={getWhatsAppUrl(getWhatsAppSupportMessage(), whatsappNumber)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Soporte técnico por WhatsApp"
      className={`fixed bottom-6 right-6 z-[9999] w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 ${aboveTabBar ? 'max-[1060px]:bottom-[calc(74px+env(safe-area-inset-bottom,0px))] max-[1060px]:h-[50px] max-[1060px]:w-[50px]' : ''} text-white flex items-center justify-center shadow-lg shadow-emerald-500/30 transition-all hover:scale-110`}
    >
      <MessageCircle className="w-6 h-6" />
    </a>,
    document.body,
  );
};

export default WhatsAppFloat;

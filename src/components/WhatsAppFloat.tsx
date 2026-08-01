import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import { getWhatsAppUrl, getWhatsAppSupportMessage } from '@/lib/whatsapp';

const WhatsAppFloat = () => {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return createPortal(
    <a
      href={getWhatsAppUrl(getWhatsAppSupportMessage())}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Soporte técnico por WhatsApp"
      className="whatsapp-float fixed bottom-6 right-6 z-[9999] hidden h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white transition-colors duration-150 hover:bg-emerald-400 md:flex"
    >
      <MessageCircle className="w-6 h-6" />
    </a>,
    document.body,
  );
};

export default WhatsAppFloat;

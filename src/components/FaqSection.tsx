import { Plus, MessageCircle } from 'lucide-react';
import { getWhatsAppUrl, getWhatsAppSupportMessage, useBusinessWhatsAppNumber } from '@/lib/whatsapp';

const QUESTIONS = [
  {
    q: '¿Puedo pagar en bolívares?',
    a: 'Sí. Los precios se muestran en dólares y al elegir Pago Móvil o transferencia el sistema convierte el total a bolívares con la tasa vigente de la tienda.',
  },
  {
    q: '¿Cuánto tarda la entrega?',
    a: 'Verificamos cada comprobante manualmente y entregamos los datos apenas confirmamos el pago, normalmente en 20–30 minutos. Te avisamos por WhatsApp y también quedan en tu panel.',
  },
  {
    q: '¿Qué pasa cuando se vence mi cuenta?',
    a: 'Tu panel muestra la fecha de vencimiento y puedes renovar desde ahí. También te enviamos un recordatorio antes de que expire.',
  },
  {
    q: '¿Cómo hago una recarga de juego?',
    a: 'Elige el juego y el monto de la recarga, y escribe tu ID de jugador en el checkout. La recarga llega a tu cuenta al verificar el pago.',
  },
];

/** Preguntas frecuentes de la home (contenido fijo). */
const FaqSection = () => {
  // Mismo enlace de soporte que el botón flotante (WhatsAppFloat).
  const whatsappNumber = useBusinessWhatsAppNumber();
  return (
  <section id="ayuda" className="py-14 scroll-mt-24" aria-labelledby="faq-heading">
    <div className="container mx-auto px-4 grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-12">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Ayuda</div>
        <h2 id="faq-heading" className="mt-3 font-display text-3xl md:text-4xl font-bold leading-tight text-white">
          Preguntas frecuentes
        </h2>
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <p className="font-semibold text-white">¿Tienes otra duda?</p>
          <p className="mt-1 text-sm text-slate-400">Te respondemos por WhatsApp de 9:00 am a 10:00 pm, los 7 días.</p>
          <a
            href={getWhatsAppUrl(getWhatsAppSupportMessage(), whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            <MessageCircle className="h-4 w-4" />
            Escribir a soporte
          </a>
        </div>
      </div>

      <div>
        {QUESTIONS.map((item, i) => (
          <details key={item.q} className="group border-b border-white/10" open={i === 0}>
            <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 font-semibold text-white [&::-webkit-details-marker]:hidden">
              {item.q}
              <Plus className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-45" />
            </summary>
            <p className="max-w-2xl pb-5 text-sm text-slate-400">{item.a}</p>
          </details>
        ))}
      </div>
    </div>
  </section>
  );
};

export default FaqSection;

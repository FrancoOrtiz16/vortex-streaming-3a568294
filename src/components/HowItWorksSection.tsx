import { useEffect, useState } from 'react';
import { Check, CreditCard, Key, MessageCircle, MessageSquare, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { getWhatsAppUrl, getWhatsAppSupportMessage, useBusinessWhatsAppNumber } from '@/lib/whatsapp';

const STEPS = [
  {
    title: 'Elige y añade al carrito',
    desc: 'Perfiles, combos o recargas, con precio en USD y en Bs. del día.',
  },
  {
    title: 'Paga y sube tu comprobante',
    desc: 'Pagas por tu canal de siempre y subes la captura en el checkout.',
  },
  {
    title: 'Recibe tus credenciales',
    desc: 'En 20–30 min tienes correo, contraseña, perfil y PIN en tu panel.',
  },
];

// Los mismos canales que se mencionan en el paso 2.
const PAYMENT_METHODS = ['Pago Móvil', 'Transferencia en Bs.', 'Binance', 'Zelle'];

const BENEFITS = [
  { title: 'Pago verificado a mano', desc: 'Una persona revisa cada comprobante.', icon: CreditCard },
  { title: 'Credenciales en tu panel', desc: 'Siempre disponibles cuando las necesites.', icon: Key },
  { title: 'Garantía de reemplazo', desc: 'Si el perfil falla, lo reponemos.', icon: RefreshCw },
  { title: 'Soporte por WhatsApp', desc: 'De 9:00 am a 10:00 pm, los 7 días.', icon: MessageSquare },
];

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

type Tab = 'pasos' | 'beneficios' | 'preguntas';
const TABS: { id: Tab; label: string }[] = [
  { id: 'pasos', label: 'Cómo comprar' },
  { id: 'beneficios', label: 'Beneficios' },
  { id: 'preguntas', label: 'Preguntas' },
];

/**
 * "Cómo funciona": pasos, beneficios y preguntas frecuentes en una sola
 * sección con pestañas (antes eran tres secciones seguidas que alargaban
 * mucho la página). El enlace "Preguntas frecuentes" del pie lleva a
 * #ayuda y abre directamente la pestaña de preguntas.
 */
const HowItWorksSection = () => {
  const { user } = useAuth();
  const location = useLocation();
  const whatsappNumber = useBusinessWhatsAppNumber();
  const [tab, setTab] = useState<Tab>('pasos');

  useEffect(() => {
    if ((location.state as { scrollTo?: string } | null)?.scrollTo === 'ayuda') setTab('preguntas');
  }, [location.state]);

  const launchTour = () => {
    // driver.js (+ su CSS) es pesado: se carga recién cuando alguien pide
    // repetir el tutorial.
    const userId = user?.id ?? null;
    const pathname = location.pathname;
    void import('@/components/onboarding/siteTour').then(({ launchSiteTour }) => launchSiteTour(userId, pathname));
  };

  return (
    <section id="how-it-works" className="py-12 scroll-mt-24">
      <div className="container mx-auto px-4">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Pago manual, sin sorpresas</div>
            <h2 className="mt-2 font-display text-3xl font-bold leading-tight text-white md:text-4xl">
              Cómo funciona
            </h2>
          </div>
          <button
            type="button"
            onClick={launchTour}
            className="flex items-center gap-1.5 rounded-full border border-[#283042] px-4 py-2 text-[13px] font-semibold text-[#cbd5e1] transition-colors hover:bg-white/5 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Repetir tutorial
          </button>
        </div>

        <div id="ayuda" className="scroll-mt-24 overflow-hidden rounded-2xl border border-[#1c2230] bg-[#0b0e15]">
          <div role="tablist" aria-label="Cómo funciona" className="flex border-b border-[#1c2230]">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`relative flex-1 px-2 py-3.5 text-[13px] font-semibold transition-colors sm:text-sm ${
                  tab === t.id ? 'text-white' : 'text-[#647086] hover:text-[#cbd5e1]'
                }`}
              >
                {t.label}
                {tab === t.id && <span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-[#1a8cff]" />}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="p-4 sm:p-6">
            {tab === 'pasos' && (
              <>
                <ol className="grid gap-3 md:grid-cols-3 md:gap-4">
                  {STEPS.map((step, i) => (
                    <li key={step.title} className="flex gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[rgba(26,140,255,0.3)] bg-[rgba(26,140,255,0.12)] font-display text-sm font-bold text-[#5aaeff]">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-display text-[15px] font-semibold text-white">{step.title}</h3>
                        <p className="mt-0.5 text-[13px] leading-5 text-[#98a1b3]">{step.desc}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#1c2230] pt-4" aria-label="Métodos de pago">
                  {PAYMENT_METHODS.map((m) => (
                    <span key={m} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs text-[#98a1b3]">
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      {m}
                    </span>
                  ))}
                </div>
              </>
            )}

            {tab === 'beneficios' && (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {BENEFITS.map(({ title, desc, icon: Icon }) => (
                  <li key={title} className="flex gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[rgba(26,140,255,0.12)] text-[#5aaeff]">
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{title}</p>
                      <p className="mt-0.5 text-[13px] leading-5 text-[#98a1b3]">{desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {tab === 'preguntas' && (
              <>
                <div className="-mt-2">
                  {QUESTIONS.map((item, i) => (
                    <details key={item.q} className="group border-b border-[#1c2230]" open={i === 0}>
                      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
                        {item.q}
                        <Plus className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-45" />
                      </summary>
                      <p className="pb-4 text-[13px] leading-5 text-[#98a1b3]">{item.a}</p>
                    </details>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-[#98a1b3]">¿Otra duda? Te respondemos de 9:00 am a 10:00 pm.</p>
                  <a
                    href={getWhatsAppUrl(getWhatsAppSupportMessage(), whatsappNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Escribir a soporte
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default HowItWorksSection;

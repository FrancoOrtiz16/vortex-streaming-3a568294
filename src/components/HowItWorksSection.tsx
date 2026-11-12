import { Check, RotateCcw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

const STEPS = [
  {
    title: 'Elige y añade al carrito',
    desc: 'Arma tu pedido con perfiles, combos o recargas. Los precios se muestran en USD y en Bs. del día.',
    number: '01',
  },
  {
    title: 'Paga y sube tu comprobante',
    desc: 'Pago Móvil, Binance, Zelle o transferencia. Pagas por fuera y subes la captura desde el checkout.',
    number: '02',
  },
  {
    title: 'Recibe tus credenciales',
    desc: 'Verificamos el pago y en 20–30 min tienes correo, contraseña, perfil y PIN en tu panel.',
    number: '03',
  },
];

// Los mismos canales que se mencionan en el paso 2.
const PAYMENT_METHODS = ['Pago Móvil', 'Transferencia en Bs.', 'Binance', 'Zelle'];

const HowItWorksSection = () => {
  const { user } = useAuth();
  const location = useLocation();

  return (
    <section id="how-it-works" className="py-14">
      <div className="container mx-auto px-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between mb-8">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Pago manual, sin sorpresas</div>
            <h2
              className="mt-3 font-display text-3xl md:text-4xl font-bold leading-tight"
              style={{
                color: '#ffffff',
                textShadow: '0 0 14px rgba(255,255,255,0.08)',
              }}
            >
              Cómo funciona en{' '}
              <span
                style={{
                  fontFamily: 'Space Grotesk, sans-serif',
                  fontSize: 'inherit',
                  lineHeight: 'inherit',
                  color: '#1A8CFF',
                  fontWeight: 700,
                  textShadow: '0 0 20px rgba(26,140,255,0.55), 0 0 40px rgba(26,140,255,0.25)',
                }}
              >
                3 pasos
              </span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <button className="rounded-full border border-[#374151] bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10">
              Empezar mi pedido
            </button>
            <button
              type="button"
              onClick={() => {
                // driver.js (+ su CSS) es pesado y esta sección se renderiza
                // siempre en la home (no es lazy) — se difiere del bundle
                // inicial hasta que alguien realmente pide repetir el tour.
                const userId = user?.id ?? null;
                const pathname = location.pathname;
                void import('@/components/onboarding/siteTour').then(({ launchSiteTour }) => launchSiteTour(userId, pathname));
              }}
              className="flex items-center gap-1.5 rounded-full border border-[#374151] bg-transparent px-5 py-3 text-sm font-semibold text-[#cbd5e1] transition-colors hover:bg-white/5 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Repetir tutorial
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {STEPS.map((item) => (
            <div key={item.number} className="rounded-2xl border border-white/10 bg-[#0b0e15] p-6">
              <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl border border-[rgba(26,140,255,0.3)] bg-[rgba(26,140,255,0.12)] font-display text-[15px] font-bold text-[#5aaeff]">
                {item.number}
              </div>
              <h3 className="mb-1.5 font-display text-lg font-semibold text-white">{item.title}</h3>
              <p className="text-sm text-[#98a1b3] leading-6">{item.desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2" aria-label="Métodos de pago">
          {PAYMENT_METHODS.map((m) => (
            <span key={m} className="inline-flex h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 text-[13px] text-[#98a1b3]">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              {m}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
};

export default HowItWorksSection;

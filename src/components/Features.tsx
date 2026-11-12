import { CreditCard, Key, RefreshCw, MessageSquare } from 'lucide-react';

const ITEMS = [
  {
    title: 'Pago verificado a mano',
    desc: 'Cada comprobante lo revisa una persona antes de entregar.',
    icon: CreditCard,
  },
  {
    title: 'Credenciales en tu panel',
    desc: 'Correo, contraseña, perfil y PIN siempre disponibles.',
    icon: Key,
  },
  {
    title: 'Garantía de reemplazo',
    desc: 'Si el perfil falla, lo reponemos durante toda la vigencia.',
    icon: RefreshCw,
  },
  {
    title: 'Soporte por WhatsApp',
    desc: 'Respuesta de 9:00 am a 10:00 pm, los 7 días.',
    icon: MessageSquare,
  },
];

const FeatureCard = ({ title, desc, Icon }: { title: string; desc: string; Icon: any }) => (
  <div className="p-6 bg-[#0b0e15]">
    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[rgba(26,140,255,0.12)] text-[#5aaeff] mb-3">
      <Icon className="w-5 h-5" />
    </div>
    <div className="font-semibold text-sm text-white">{title}</div>
    <div className="text-muted-foreground text-sm mt-1">{desc}</div>
  </div>
);

const Features = () => {
  return (
    <section className="py-12" aria-labelledby="features-heading">
      <div className="container mx-auto px-4">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Beneficios de Vortex</div>
        <h2 id="features-heading" className="mt-3 mb-6 font-display text-3xl md:text-4xl font-bold leading-tight text-white">
          Compras con respaldo
        </h2>
        {/* Un solo panel dividido en 4 celdas (gap-px sobre fondo de borde). */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10">
          {ITEMS.map((it) => (
            <FeatureCard key={it.title} title={it.title} desc={it.desc} Icon={it.icon} />
          ))}
        </div>
      </div>
    </section>
  );
};

export default Features;

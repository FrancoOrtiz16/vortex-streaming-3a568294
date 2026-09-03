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
  <div className="p-6 rounded-2xl bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.03)]">
    <div className="flex items-start gap-4">
      <div className="w-10 h-10 rounded-md flex items-center justify-center bg-[rgba(106,165,250,0.12)] text-[#6BA5FA]">
        <Icon className="w-5 h-5" />
      </div>

      <div>
        <div className="font-semibold text-sm">{title}</div>
        <div className="text-muted-foreground text-sm mt-1 max-w-[240px]">{desc}</div>
      </div>
    </div>
  </div>
);

const Features = () => {
  return (
    <section className="py-12" aria-labelledby="features-heading">
      <div className="container mx-auto px-4">
        <h2 id="features-heading" className="sr-only">
          Beneficios de Vortex Streaming
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {ITEMS.map((it) => (
            <FeatureCard key={it.title} title={it.title} desc={it.desc} Icon={it.icon} />
          ))}
        </div>
      </div>
    </section>
  );
};

export default Features;

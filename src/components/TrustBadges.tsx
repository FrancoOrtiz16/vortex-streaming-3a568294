import { Shield, Key, RefreshCw, MessageSquare } from 'lucide-react';

const TRUST_ITEMS = [
  { icon: Shield, title: 'Pago verificado a mano', body: 'Cada comprobante lo revisa una persona antes de entregar.' },
  { icon: Key, title: 'Credenciales en tu panel', body: 'Correo, contraseña, perfil y PIN siempre disponibles.' },
  { icon: RefreshCw, title: 'Garantía de reemplazo', body: 'Si el perfil falla, lo reponemos durante toda la vigencia.' },
  { icon: MessageSquare, title: 'Soporte por WhatsApp', body: 'Respuesta de 9:00 am a 10:00 pm, los 7 días.' },
];

const TrustBadges = () => (
  <section className="vx-wrap vx-sec-tight">
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {TRUST_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.title}
            className="flex flex-col gap-2.5 rounded-[16px] p-5"
            style={{ border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.05)' }}
          >
            <span
              className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px]"
              style={{ background: 'rgba(26,111,255,0.12)', color: '#60a5fa' }}
            >
              <Icon size={17} />
            </span>
            <b className="text-[14px] font-semibold text-white">{item.title}</b>
            <p className="text-[12.5px] leading-[1.55]" style={{ color: 'hsl(220 10% 55%)' }}>
              {item.body}
            </p>
          </div>
        );
      })}
    </div>
  </section>
);

export default TrustBadges;

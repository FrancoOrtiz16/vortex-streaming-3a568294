import { Shield, Key, RefreshCw, MessageSquare } from 'lucide-react';

const TRUST_ITEMS = [
  {
    icon: Shield,
    title: 'Pago verificado a mano',
    body: 'Cada comprobante lo revisa una persona antes de entregar.',
  },
  {
    icon: Key,
    title: 'Credenciales en tu panel',
    body: 'Correo, contraseña, perfil y PIN siempre disponibles.',
  },
  {
    icon: RefreshCw,
    title: 'Garantía de reemplazo',
    body: 'Si el perfil falla, lo reponemos durante toda la vigencia.',
  },
  {
    icon: MessageSquare,
    title: 'Soporte por WhatsApp',
    body: 'Respuesta de 9:00 am a 10:00 pm, los 7 días.',
  },
];

const TrustBadges = () => {
  return (
    <section className="container mx-auto px-4" style={{ padding: '44px 16px' }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {TRUST_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="flex flex-col gap-2.5 rounded-2xl"
              style={{
                padding: '20px',
                borderRadius: '16px',
                border: '1px solid rgba(255,255,255,0.06)',
                background: 'rgba(255,255,255,0.025)',
              }}
            >
              <span
                className="flex items-center justify-center rounded-lg"
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: 'rgba(26,111,255,0.12)',
                  color: '#60a5fa',
                }}
              >
                <Icon size={17} />
              </span>
              <b className="text-sm font-semibold text-white">{item.title}</b>
              <p className="m-0 text-[12.5px] leading-[1.55]" style={{ color: '#7f8694' }}>
                {item.body}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default TrustBadges;

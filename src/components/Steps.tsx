const STEPS = [
  {
    number: '01',
    title: 'Elige y añade al carrito',
    body: 'Arma tu pedido con perfiles, combos o recargas. Los precios se muestran en USD y en Bs. del día.',
  },
  {
    number: '02',
    title: 'Paga y sube tu comprobante',
    body: 'Pago Móvil, Binance, Zelle o transferencia. Pagas por fuera y subes la captura desde el checkout.',
  },
  {
    number: '03',
    title: 'Recibe tus credenciales',
    body: 'Verificamos el pago y en 20–30 min tienes correo, contraseña, perfil y PIN en tu panel.',
  },
];

const Steps = () => {
  const scrollToCatalog = () => {
    const el = document.getElementById('catalogo');
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 90;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  return (
    <section id="como" className="container mx-auto px-4" style={{ padding: '56px 16px' }}>
      <div className="flex flex-wrap items-end justify-between gap-6 mb-6">
        <div>
          <span className="text-[9px] font-semibold uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>
            Pago manual, sin sorpresas
          </span>
          <h2 className="font-display font-bold text-2xl mt-2" style={{ letterSpacing: '-0.02em', color: '#fff' }}>
            Cómo funciona en <span className="neon-text">3 pasos</span>
          </h2>
          <p className="mt-1.5 text-xs" style={{ color: '#7f8694' }}>
            No usamos pasarela de pago: por eso te contamos exactamente qué pasa después de que pagas.
          </p>
        </div>
        <button
          onClick={scrollToCatalog}
          className="inline-flex items-center h-[34px] px-4 rounded-[12px] border font-semibold text-xs whitespace-nowrap transition-colors duration-150 hover:bg-white/5"
          style={{ borderColor: '#2b303a', color: '#e9eaec' }}
        >
          Empezar mi pedido
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {STEPS.map((step) => (
          <div
            key={step.number}
            className="relative"
            style={{
              padding: '22px 20px',
              borderRadius: '20px',
              border: '1px solid rgba(255,255,255,0.06)',
              background: 'rgba(255,255,255,0.025)',
            }}
          >
            <span
              className="font-display font-bold block"
              style={{
                fontSize: '32px',
                lineHeight: 1,
                background: 'linear-gradient(135deg, #1a8cff, #4da6ff)',
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
              }}
            >
              {step.number}
            </span>
            <h4 className="font-semibold text-[15px] mt-2.5 mb-1.5" style={{ color: '#fff' }}>
              {step.title}
            </h4>
            <p className="text-[12px]" style={{ lineHeight: 1.6, color: 'hsl(220 10% 55%)' }}>
              {step.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default Steps;

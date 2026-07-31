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
        <div className="max-w-2xl">
          <span className="text-[10px] font-semibold uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>
            Pago manual, sin sorpresas
          </span>
          <h2 className="font-display font-bold text-3xl sm:text-4xl mt-3" style={{ letterSpacing: '-0.02em', color: '#fff' }}>
            Cómo funciona en <span className="neon-text">3 pasos</span>
          </h2>
          <p className="mt-3 text-sm max-w-xl" style={{ color: 'rgba(255,255,255,0.65)' }}>
            No usamos pasarela de pago: por eso te contamos exactamente qué pasa después de que pagas.
          </p>
        </div>

        <button
          onClick={scrollToCatalog}
          className="inline-flex items-center h-[38px] px-4 rounded-[14px] border border-white/10 text-sm font-semibold text-white/90 hover:bg-white/5 transition-colors duration-150"
        >
          Empezar mi pedido
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {STEPS.map((step) => (
          <div
            key={step.number}
            className="rounded-[20px] border border-white/10 bg-white/5 p-6"
            style={{ background: 'linear-gradient(165deg, rgba(255,255,255,.04), rgba(255,255,255,.01))' }}
          >
            <span
              className="font-display font-bold block"
              style={{
                fontSize: '34px',
                lineHeight: 1,
                color: 'rgba(255,255,255,0.1)',
              }}
            >
              {step.number}
            </span>
            <h4 className="font-semibold text-[16px] mt-4 mb-2" style={{ color: '#fff' }}>
              {step.title}
            </h4>
            <p className="text-[13px] leading-[1.6]" style={{ color: 'rgba(255,255,255,0.75)' }}>
              {step.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default Steps;

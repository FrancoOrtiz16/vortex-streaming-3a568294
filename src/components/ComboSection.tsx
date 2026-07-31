import { Gift, Sparkles, ShieldCheck } from 'lucide-react';

const COMBOS = [
  {
    title: 'Combo Netflix + Spotify',
    description: 'Todo el entretenimiento que necesitas con entrega rápida y soporte WhatsApp.',
    icon: Sparkles,
  },
  {
    title: 'Combo Gaming + Recarga',
    description: 'Accede a juegos, recargas y saldo desde un solo pedido.',
    icon: Gift,
  },
  {
    title: 'Combo Premium Total',
    description: 'Planes con garantía, facturación clara y precio en dólares y bolívares.',
    icon: ShieldCheck,
  },
];

const ComboSection = () => {
  return (
    <section className="container mx-auto px-4 py-16">
      <div className="mx-auto max-w-5xl">
        <div className="rounded-[32px] border border-white/10 bg-white/5 p-8 md:p-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <span className="text-[10px] uppercase tracking-[0.28em] text-emerald-300">
                Combos seleccionados
              </span>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-bold text-white">
                Ahorra más con nuestros combos listos para pedir
              </h2>
              <p className="mt-3 text-sm text-slate-400 max-w-xl">
                Descubre paquetes de servicios diseñados para streaming, gaming y recargas con precio en USD y el equivalente en Bs. actualizado.
              </p>
            </div>
            <a
              href="#catalogo"
              className="inline-flex items-center justify-center rounded-[14px] bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 hover:bg-primary/90 transition-colors"
            >
              Ver combos
            </a>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {COMBOS.map((combo) => {
              const Icon = combo.icon;
              return (
                <div
                  key={combo.title}
                  className="rounded-[22px] border border-white/10 bg-[#0b1220] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.22)]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-sky-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-white">{combo.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-400">{combo.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

export default ComboSection;

export function SubscriptionPageHeading({ error }: { error?: string | null }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Día a día</p>
      <h1 className="mt-1.5 font-display text-2xl font-bold text-white sm:text-[28px]">Suscripciones</h1>
      <p className="mt-0.5 text-[13px] text-[#98a1b3]">Aprueba pagos, controla vencimientos y avisa a tus clientes.</p>
      {error && <p role="alert" className="mt-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{error}</p>}
    </div>
  );
}

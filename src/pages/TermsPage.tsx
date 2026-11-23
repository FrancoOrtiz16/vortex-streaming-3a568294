import { Link } from 'react-router-dom';
import { useServices } from '@/hooks/useServices';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useTermsText } from '@/hooks/useTermsText';
import { useSEO } from '@/hooks/useSEO';
import logo from '@/assets/vortex-logo.png';

const TermsPage = () => {
  const { termsText, loading } = useTermsText();
  // Términos propios de cada servicio (Admin → Inventario), agrupados por
  // producto; solo los que tienen texto propio.
  const { services } = useServices();
  const serviceTerms = (() => {
    const map = new Map<string, string>();
    services.forEach((svc) => {
      const text = svc.terms?.trim();
      if (!text) return;
      const label = svc.group_name || svc.name;
      if (!map.has(label)) map.set(label, text);
    });
    return Array.from(map.entries()).sort(([x], [y]) => x.localeCompare(y));
  })();

  useSEO({
    title: 'Términos y Condiciones | Vortex',
    description: 'Consulta las condiciones de uso, pagos y atención para los servicios del catálogo digital de Vortex.',
    path: '/terminos',
  });

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 relative">
      <div className="absolute top-1/3 left-1/3 w-80 h-80 rounded-full bg-neon/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/3 right-1/3 w-60 h-60 rounded-full bg-gold/5 blur-[100px] pointer-events-none" />

      <div className="w-full max-w-2xl glass rounded-2xl p-8 relative z-10">
        <Link to="/" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver
        </Link>

        <div className="flex items-center gap-2.5 mb-5">
          <img src={logo} alt="Vortex Streaming" className="w-9 h-9 rounded-lg object-contain" />
          <div className="leading-tight">
            <div className="font-display font-bold text-sm">VORTEX</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Streaming</div>
          </div>
        </div>

        <h1 className="font-display font-bold text-2xl mb-6">Términos y Condiciones</h1>

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
            {termsText || 'Términos y condiciones no disponibles aún.'}
          </div>
        )}

        {serviceTerms.length > 0 && (
          <section className="mt-8">
            <h2 className="font-display text-lg font-bold">Términos por servicio</h2>
            <p className="mt-1 text-sm text-muted-foreground">Cada servicio tiene además sus propias condiciones.</p>
            <div className="mt-4 space-y-3">
              {serviceTerms.map(([label, text]) => (
                <div key={label} className="rounded-2xl border border-[#283042] bg-white/[0.02] px-4 py-3">
                  <h3 className="text-sm font-semibold text-white">{label}</h3>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{text}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

export default TermsPage;

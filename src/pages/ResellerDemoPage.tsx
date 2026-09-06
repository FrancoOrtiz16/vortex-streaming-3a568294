import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useSEO } from '@/hooks/useSEO';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerDemoPrices from '@/hooks/useResellerDemoPrices';
import { formatBs, formatUsd, uniqueInOrder } from '@/components/reseller/resellerCatalogMessage';
import logo from '@/assets/vortex-logo.png';

/**
 * Página pública (sin login) para compartir como enlace directo y atraer
 * nuevos resellers: muestra los precios de reseller ya configurados. Si
 * deciden registrarse desde acá, el registro es el mismo de siempre (cliente
 * particular) — el CTA los manda a /auth?intent=reseller para que, tras
 * crear la cuenta, AuthPage les muestre el aviso de escribir a soporte por
 * WhatsApp y activarlos como resellers.
 */
const ResellerDemoPage = () => {
  useSEO({
    title: 'Precios para Resellers | Vortex Streaming',
    description: 'Conoce los precios especiales para resellers de Vortex Streaming y regístrate para empezar a revender.',
    path: '/hazte-reseller',
  });

  const { rate } = useCurrency();
  const { rows, loading } = useResellerDemoPrices(true);
  const categories = uniqueInOrder(rows.map((row) => row.categoryName));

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

        <h1 className="font-display font-bold text-2xl mb-1">Precios para Resellers</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Así de bajo te dejamos los precios si revendes con nosotros. Esta es una vista de ejemplo.
        </p>

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            Aún no hay precios de reseller configurados para mostrar.
          </p>
        ) : (
          <div className="space-y-4">
            {categories.map((categoryName) => {
              const categoryRows = rows.filter((row) => row.categoryName === categoryName);

              return (
                <div key={categoryName} className="space-y-1.5">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">{categoryName}</h2>
                  <div className="overflow-hidden rounded-xl border border-border">
                    <table className="w-full text-left text-sm">
                      <tbody>
                        {categoryRows.map((row, index) => (
                          <Fragment key={row.serviceId}>
                            <tr className={index > 0 ? 'border-t border-border' : ''}>
                              <td className="px-3 py-2.5 text-foreground">
                                {row.serviceName}
                                {row.durationLabel && (
                                  <span className="ml-1.5 text-[11px] text-muted-foreground">({row.durationLabel})</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <span className="text-[11px] text-muted-foreground line-through mr-1.5">
                                  {formatUsd(row.regularPrice)}
                                </span>
                                <span className="font-semibold text-primary">{formatUsd(row.resellerPrice)}</span>
                                <div className="text-[11px] text-muted-foreground">{formatBs(row.resellerPrice * rate)}</div>
                              </td>
                            </tr>
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-6 space-y-3 rounded-xl bg-secondary/60 p-4 text-center">
          <p className="text-xs text-muted-foreground">
            ¿Quieres revender con estos precios? Regístrate y luego escríbenos por WhatsApp para activar tu cuenta como reseller.
          </p>
          <Link
            to="/auth?intent=reseller"
            className="inline-flex w-full items-center justify-center rounded-xl gradient-neon py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
          >
            Registrarme
          </Link>
        </div>
      </div>
    </div>
  );
};

export default ResellerDemoPage;

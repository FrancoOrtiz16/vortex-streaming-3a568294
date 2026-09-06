import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerDemoPrices from '@/hooks/useResellerDemoPrices';
import { formatBs, formatUsd, uniqueInOrder } from '@/components/reseller/resellerCatalogMessage';

interface ResellerDemoDialogProps {
  children: React.ReactNode;
}

/**
 * Vista demo (sin necesidad de cuenta) para atraer nuevos resellers: muestra
 * los precios de reseller ya configurados en el catálogo. Si deciden
 * registrarse desde acá, el registro es el mismo de siempre (cliente
 * particular) — el CTA los manda a /auth?intent=reseller para que, tras
 * crear la cuenta, AuthPage les muestre el aviso de escribir a soporte por
 * WhatsApp y activarlos como resellers.
 */
export function ResellerDemoDialog({ children }: ResellerDemoDialogProps) {
  const [open, setOpen] = useState(false);
  const { rate } = useCurrency();
  const { rows, loading } = useResellerDemoPrices(open);
  const categories = uniqueInOrder(rows.map((row) => row.categoryName));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="glass border-border sm:rounded-2xl max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Precios para Resellers</DialogTitle>
          <DialogDescription>
            Así de bajo te dejamos los precios si revendes con nosotros. Esta es una vista de ejemplo.
          </DialogDescription>
        </DialogHeader>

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
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">{categoryName}</h3>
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

        <div className="mt-2 space-y-3 rounded-xl bg-secondary/60 p-4 text-center">
          <p className="text-xs text-muted-foreground">
            ¿Quieres revender con estos precios? Regístrate y luego escríbenos por WhatsApp para activar tu cuenta como reseller.
          </p>
          <DialogClose asChild>
            <Link
              to="/auth?intent=reseller"
              className="inline-flex w-full items-center justify-center rounded-xl gradient-neon py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
            >
              Registrarme
            </Link>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

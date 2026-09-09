import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
import { Copy, Loader2, MessageSquareText, PlayCircle } from 'lucide-react';
import { toast } from 'sonner';
import Header from '@/components/Header';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerGamingCatalogPrices from '@/hooks/useResellerGamingCatalogPrices';
import useResellerMessageTemplates from '@/hooks/useResellerMessageTemplates';
import { ResellerGamingCatalogPriceTable } from '@/components/reseller/ResellerGamingCatalogPriceTable';
import { ResellerMessageTemplatesDialog } from '@/components/reseller/ResellerMessageTemplatesDialog';
import { buildGamingPriceListBlock } from '@/components/reseller/resellerGamingCatalogMessage';
import { GAMING_PRICE_CATALOG_TEMPLATE_TYPES, renderMessageTemplate } from '@/components/reseller/resellerMessageTemplates';
import { launchResellerTour } from '@/components/onboarding/resellerTour';

export default function ResellerGamingPriceComparison() {
  useSEO({
    title: 'Comparativa de Precios Gaming | Vortex Streaming',
    description: 'Comparativa de precios de recargas de juegos para resellers de Vortex Streaming.',
    path: '/reseller/precios-gaming',
    noindex: true,
  });
  const { user, isReseller, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { rate } = useCurrency();
  const { rows, loading, saveSalePrice } = useResellerGamingCatalogPrices();
  const { templates, saveTemplate, resetTemplate } = useResellerMessageTemplates(user?.id);
  const [messagesDialogOpen, setMessagesDialogOpen] = useState(false);
  const [copying, setCopying] = useState(false);

  const handleCopy = useCallback(async () => {
    const priceListBlock = buildGamingPriceListBlock(rows, rate);

    if (!priceListBlock) {
      toast.error('Aún no has configurado ninguno de tus precios de venta.');
      return;
    }

    const message = renderMessageTemplate(templates.gaming_price_catalog, {
      lista_precios: priceListBlock,
      tasa: rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    });

    setCopying(true);
    try {
      await navigator.clipboard.writeText(message);
      toast.success('Precios copiados al portapapeles');
    } catch (error) {
      console.error('[ResellerGamingPriceComparison] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    } finally {
      setCopying(false);
    }
  }, [rows, rate, templates]);

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-white">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!isReseller) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="flex flex-1 items-center justify-center px-4 text-center text-white">
          <p className="text-sm text-slate-400">No tienes permiso para ver esta sección.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex-1 px-4 py-6 text-white sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1180px] space-y-5">
          <section id="tour-reseller-price-intro" className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.35em] text-[#60A5FA] sm:text-[11px]">
                  Panel de reseller
                </p>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Comparativa de precios · Gaming
                </h1>
                <p className="mt-1.5 max-w-xl text-xs text-slate-400 sm:text-sm">
                  Compara el precio que te configuramos contra el precio con el que revendes cada recarga gaming. Tus
                  precios se guardan automáticamente y se convierten a bolívares con la tasa del día ({rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => launchResellerTour(navigate, user?.id ?? null, 'precios-gaming')}
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
                >
                  <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Repetir tutorial
                </button>
                <button
                  type="button"
                  onClick={() => setMessagesDialogOpen(true)}
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
                >
                  <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                  Editar mensaje
                </button>
                <button
                  id="tour-reseller-price-copy"
                  type="button"
                  onClick={handleCopy}
                  disabled={copying}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  {copying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Copiar precios
                </button>
              </div>
            </div>
          </section>

          <div id="tour-reseller-price-table">
            <ResellerGamingCatalogPriceTable rows={rows} exchangeRate={rate} onSave={saveSalePrice} />
          </div>
        </div>
      </main>

      <ResellerMessageTemplatesDialog
        open={messagesDialogOpen}
        onOpenChange={setMessagesDialogOpen}
        templates={templates}
        saveTemplate={saveTemplate}
        resetTemplate={resetTemplate}
        types={GAMING_PRICE_CATALOG_TEMPLATE_TYPES}
      />
    </div>
  );
}

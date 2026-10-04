import { Loader2 } from 'lucide-react';
import { useSEO } from '@/hooks/useSEO';
import Header from '@/components/Header';
import { useAuth } from '@/hooks/useAuth';
import { ResellerRankingCard } from '@/components/reseller/ResellerRankingCard';

export default function ResellerRanking() {
  useSEO({
    title: 'Ranking de Resellers | Vortex Streaming',
    description: 'Ranking mensual de ventas de los resellers de Vortex Streaming.',
    path: '/reseller/ranking',
    noindex: true,
  });
  const { isReseller, loading: authLoading } = useAuth();

  if (authLoading) {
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
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">Ranking de Resellers</h1>
            <p className="mt-1.5 text-xs text-slate-400 sm:text-sm">
              Quién vendió más en el mes. Solo se muestran puestos y cantidad de ventas.
            </p>
          </div>
          <ResellerRankingCard />
        </div>
      </main>
    </div>
  );
}

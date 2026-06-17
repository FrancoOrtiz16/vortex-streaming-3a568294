import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';

type ProfitType = 'perfil' | 'cuenta' | null;

export const useProfitCalculation = (
  serviceName: string,
  salePrice: number,
  credentialEmail?: string
) => {
  const [providerCost, setProviderCost] = useState<number | null>(null);
  const [profit, setProfit] = useState<number | null>(null);
  const [profitType, setProfitType] = useState<ProfitType>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    const calc = async () => {
      setLoading(true);
      setProviderCost(null);
      setProfit(null);
      setProfitType(null);

      try {
        const { data: pcData, error: pcError } = await supabase
          .from('provider_costs')
          .select('*')
          .ilike('service_name', serviceName)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();

        if (pcError) {
          console.error('[useProfitCalculation] provider_costs error:', pcError);
          if (mounted) setLoading(false);
          return;
        }

        if (!pcData) {
          if (mounted) setLoading(false);
          return;
        }

        const tipo = (pcData as any).tipo as string | undefined;
        const tipoLower = String(tipo ?? '').toLowerCase();

        if (tipoLower === 'perfil' || tipoLower === 'profile') {
          const cost = Number((pcData as any).cost_per_profile ?? null);
          const computedProviderCost = Number.isFinite(cost) ? cost : null;
          const computedProfit = computedProviderCost !== null ? salePrice - computedProviderCost : null;
          if (mounted) {
            setProviderCost(computedProviderCost);
            setProfit(computedProfit);
            setProfitType('perfil');
          }
        } else if (tipoLower === 'cuenta' || tipoLower === 'account') {
          const accountEmail = (pcData as any).account_email as string | null;
          if (!accountEmail) {
            if (mounted) {
              setProviderCost(null);
              setProfit(null);
              setProfitType(null);
            }
          } else {
            const { data: subsData, error: subsError } = await supabase
              .from('subscriptions')
              .select('id', { count: 'exact', head: false })
              .eq('credential_email', accountEmail)
              .eq('status', 'active');

            if (subsError) {
              console.error('[useProfitCalculation] subscriptions count error:', subsError);
              if (mounted) setLoading(false);
              return;
            }

            let count = 0;
            if (Array.isArray(subsData)) count = subsData.length;

            const rawCost = Number((pcData as any).cost_per_account ?? null);
            const validRawCost = Number.isFinite(rawCost) ? rawCost : null;

            let computedProviderCost: number | null = null;
            if (validRawCost !== null && count > 0) {
              computedProviderCost = validRawCost / count;
            }

            const computedProfit = computedProviderCost !== null ? salePrice - computedProviderCost : null;
            if (mounted) {
              setProviderCost(computedProviderCost);
              setProfit(computedProfit);
              setProfitType('cuenta');
            }
          }
        } else {
          if (mounted) {
            setProviderCost(null);
            setProfit(null);
            setProfitType(null);
          }
        }
      } catch (err) {
        console.error('[useProfitCalculation] error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    if (serviceName && typeof salePrice === 'number') {
      void calc();
    } else {
      setProviderCost(null);
      setProfit(null);
      setProfitType(null);
      setLoading(false);
    }

    return () => {
      mounted = false;
    };
  }, [serviceName, salePrice, credentialEmail]);

  return { providerCost, profit, profitType, loading } as const;
};

export default useProfitCalculation;

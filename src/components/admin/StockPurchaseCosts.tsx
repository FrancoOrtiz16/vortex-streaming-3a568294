import { useEffect, useState } from 'react';
import { DollarSign } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { DrawerField, DrawerSection } from './AdminDrawer';

type Cost = Database['public']['Functions']['admin_stock_costs']['Returns'][number];

export function StockPurchaseCosts({ accountId }: { accountId: string }) {
  const [profiles, setProfiles] = useState<{ id: string; name: string }[]>([]);
  const [costs, setCosts] = useState<Cost[]>([]);
  const [profileId, setProfileId] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [provider, setProvider] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [profileResult, costResult] = await Promise.all([
        supabase.rpc('admin_provider_profiles', { p_account: accountId }),
        supabase.rpc('admin_stock_costs', { p_account: accountId }),
      ]);
      if (!active) return;
      if (profileResult.data) setProfiles(profileResult.data);
      if (costResult.data) setCosts(costResult.data);
    };
    void load();
    return () => { active = false; };
  }, [accountId]);

  function select(id: string) {
    const cost = costs.find((row) => (row.profile_id ?? '') === id);
    setProfileId(id);
    setAmount(cost ? String(cost.amount) : '');
    setCurrency(cost?.currency ?? 'USD');
    setProvider(cost?.provider ?? '');
    setRate(cost ? String(cost.usd_rate) : '');
  }

  async function save() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_save_stock_cost', {
        p_account: accountId, p_profile: profileId || null, p_amount: Number(amount), p_currency: currency,
        p_usd_rate: currency === 'USD' || currency === 'USDT' ? 1 : Number(rate), p_provider: provider,
      });
      if (error) throw error;
      const { data } = await supabase.rpc('admin_stock_costs', { p_account: accountId });
      if (data) setCosts(data);
      toast.success('Costo de proveedor guardado');
    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudo guardar el costo');
    } finally {
      setBusy(false);
    }
  }

  const stored = costs.find((row) => (row.profile_id ?? '') === profileId);
  return (
    <DrawerSection title="Costo de proveedor" icon={DollarSign}>
      <DrawerField label="Compra" full>
        <select value={profileId} onChange={(event) => select(event.target.value)} disabled={busy}>
          <option value="">Cuenta completa</option>
          {profiles.map((row) => <option value={row.id} key={row.id}>Perfil directo · {row.name}</option>)}
        </select>
      </DrawerField>
      <DrawerField label="Proveedor" full>
        <input value={provider} onChange={(event) => setProvider(event.target.value)} maxLength={160} />
      </DrawerField>
      <DrawerField label="Monto pagado">
        <input type="number" min="0" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </DrawerField>
      <DrawerField label="Moneda">
        <input value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={5} />
      </DrawerField>
      {currency !== 'USD' && currency !== 'USDT' && (
        <DrawerField label="Valor en USD de una unidad de la moneda" full>
          <input type="number" min="0" step="any" value={rate} onChange={(event) => setRate(event.target.value)} />
        </DrawerField>
      )}
      <p className="full text-xs text-muted-foreground">
        {stored ? `Costo por perfil: ${Number(stored.unit_usd).toFixed(2)} USD` : 'Sin costo registrado'}
      </p>
      <button type="button" className="admin-btn full" onClick={() => void save()}
        disabled={busy || !amount || !provider.trim() || !/^[A-Z]{3,5}$/.test(currency)
          || (currency !== 'USD' && currency !== 'USDT' && !(Number(rate) > 0))}>Guardar costo</button>
    </DrawerSection>
  );
}

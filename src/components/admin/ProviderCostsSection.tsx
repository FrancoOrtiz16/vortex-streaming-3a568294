import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Save,
  X,
  ToggleLeft,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { ProviderAccountsSection } from './ProviderAccountsSection';

interface ProviderCost {
  id: string;
  service_name: string;
  cost_per_account: number;
  profiles_per_account: number;
  cost_per_profile: number;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  tipo: string;
}

interface ProviderCostForm {
  id?: string;
  service_name: string;
  cost_per_account: number;
  profiles_per_account: number;
  notes: string;
  is_active: boolean;
  tipo: string;
}

const emptyCost: ProviderCostForm = {
  service_name: '',
  cost_per_account: 0,
  profiles_per_account: 1,
  notes: '',
  is_active: true,
  tipo: 'account',
};

const formatMoney = (value: number) => `$${value.toFixed(2)}`;

export function ProviderCostsSection() {
  const [costs, setCosts] = useState<ProviderCost[]>([]);
  const [serviceOptions, setServiceOptions] = useState<string[]>([]);
  const [editing, setEditing] = useState<ProviderCostForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  // Save form to localStorage when editing changes
  useEffect(() => {
    if (editing) {
      try {
        localStorage.setItem('provider_cost_form_draft', JSON.stringify(editing));
      } catch (e) {}
    }
  }, [editing]);

  // Restore form draft on mount if formOpen was true
  useEffect(() => {
    try {
      const draft = localStorage.getItem('provider_cost_form_draft');
      const wasOpen = localStorage.getItem('provider_cost_form_open');
      if (draft && wasOpen === 'true') {
        setEditing(JSON.parse(draft));
        setFormOpen(true);
      }
    } catch (e) {}
  }, []);

  // Track formOpen in localStorage
  useEffect(() => {
    try {
      localStorage.setItem('provider_cost_form_open', String(formOpen));
    } catch (e) {}
  }, [formOpen]);

  const fetchCosts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('provider_costs')
      .select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, notes, is_active, created_at, tipo')
      .order('created_at', { ascending: false });

    if (error) {
      toast.error('Error cargando los costos de proveedor');
      setCosts([]);
    } else {
      setCosts((data as ProviderCost[]) || []);
    }
    setLoading(false);
  };

  const fetchServiceNames = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('name')
      .order('name', { ascending: true });

    if (!error && data) {
      const names = Array.from(new Set((data as { name: string }[]).map((item) => item.name).filter(Boolean)));
      setServiceOptions(names);
    }
  };

  useEffect(() => {
    fetchCosts();
    fetchServiceNames();
  }, []);

  const activeCosts = useMemo(() => costs.filter((cost) => cost.is_active), [costs]);

  const kpiStats = useMemo(() => {
    const count = activeCosts.length;
    const total = activeCosts.reduce((sum, cost) => sum + cost.cost_per_account, 0);
    const avg = activeCosts.length
      ? activeCosts.reduce((sum, cost) => sum + cost.cost_per_profile, 0) / activeCosts.length
      : 0;
    return { count, total, avg };
  }, [activeCosts]);

  const previewCostPerProfile = useMemo(() => {
    if (!editing) return 0;
    const profiles = editing.profiles_per_account || 1;
    const accountCost = editing.cost_per_account || 0;
    return profiles > 0 ? accountCost / profiles : 0;
  }, [editing]);

  const [newFormType, setNewFormType] = useState<'cost' | 'account' | null>(null);

  const openNewForm = () => {
    setNewFormType(null); // show choice
    setEditing({ ...emptyCost });
    setFormOpen(true);
  };

  const closeForm = () => {
    setEditing(null);
    setFormOpen(false);
    try {
      localStorage.removeItem('provider_cost_form_draft');
      localStorage.removeItem('provider_cost_form_open');
    } catch (e) {}
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.service_name.trim()) {
      toast.error('El nombre del servicio es obligatorio');
      return;
    }
    if (editing.profiles_per_account < 1) {
      toast.error('Perfiles por cuenta debe ser al menos 1');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        service_name: editing.service_name.trim(),
        cost_per_account: editing.cost_per_account,
        profiles_per_account: editing.tipo === 'profile' ? 1 : editing.profiles_per_account,
        notes: editing.notes || null,
        is_active: editing.is_active,
        tipo: editing.tipo,
      };

      if (editing.id) {
        const { error } = await supabase.from('provider_costs').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast.success('Costo actualizado correctamente');
      } else {
        const { error } = await supabase.from('provider_costs').insert(payload);
        if (error) throw error;
        toast.success('Costo guardado correctamente');
      }

      await fetchCosts();
      closeForm();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (cost: ProviderCost) => {
    setEditing({
      id: cost.id,
      service_name: cost.service_name,
      cost_per_account: cost.cost_per_account,
      profiles_per_account: cost.profiles_per_account,
      notes: cost.notes || '',
      is_active: cost.is_active,
      tipo: cost.tipo,
    });
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('provider_costs').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar el costo');
      return;
    }
    toast.success('Costo eliminado');
    fetchCosts();
  };

  const toggleActive = async (cost: ProviderCost) => {
    const { error } = await supabase
      .from('provider_costs')
      .update({ is_active: !cost.is_active })
      .eq('id', cost.id);

    if (error) {
      toast.error('Error al cambiar el estado');
      return;
    }
    fetchCosts();
  };

  return (
    <div>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Costos de Proveedor</h2>
          <p className="text-sm text-muted-foreground mt-1">Registra lo que pagas al proveedor por cada servicio</p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Nuevo costo</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 mb-6">
        <div className="admin-card">
          <div className="kpi-label">Servicios registrados</div>
          <div className="kpi-value">{kpiStats.count}</div>
        </div>
        <div className="admin-card">
          <div className="kpi-label">Costo total mensual</div>
          <div className="kpi-value">{formatMoney(kpiStats.total)}</div>
        </div>
        <div className="admin-card">
          <div className="kpi-label">Costo promedio por perfil</div>
          <div className="kpi-value">{formatMoney(kpiStats.avg)}</div>
        </div>
      </div>

      {formOpen && (
        <div className="mb-6 glass rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-semibold text-sm">
                {newFormType === 'account'
                  ? editing?.id
                    ? 'Editar cuenta de proveedor'
                    : 'Nueva cuenta de proveedor'
                  : editing?.id
                  ? 'Editar costo'
                  : 'Nuevo costo de proveedor'}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {newFormType === 'account'
                  ? 'Completa los datos para registrar la cuenta del proveedor.'
                  : 'Completa los datos para registrar el costo del proveedor.'}
              </p>
            </div>
            <button type="button" onClick={closeForm} className="p-2 rounded-lg hover:bg-secondary transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* choice selector when opening form */}
          {newFormType === null && !editing?.id && (
            <div className="flex gap-2 mb-4">
              <button
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
                onClick={() => setNewFormType('cost')}
              >
                Registrar costo
              </button>
              <button
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
                onClick={() => { setNewFormType('account'); setFormOpen(false); window.dispatchEvent(new CustomEvent('open-provider-account-form')); }}
              >
                Registrar cuenta de proveedor
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Servicio</label>
              <input
                value={editing?.service_name ?? ''}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, service_name: e.target.value }))
                }
                placeholder="Nombre del servicio"
                list="provider-cost-service-options"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
              <datalist id="provider-cost-service-options">
                {serviceOptions.map((service) => (
                  <option key={service} value={service} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Tipo de costo</label>
              <select
                value={editing?.tipo ?? 'account'}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, tipo: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                <option value="account">Cuenta completa (divido en perfiles)</option>
                <option value="profile">Perfil directo (pago por perfil)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Costo por cuenta al proveedor ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={editing?.cost_per_account ?? 0}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, cost_per_account: parseFloat(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </div>
            {editing?.tipo !== 'profile' && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Perfiles por cuenta</label>
              <input
                type="number"
                min="1"
                value={editing?.profiles_per_account ?? 1}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, profiles_per_account: Math.max(1, parseInt(e.target.value, 10) || 1) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </div>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Costo real por perfil ($)</label>
              <input
                type="text"
                readOnly
                value={formatMoney(previewCostPerProfile)}
                className="w-full px-3 py-2 rounded-xl bg-background/70 text-sm border border-border text-foreground cursor-not-allowed"
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Notas</label>
              <textarea
                rows={3}
                value={editing?.notes ?? ''}
                onChange={(e) =>
                  setEditing((prev) => prev && ({ ...prev, notes: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:bg-secondary transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="admin-table-card">
            <table className="w-full table-auto">
              <thead>
              <tr>
                <th>Servicio</th>
                <th>Tipo</th>
                <th>Costo/Cuenta</th>
                <th className="hidden md:table-cell">Perfiles</th>
                <th className="hidden md:table-cell">Costo/Perfil</th>
                <th className="hidden md:table-cell">Notas</th>
                <th>Acciones</th>
              </tr>
            </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  Cargando...
                </td>
              </tr>
            ) : costs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  No hay costos registrados.
                </td>
              </tr>
            ) : (
              costs.map((cost) => (
                <tr key={cost.id} className={cost.is_active ? '' : 'opacity-60'}>
                  <td className="font-medium text-foreground">{cost.service_name}</td>
                  <td>
                    <span
                      className="inline-flex px-2.5 py-1 rounded-full text-xs font-medium"
                      style={{
                        backgroundColor: cost.tipo === 'profile' ? 'rgba(34,197,94,0.12)' : 'rgba(26,111,255,0.12)',
                        color: cost.tipo === 'profile' ? '#4ade80' : '#60a5fa',
                      }}
                    >
                      {cost.tipo === 'profile' ? 'Perfil' : 'Cuenta'}
                    </span>
                  </td>
                  <td className="text-emerald-400 font-semibold">{formatMoney(cost.cost_per_account)}</td>
                  <td className="hidden md:table-cell text-center">{cost.tipo === 'profile' ? '—' : cost.profiles_per_account}</td>
                  <td className="hidden md:table-cell text-sky-400 font-semibold">{formatMoney(cost.cost_per_profile)}</td>
                  <td className="hidden md:table-cell max-w-[220px] truncate text-muted-foreground">{cost.notes || '—'}</td>
                  <td>
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => handleEdit(cost)}
                        className="icon-btn"
                        title="Editar costo"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleActive(cost)}
                        className="icon-btn"
                        title={cost.is_active ? 'Desactivar costo' : 'Activar costo'}
                      >
                        {cost.is_active ? <ToggleLeft className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(cost.id)}
                        className="icon-btn danger"
                        title="Eliminar costo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Provider accounts section (separate table) */}
      <div className="mt-6">
        <ProviderAccountsSection />
      </div>
    </div>
  );
}

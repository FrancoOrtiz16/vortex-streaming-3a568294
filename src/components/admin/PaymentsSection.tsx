import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Bitcoin, CreditCard, Plus, Save, Trash2, X, Pencil, Smartphone } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';

type PaymentMethod = Tables<'payment_methods'>;

const methodTypes = ['Zelle', 'Binance', 'Pago Móvil', 'PayPal', 'Transferencia'];

const getMethodIcon = (type: string) => {
  if (/binance/i.test(type)) return <Bitcoin className="w-4 h-4" />;
  if (/nequi/i.test(type)) return <Smartphone className="w-4 h-4" />;
  if (/pago\s*móvil|pago\s*movil/i.test(type)) return <Smartphone className="w-4 h-4" />;
  return <CreditCard className="w-4 h-4" />;
};

const getMethodColor = (type: string) => {
  if (/binance/i.test(type)) return '#f0b90b';
  if (/nequi/i.test(type)) return '#e040fb';
  if (/pago\s*móvil|pago\s*movil/i.test(type)) return '#22c55e';
  return '#1a6fff';
};

export function PaymentsSection() {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<PaymentMethod> | null>(null);

  const fetchMethods = async () => {
    const { data, error } = await supabase
      .from('payment_methods')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) { toast.error('Error cargando métodos de pago'); return; }
    setMethods((data as any) || []);
    setLoading(false);
  };

  useEffect(() => { fetchMethods(); }, []);

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.method_name || !editing.method_type || !editing.account_info) {
      toast.error('Completa todos los campos obligatorios');
      return;
    }

    if (editing.id) {
      const { error } = await supabase
        .from('payment_methods')
        .update({
          method_name: editing.method_name,
          method_type: editing.method_type,
          account_info: editing.account_info,
          instructions: editing.instructions,
          is_active: editing.is_active ?? true,
        })
        .eq('id', editing.id);
      if (error) { toast.error('Error actualizando'); return; }
    } else {
      const { error } = await supabase.from('payment_methods').insert({
        method_name: editing.method_name!,
        method_type: editing.method_type!,
        account_info: editing.account_info!,
        instructions: editing.instructions,
        is_active: editing.is_active ?? true,
        sort_order: methods.length,
      });
      if (error) { toast.error('Error creando método'); return; }
    }

    toast.success('Método de pago guardado');
    setEditing(null);
    fetchMethods();
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('payment_methods').delete().eq('id', id);
    if (error) { toast.error('Error eliminando'); return; }
    toast.success('Método eliminado');
    fetchMethods();
  };

  const activeCount = methods.filter(m => m.is_active).length;
  const inactiveCount = methods.length - activeCount;

  return (
    <div>
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 md:gap-0 mb-6">
        <div className="flex items-center gap-3">
          <CreditCard className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Ajustes de Pago</h2>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ method_name: '', method_type: 'Zelle', account_info: '', instructions: '', is_active: true })}
          className="w-full md:w-auto flex items-center justify-center md:justify-start gap-1.5 px-3 py-2 rounded-xl gradient-neon text-primary-foreground text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          Nuevo
        </button>
      </div>

      <div className="kpis">
        <MetricTile label="Métodos configurados" value={methods.length} />
        <MetricTile label="Métodos activos" value={activeCount} color="var(--admin-green)" />
        <MetricTile
          label="Métodos inactivos"
          value={inactiveCount}
          color="var(--admin-amber)"
          critical={inactiveCount > 0}
          hint={inactiveCount > 0 ? 'No visibles para el cliente' : undefined}
        />
      </div>

      {editing && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="glass rounded-xl p-5 mb-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-semibold text-sm">
              {editing.id ? 'Editar Método' : 'Nuevo Método de Pago'}
            </h3>
            <button type="button" onClick={() => setEditing(null)} className="p-1 rounded-lg hover:bg-secondary">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Nombre</label>
              <input
                value={editing.method_name || ''}
                onChange={e => setEditing(prev => ({ ...prev, method_name: e.target.value }))}
                placeholder="Ej: Zelle Principal"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Tipo</label>
              <select
                value={editing.method_type || 'Zelle'}
                onChange={e => setEditing(prev => ({ ...prev, method_type: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                {methodTypes.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Datos de Cuenta (número, email, dirección)
              </label>
              <input
                value={editing.account_info || ''}
                onChange={e => setEditing(prev => ({ ...prev, account_info: e.target.value }))}
                placeholder="correo@zelle.com o número de cuenta"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                Instrucciones de Pago
              </label>
              <textarea
                value={editing.instructions || ''}
                onChange={e => setEditing(prev => ({ ...prev, instructions: e.target.value }))}
                rows={3}
                placeholder="Instrucciones que verá el cliente al momento de pagar..."
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-neon text-primary-foreground text-xs font-semibold"
          >
            <Save className="w-3.5 h-3.5" />
            Guardar
          </button>
        </motion.div>
      )}

      <div className="space-y-2">
        {loading ? (
          <p className="text-muted-foreground text-sm">Cargando...</p>
        ) : methods.length === 0 ? (
          <div className="glass rounded-xl p-8 text-center text-muted-foreground text-sm">
            No hay métodos de pago configurados
          </div>
        ) : (
          methods.map((m, i) => (
            <motion.div
              key={m.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.05 }}
              className="group rounded-xl px-3 py-4 md:px-4 md:py-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
              style={{ background: 'var(--admin-surface)', border: '0.5px solid var(--admin-border)' }}
            >
              <div className="flex items-start gap-3 md:flex-row md:items-center min-w-0">
                <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center shrink-0" style={{ color: getMethodColor(m.method_type || '') }}>
                  {getMethodIcon(m.method_type || '')}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-display font-semibold text-sm text-white">{m.method_name}</h3>
                  <p className="text-xs mt-1 break-words" style={{ color: 'var(--admin-text-muted)' }}>{m.account_info}</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 md:justify-end">
                <span className={`status-chip ${m.is_active ? 'success' : 'danger'}`}>
                  {m.is_active ? 'Activo' : 'Inactivo'}
                </span>
                <div className="flex items-center gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => setEditing(m)}
                    title="Editar método"
                    aria-label={`Editar ${m.method_name}`}
                    className="icon-btn"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    title="Eliminar método"
                    aria-label={`Eliminar ${m.method_name}`}
                    className="icon-btn danger"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.div>
          ))
        )}
      </div>
    </div>
  );
}

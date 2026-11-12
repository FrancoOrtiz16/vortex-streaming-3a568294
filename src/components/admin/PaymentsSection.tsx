import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Bitcoin, CreditCard, Plus, Trash2, Pencil, Smartphone, ArrowUp, ArrowDown, Power, Copy } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { MetricTile } from './MetricTile';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import {
  serializePaymentDetails,
  deserializePaymentDetails,
  type StructuredPaymentFields,
} from '@/lib/paymentDetailsParser';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { buildPaymentMethodMessage } from '@/lib/paymentMethodMessage';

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

const handleCopyMessage = async (m: PaymentMethod) => {
  try {
    await navigator.clipboard.writeText(buildPaymentMethodMessage(m));
    toast.success(`Mensaje de ${m.method_name} copiado. Completá el monto antes de enviarlo.`);
  } catch (error) {
    console.error('[PaymentsSection] Clipboard copy failed:', error);
    toast.error('No se pudo copiar al portapapeles.');
  }
};

export function PaymentsSection() {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<PaymentMethod> | null>(null);
  const [detailFields, setDetailFields] = useState<StructuredPaymentFields>({});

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

  useRealtimeRefresh('admin-payment-methods', ['payment_methods'], () => {
    void fetchMethods();
  });


  const handleSave = async () => {
    if (!editing) return;
    const accountInfo = serializePaymentDetails(detailFields);
    if (!editing.method_name || !editing.method_type || !accountInfo) {
      toast.error('Completa el nombre, el tipo y al menos un dato de cuenta');
      return;
    }

    if (editing.id) {
      const { error } = await supabase
        .from('payment_methods')
        .update({
          method_name: editing.method_name,
          method_type: editing.method_type,
          account_info: accountInfo,
          instructions: editing.instructions,
          is_active: editing.is_active ?? true,
        })
        .eq('id', editing.id);
      if (error) { toast.error('Error actualizando'); return; }
    } else {
      const { error } = await supabase.from('payment_methods').insert({
        method_name: editing.method_name!,
        method_type: editing.method_type!,
        account_info: accountInfo,
        instructions: editing.instructions,
        is_active: editing.is_active ?? true,
        sort_order: methods.length,
      });
      if (error) { toast.error('Error creando método'); return; }
    }

    toast.success('Método de pago guardado');
    setEditing(null);
    setDetailFields({});
    fetchMethods();
  };

  const handleDelete = async (id: string) => {
    if (deletingIdsRef.current.has(id)) return;
    if (!window.confirm('¿Eliminar este método de pago? Esta acción no se puede deshacer.')) return;
    deletingIdsRef.current.add(id);
    try {
      const { error } = await supabase.from('payment_methods').delete().eq('id', id);
      if (error) { toast.error('Error eliminando'); return; }
      toast.success('Método eliminado');
      fetchMethods();
    } finally {
      deletingIdsRef.current.delete(id);
    }
  };

  const handleToggleActive = async (m: PaymentMethod) => {
    const next = !m.is_active;
    setMethods(prev => prev.map(x => (x.id === m.id ? { ...x, is_active: next } : x)));
    const { error } = await supabase.from('payment_methods').update({ is_active: next }).eq('id', m.id);
    if (error) {
      toast.error('Error actualizando el estado');
      fetchMethods();
      return;
    }
    toast.success(next ? `${m.method_name} activado` : `${m.method_name} desactivado`);
  };

  const handleMove = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= methods.length) return;
    const reordered = [...methods];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setMethods(reordered);
    const updates = reordered.map((m, i) =>
      supabase.from('payment_methods').update({ sort_order: i }).eq('id', m.id)
    );
    const results = await Promise.all(updates);
    if (results.some(r => r.error)) {
      toast.error('Error reordenando');
      fetchMethods();
      return;
    }
    toast.success('Orden actualizado');
  };

  const activeCount = methods.filter(m => m.is_active).length;
  const inactiveCount = methods.length - activeCount;

  return (
    <div>
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 md:gap-0 mb-6">
        <div className="flex items-center gap-3">
          <CreditCard className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Métodos de pago</h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing({ method_name: '', method_type: 'Zelle', account_info: '', instructions: '', is_active: true });
            setDetailFields({});
          }}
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

      <AdminDrawer
        open={!!editing}
        onOpenChange={(next) => { if (!next) { setEditing(null); setDetailFields({}); } }}
        title={editing?.id ? 'Editar Método' : 'Nuevo Método de Pago'}
        context={editing?.method_name || undefined}
        footer={
          <>
            <button type="button" onClick={handleSave} className="admin-btn primary">Guardar</button>
            <button type="button" onClick={() => { setEditing(null); setDetailFields({}); }} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (
          <>
          <DrawerSection icon={CreditCard} title="Datos del método">
            <DrawerField label="Nombre">
              <input
                value={editing.method_name || ''}
                onChange={e => setEditing(prev => ({ ...prev, method_name: e.target.value }))}
                placeholder="Ej: Zelle Principal"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Tipo">
              <select
                value={editing.method_type || 'Zelle'}
                onChange={e => setEditing(prev => ({ ...prev, method_type: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              >
                {methodTypes.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </DrawerField>
          </DrawerSection>

          <DrawerSection icon={CreditCard} title="Datos de cuenta">
            <DrawerField label="Titular">
              <input
                value={detailFields.holder || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, holder: e.target.value }))}
                placeholder="Nombre del titular"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Cédula / RIF">
              <input
                value={detailFields.cedula || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, cedula: e.target.value }))}
                placeholder="V-12345678"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Teléfono (si aplica)">
              <input
                value={detailFields.phone || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, phone: e.target.value }))}
                placeholder="04121234567"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Banco (si aplica)">
              <input
                value={detailFields.bank || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, bank: e.target.value }))}
                placeholder="Banesco"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Número de cuenta (si aplica)">
              <input
                value={detailFields.account || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, account: e.target.value }))}
                placeholder="0102-1234-5600-1234-5678"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Correo (si aplica)">
              <input
                value={detailFields.email || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, email: e.target.value }))}
                placeholder="correo@zelle.com"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
              />
            </DrawerField>
            <DrawerField label="Otros datos (opcional)" full>
              <textarea
                value={detailFields.extra || ''}
                onChange={e => setDetailFields(prev => ({ ...prev, extra: e.target.value }))}
                rows={2}
                placeholder="Cualquier otro dato que el cliente deba ver, uno por línea"
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Completá solo los campos que apliquen a este método — cada uno se le muestra al cliente por separado, con su propio botón de copiar.
              </p>
            </DrawerField>
          </DrawerSection>

          <DrawerSection icon={CreditCard} title="Otros ajustes">
            <DrawerField label="Instrucciones de Pago" full>
              <textarea
                value={editing.instructions || ''}
                onChange={e => setEditing(prev => ({ ...prev, instructions: e.target.value }))}
                rows={3}
                placeholder="Instrucciones que verá el cliente al momento de pagar..."
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors resize-none"
              />
            </DrawerField>
            <DrawerField label="Método activo" full>
              <div className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2 border border-border">
                <p className="text-[11px] text-muted-foreground">Si está apagado, el cliente no lo verá al pagar.</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={editing.is_active ?? true}
                  aria-label="Activar método de pago"
                  onClick={() => setEditing(prev => ({ ...prev, is_active: !(prev?.is_active ?? true) }))}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${(editing.is_active ?? true) ? 'bg-emerald-500' : 'bg-muted'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${(editing.is_active ?? true) ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </DrawerField>
          </DrawerSection>
          </>
        )}
      </AdminDrawer>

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
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!m.is_active}
                  aria-label={`${m.is_active ? 'Desactivar' : 'Activar'} ${m.method_name}`}
                  title={m.is_active ? 'Desactivar método' : 'Activar método'}
                  onClick={() => handleToggleActive(m)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${m.is_active ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25' : 'bg-red-500/15 text-red-400 hover:bg-red-500/25'}`}
                >
                  <Power className="w-3.5 h-3.5" />
                  {m.is_active ? 'Activo' : 'Inactivo'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyMessage(m)}
                  title="Copiar mensaje para el cliente con los datos de pago"
                  aria-label={`Copiar mensaje de ${m.method_name}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-white/10"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copiar
                </button>
                <div className="flex items-center gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => handleMove(i, -1)}
                    disabled={i === 0}
                    title="Subir"
                    aria-label={`Subir ${m.method_name}`}
                    className="icon-btn disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(i, 1)}
                    disabled={i === methods.length - 1}
                    title="Bajar"
                    aria-label={`Bajar ${m.method_name}`}
                    className="icon-btn disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(m);
                      setDetailFields(deserializePaymentDetails(m.account_info || ''));
                    }}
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

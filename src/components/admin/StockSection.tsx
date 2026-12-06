import { Fragment, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Pencil, Trash2, Copy, Eye, EyeOff, Plus, Send, KeyRound, Users, Search, ChevronDown, CalendarClock, FileText, DollarSign } from 'lucide-react';
import { getServiceStyles } from '@/lib/serviceStyles';
import { Switch } from '@/components/ui/switch';
import { AdminDrawer, DrawerSection, DrawerField } from './AdminDrawer';
import {
  getProviderAccountResyncConfirmMessage,
  getProviderAccountResyncFeedbackMessage,
} from './providerAccounts.utils';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { FilterChip } from './FilterChip';
import {
  emptyStockPurchase, isStockPurchaseValid, stockPurchaseDefaults, stockPurchaseValues,
  StockPurchaseCostFields, StockPurchaseCosts, withSupplierCost, type StockCostService, type StockPurchase, type StockSupplier,
} from './StockPurchaseCosts';
import { PendingAutomaticDeliveries } from './PendingAutomaticDeliveries';
import { ProviderAccountProfiles, StockProfileFields, type StockProfileDraft } from './ProviderAccountProfiles';
import { StoreProductsStockPanel } from './StoreProductsStockPanel';

interface ProviderAccount {
  id: string;
  service_name: string;
  credential_email: string;
  credential_password: string | null;
  provider_id: string | null;
  expiry_date: string | null;
  notes: string | null;
  created_at: string;
  total_profiles: number;
  force_available: boolean;
  /** Si está seteado, esta cuenta presta 2 cupos fijos más al SERVICIO del
   *  catálogo indicado acá (no necesariamente el mismo que "service_name" de
   *  esta cuenta) — ej. la cuenta de Netflix Perfil de elizabeth puede
   *  prestarle cupo al producto "Perfil Extra", que es un servicio distinto. */
  extra_profile_target_service: string | null;
  /** Correo del cliente que ocupa cada uno de esos 2 cupos extra (o null si está libre). */
  extra_profile_email_1: string | null;
  extra_profile_email_2: string | null;
}

interface AccountForm {
  id?: string;
  is_active?: boolean;
  service_name: string;
  credential_email: string;
  credential_password: string;
  provider_id?: string;
  expiry_date?: string | null;
  notes?: string;
  total_profiles: number;
  force_available: boolean;
  extra_profile_target_service: string;
  extra_profile_email_1: string;
  extra_profile_email_2: string;
}

interface ProviderStock {
  id: string;
  is_active?: boolean;
  credential_email: string;
  total_profiles: number;
  profiles_used: number;
  profiles_available: number;
  force_available: boolean;
  /** Pueden faltar si la migración de cupos extra todavía no se corrió en la base. */
  extra_profile_target_service?: string | null;
  extra_profile_email_1?: string | null;
  extra_profile_email_2?: string | null;
}

const daysDiffFromToday = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  const today = new Date();
  // normalize
  const diff = Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return diff;
};

// Métricas de stock derivadas de una cuenta + su fila de provider_stock:
// una sola definición usada por la tabla de escritorio y las tarjetas
// móviles, para que ambas vistas muestren siempre los mismos números.
// El cupo extra NO afecta el cupo propio de esta cuenta (es capacidad
// dedicada a otro servicio) — acá solo se muestra a modo informativo.
function getAccountStockDisplay(acc: ProviderAccount, stockData: ProviderStock | undefined) {
  const linked = stockData?.profiles_used || 0;
  const profilesUsed = stockData?.profiles_used ?? 0;
  const totalProfiles = stockData?.total_profiles ?? acc.total_profiles ?? 1;
  const expires = acc.expiry_date && daysDiffFromToday(acc.expiry_date);
  const profilesAvailable = stockData?.is_active === false || (typeof expires === 'number' && expires < 0)
    ? 0
    : Math.max(0, stockData?.profiles_available ?? (totalProfiles - profilesUsed));
  const isExhausted = profilesAvailable <= 0;
  const extraTargetService = stockData?.extra_profile_target_service ?? acc.extra_profile_target_service ?? null;
  const extraEmail1 = stockData?.extra_profile_email_1 ?? acc.extra_profile_email_1 ?? null;
  const extraEmail2 = stockData?.extra_profile_email_2 ?? acc.extra_profile_email_2 ?? null;
  const extraUsed = (extraEmail1 ? 1 : 0) + (extraEmail2 ? 1 : 0);
  const progressPercent = totalProfiles > 0 ? (profilesUsed / totalProfiles) * 100 : 0;
  const barColor = progressPercent >= 90
    ? 'var(--admin-red)'
    : progressPercent >= 60
    ? 'var(--admin-amber)'
    : 'var(--admin-green)';
  const expiryDisplay = acc.expiry_date
    ? (() => {
        const d = new Date(acc.expiry_date as string);
        return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
      })()
    : '—';

  return { linked, profilesUsed, totalProfiles, profilesAvailable, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay };
}

export function StockSection() {
  const [accounts, setAccounts] = useState<ProviderAccount[]>([]);
  const [stock, setStock] = useState<Record<string, ProviderStock>>({});
  const [services, setServices] = useState<StockCostService[]>([]);
  const [suppliers, setSuppliers] = useState<StockSupplier[]>([]);
  const serviceOptions = Array.from(new Set(services.map((service) => service.name.trim()).filter(Boolean)));
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AccountForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [creationRequestId, setCreationRequestId] = useState('');
  const [profileDrafts, setProfileDrafts] = useState<Record<number, StockProfileDraft>>({});
  const [purchase, setPurchase] = useState<StockPurchase>(emptyStockPurchase);
  const [capacityEdited, setCapacityEdited] = useState(false);
  const newProfiles = editing && !editing.id
    ? Array.from({ length: editing.total_profiles }, (_, index) => {
      const slot = index + 1;
      return { slot, draft: profileDrafts[slot] ?? { name: `Perfil ${slot}`, blocked: false } };
    })
    : [];
  // Solo se guardan los cupos extra de perfil si el admin realmente los
  // tocó en este formulario — si no, guardar cualquier otro campo (ej. la
  // fecha de vencimiento) reenviaba el snapshot con el que se abrió el
  // formulario y podía pisar una asignación hecha por un cliente que
  // compró "Perfil Extra" mientras el formulario seguía abierto.
  const [extraProfileTouched, setExtraProfileTouched] = useState(false);
  const [showPasswordId, setShowPasswordId] = useState<string | null>(null);
  const [tab, setTab] = useState<'accounts' | 'products'>('accounts');
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState<'all' | 'available' | 'exhausted' | 'expiring' | 'expired'>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  // Solo visual: despliega cupos extra / ID del proveedor / notas en el panel.
  const [stockMoreOpen, setStockMoreOpen] = useState(false);

  const fetchAccounts = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_provider_accounts_decrypted');
    if (error) {
      toast.error('Error cargando cuentas de proveedor');
      setAccounts([]);
      setLoading(false);
      return;
    }

    const rows = (data as Omit<ProviderAccount, 'extra_profile_target_service' | 'extra_profile_email_1' | 'extra_profile_email_2'>[]) || [];

    // Los cupos extra no viajan en el RPC de desencriptado (no lo controlamos
    // acá) — se traen aparte con un select directo, ya que no son datos sensibles.
    const { data: extraData, error: extraError } = await supabase
      .from('provider_accounts')
      .select('id, extra_profile_target_service, extra_profile_email_1, extra_profile_email_2');
    const extraById: Record<string, Pick<ProviderAccount, 'extra_profile_target_service' | 'extra_profile_email_1' | 'extra_profile_email_2'>> = {};
    if (!extraError && extraData) {
      (extraData as Array<{ id: string; extra_profile_target_service: string | null; extra_profile_email_1: string | null; extra_profile_email_2: string | null }>).forEach((row) => {
        extraById[row.id] = {
          extra_profile_target_service: row.extra_profile_target_service ?? null,
          extra_profile_email_1: row.extra_profile_email_1 ?? null,
          extra_profile_email_2: row.extra_profile_email_2 ?? null,
        };
      });
    } else if (extraError && !isSchemaCacheMissingColumnError(extraError)) {
      console.warn('[StockSection] No se pudieron cargar los cupos extra de perfil:', extraError);
    }

    setAccounts(rows.map((acc) => ({
      ...acc,
      extra_profile_target_service: extraById[acc.id]?.extra_profile_target_service ?? null,
      extra_profile_email_1: extraById[acc.id]?.extra_profile_email_1 ?? null,
      extra_profile_email_2: extraById[acc.id]?.extra_profile_email_2 ?? null,
    })));
    setLoading(false);
  };

  const fetchStock = async () => {
    const [{ data, error }, namedStock] = await Promise.all([
      supabase.rpc('get_provider_stock'),
      supabase.rpc('admin_automatic_stock_counts'),
    ]);
    if (error) {
      console.error('Error fetching provider_stock:', error);
      setStock({});
    } else {
      const stockMap: Record<string, ProviderStock> = {};
      const counts = new Map((namedStock.data ?? []).map((row) => [row.account_id, row.available]));
      (data as ProviderStock[]).forEach(item => {
        stockMap[item.id] = { ...item, profiles_available: counts.get(item.id) ?? item.profiles_available };
      });
      setStock(stockMap);
    }
  };

  const fetchServiceNames = async () => {
    const { data, error } = await supabase
      .from('services')
      .select('id, name, plan_type')
      .order('name', { ascending: true });
    if (!error && data) setServices(data);
  };

  const fetchSuppliers = async () => {
    const { data, error } = await supabase.from('providers')
      .select('id, name, product_name, service_id, cost_per_account, profiles_per_account')
      .eq('is_active', true).order('name', { ascending: true });
    if (!error && data) setSuppliers(data);
  };

  useEffect(() => {
    fetchAccounts();
    fetchStock();
    fetchServiceNames();
    fetchSuppliers();
  }, []);

  // `provider_accounts` queda fuera del Realtime a propósito (sus filas llevan
  // credenciales); el stock se recalcula ante cambios de suscripciones.
  useRealtimeRefresh('admin-stock', ['subscriptions', 'combo_subscription_items', 'services', 'providers'], () => {
    void fetchStock();
    void fetchServiceNames();
    void fetchSuppliers();
  });


  const openNewAccountForm = () => {
    setCreationRequestId(crypto.randomUUID());
    setShowPasswordId(null);
    setProfileDrafts({});
    setPurchase(emptyStockPurchase);
    setCapacityEdited(false);
    setEditing({
      service_name: '', credential_email: '', credential_password: '', provider_id: '', expiry_date: null,
      notes: '', total_profiles: 1, force_available: false,
      extra_profile_target_service: '', extra_profile_email_1: '', extra_profile_email_2: '',
    });
    setExtraProfileTouched(false);
    setFormOpen(true);
  };

  const changeService = (name: string) => {
    if (!editing) return;
    if (editing.id) {
      setEditing({ ...editing, service_name: name });
      return;
    }
    const defaults = stockPurchaseDefaults(name, services, suppliers);
    setPurchase(defaults.purchase);
    setEditing({ ...editing, service_name: name,
      total_profiles: !capacityEdited && defaults.supplier
        ? Math.max(1, defaults.supplier.profiles_per_account) : editing.total_profiles });
  };

  const changePurchase = (next: StockPurchase) => {
    if (!capacityEdited && next.profileSlot === null && next.supplierId !== purchase.supplierId) {
      const supplier = suppliers.find((item) => item.id === next.supplierId);
      if (supplier) setEditing((current) => current && ({ ...current, total_profiles: Math.max(1, supplier.profiles_per_account) }));
    }
    setPurchase(next);
  };

  const changeCapacity = (capacity: number) => {
    if (!editing) return;
    setEditing({ ...editing, total_profiles: capacity });
    setCapacityEdited(true);
    if (!editing.id && purchase.profileSlot !== null && purchase.profileSlot > capacity) {
      const supplier = suppliers.find((item) => item.id === purchase.supplierId);
      const next = { ...purchase, profileSlot: null, amount: '' };
      setPurchase(supplier ? withSupplierCost(next, supplier) : next);
    }
  };

  const closeForm = () => {
    setEditing(null);
    setExtraProfileTouched(false);
    setFormOpen(false);
  };

  const handleEdit = (acc: ProviderAccount) => {
    setShowPasswordId(null);
    setEditing({
      id: acc.id,
      is_active: stock[acc.id]?.is_active,
      service_name: acc.service_name,
      credential_email: acc.credential_email,
      credential_password: acc.credential_password || '',
      provider_id: acc.provider_id || '',
      expiry_date: acc.expiry_date || null,
      notes: acc.notes || '',
      total_profiles: acc.total_profiles || 1,
      force_available: acc.force_available ?? false,
      extra_profile_target_service: acc.extra_profile_target_service ?? '',
      extra_profile_email_1: acc.extra_profile_email_1 ?? '',
      extra_profile_email_2: acc.extra_profile_email_2 ?? '',
    });
    setExtraProfileTouched(false);
    setFormOpen(true);
  };

  const requestedAccount = new URLSearchParams(window.location.search).get('account');
  const openedAccount = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedAccount) {
      openedAccount.current = null;
      return;
    }
    const account = accounts.find((row) => row.id === requestedAccount);
    if (!account || !stock[account.id] || openedAccount.current === account.id) return;
    openedAccount.current = account.id;
    handleEdit(account);
  }, [requestedAccount, accounts, stock]);

  const handleDelete = async (id: string) => {
    if (!window.confirm('¿Eliminar esta cuenta de proveedor? Esta acción no se puede deshacer.')) return;
    const { error } = await supabase.from('provider_accounts').delete().eq('id', id);
    if (error) {
      toast.error('Error al eliminar la cuenta');
      return;
    }
    toast.success('Cuenta eliminada');
    fetchAccounts();
  };


  const semaforo = (iso?: string | null) => {
    if (!iso) return { color: 'gray', label: 'Sin fecha' };
    const days = daysDiffFromToday(iso);
    if (days === null) return { color: 'gray', label: 'Sin fecha' };
    if (days < 0) return { color: 'red', label: 'Vencido' };
    if (days <= 3) return { color: 'red', label: `Urgente (${days}d)` };
    if (days <= 7) return { color: 'amber', label: `Por vencer (${days}d)` };
    return { color: 'green', label: `Activo (${days}d)` };
  };

  const handleCopy = async (text?: string | null) => {
    if (!text) return;

    try {
      // Try modern clipboard API first
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast.success('Contraseña copiada al portapapeles');
        return;
      }
    } catch (e) {
      // Fallback if clipboard fails
    }

    // Fallback method using textarea
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textarea);

      if (success) {
        toast.success('Contraseña copiada al portapapeles');
      } else {
        throw new Error('execCommand failed');
      }
    } catch (e) {
      toast.error('No se pudo copiar. Verifica los permisos de tu navegador.');
    }
  };

  const handleResyncPassword = async (acc: ProviderAccount) => {
    const confirmed = window.confirm(
      getProviderAccountResyncConfirmMessage(acc.service_name, acc.credential_email)
    );
    if (!confirmed) return;

    try {
      const { data, error } = await supabase.rpc('resync_provider_password', {
        p_account_id: acc.id,
      });

      if (error) {
        throw error;
      }

      const affectedCount = typeof data === 'number' ? data : 0;
      if (affectedCount > 0) {
        toast.success(getProviderAccountResyncFeedbackMessage(affectedCount));
      } else {
        toast.error(getProviderAccountResyncFeedbackMessage(0));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al repartir las credenciales';
      toast.error(message);
    }
  };

  const handleSave = async () => {
    if (!editing || saving) return;
    if (!editing.credential_email.trim()) {
      toast.error('El correo es obligatorio');
      return;
    }

    setSaving(true);
    try {
      if (!editing.id) {
        if (!editing.service_name.trim() || newProfiles.some(({ draft }) => !draft.name.trim())) {
          toast.error('Selecciona el servicio y completa el nombre de cada perfil');
          return;
        }
        const hasPurchase = purchase.amount.trim() !== '';
        if (hasPurchase && !isStockPurchaseValid(purchase)) {
          toast.error('Revisa el proveedor, el monto y la moneda del costo');
          return;
        }
        const matchingPlans = services.filter((service) => service.name.trim().toLowerCase() === editing.service_name.trim().toLowerCase());
        if (hasPurchase && matchingPlans.length > 1 && !purchase.serviceId) {
          toast.error('Selecciona el plan vinculado para registrar el costo');
          return;
        }

        const { error } = await supabase.rpc('admin_create_stock_account', {
          p_request_id: creationRequestId,
          p_account: { ...editing },
          p_profiles: newProfiles.map(({ draft }) => ({ ...draft, name: draft.name.trim() })),
          p_purchase: hasPurchase ? stockPurchaseValues(purchase) : null,
        });
        if (error?.code === 'PGRST202') throw new Error('Aplica la migración de alta de Stock para guardar la cuenta');
        if (error) throw error;

        toast.success(hasPurchase ? 'Cuenta, perfiles y costo guardados' : 'Cuenta y perfiles guardados');
        closeForm();
        await Promise.all([fetchAccounts(), fetchStock()]);
        return;
      }

      const { data: upsertedId, error } = await supabase.rpc('upsert_provider_account', {
        _id: editing.id,
        _service_name: editing.service_name.trim() || null,
        _credential_email: editing.credential_email.trim(),
        _credential_password: editing.credential_password || null,
        _provider_id: editing.provider_id || null,
        _expiry_date: editing.expiry_date || null,
        _notes: editing.notes || null,
        _total_profiles: editing.total_profiles || 1,
        _force_available: editing.force_available,
      });
      if (error) throw error;

      // Los cupos extra de perfil no son parte del RPC de arriba — se
      // guardan aparte con un update directo a la tabla, y solo si el admin
      // los tocó en este formulario (ver extraProfileTouched más arriba).
      const accountId = editing.id || (upsertedId as string | null);
      if (accountId && editing.is_active !== undefined && editing.is_active !== stock[accountId]?.is_active) {
        const { error: activeError } = await supabase.from('provider_accounts')
          .update({ is_active: editing.is_active }).eq('id', accountId);
        if (activeError) throw activeError;
      }

      if (accountId && extraProfileTouched) {
        const targetService = editing.extra_profile_target_service.trim() || null;
        const { error: extraError } = await supabase
          .from('provider_accounts')
          .update({
            extra_profile_target_service: targetService,
            extra_profile_email_1: targetService ? (editing.extra_profile_email_1.trim() || null) : null,
            extra_profile_email_2: targetService ? (editing.extra_profile_email_2.trim() || null) : null,
          })
          .eq('id', accountId);
        if (extraError && !isSchemaCacheMissingColumnError(extraError)) {
          console.warn('[StockSection] No se pudieron guardar los cupos extra de perfil:', extraError);
        }
      }

      toast.success('Cuenta actualizada correctamente');

      await fetchAccounts();
      await fetchStock();
      closeForm();
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : 'Error al guardar';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  // Estado de una cuenta para los filtros: misma fuente que la tabla
  // (getAccountStockDisplay y semaforo).
  const accountMatchesFilter = (acc: ProviderAccount) => {
    const { isExhausted } = getAccountStockDisplay(acc, stock[acc.id]);
    const days = daysDiffFromToday(acc.expiry_date);
    switch (accountFilter) {
      case 'available': return !isExhausted;
      case 'exhausted': return isExhausted;
      case 'expiring': return days !== null && days >= 0 && days <= 7;
      case 'expired': return days !== null && days < 0;
      default: return true;
    }
  };

  const searchTerm = search.trim().toLowerCase();
  const visibleAccounts = accounts.filter((acc) =>
    (!serviceFilter || acc.service_name === serviceFilter)
    && accountMatchesFilter(acc)
    && (!searchTerm || [acc.service_name, acc.credential_email, acc.provider_id, acc.notes, acc.extra_profile_email_1, acc.extra_profile_email_2]
      .some((value) => (value ?? '').toLowerCase().includes(searchTerm))));

  // Agrupadas por servicio (alfabético) y, dentro de cada uno, la que vence
  // primero arriba (sin fecha al final).
  const expiryTime = (acc: ProviderAccount) => (acc.expiry_date ? new Date(acc.expiry_date).getTime() : Number.POSITIVE_INFINITY);
  const accountGroups = Array.from(
    visibleAccounts.reduce((map, acc) => {
      const key = acc.service_name?.trim() || 'Sin servicio';
      map.set(key, [...(map.get(key) ?? []), acc]);
      return map;
    }, new Map<string, ProviderAccount[]>()),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, rows]) => {
      const sorted = [...rows].sort((a, b) => expiryTime(a) - expiryTime(b));
      const totals = sorted.reduce((acc, row) => {
        const display = getAccountStockDisplay(row, stock[row.id]);
        return {
          free: acc.free + Math.max(display.profilesAvailable, 0),
          total: acc.total + display.totalProfiles,
          exhausted: acc.exhausted + (display.isExhausted ? 1 : 0),
        };
      }, { free: 0, total: 0, exhausted: 0 });
      return { name, rows: sorted, ...totals };
    });

  const serviceNamesWithAccounts = Array.from(new Set(accounts.map((acc) => acc.service_name?.trim()).filter(Boolean) as string[]))
    .sort((a, b) => a.localeCompare(b));

  const kpis = accounts.reduce((acc, row) => {
    const display = getAccountStockDisplay(row, stock[row.id]);
    const days = daysDiffFromToday(row.expiry_date);
    return {
      free: acc.free + Math.max(display.profilesAvailable, 0),
      exhausted: acc.exhausted + (display.isExhausted ? 1 : 0),
      expiring: acc.expiring + (days !== null && days <= 7 ? 1 : 0),
    };
  }, { free: 0, exhausted: 0, expiring: 0 });

  const toggleGroup = (name: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };

  const renderAccountRow = (acc: ProviderAccount) => {
    const { linked, profilesUsed, totalProfiles, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.id]);
    const sem = semaforo(acc.expiry_date);

    return (
      <tr key={acc.id} className="">
        <td className="font-medium text-foreground" data-l="Servicio">
          {acc.service_name}
          {extraTargetService && (
            <div className="text-[11px] font-normal text-muted-foreground mt-0.5">
              Presta cupo a "{extraTargetService}": {extraEmail1 || 'vacío'} · {extraEmail2 || 'vacío'}
            </div>
          )}
        </td>
        <td data-l="Correo">
          <div className="flex items-center gap-2">
            <div>{acc.credential_email}</div>
            <div className="text-xs text-muted-foreground">{linked} perfiles vinculados</div>
          </div>
        </td>
        <td data-l="Stock">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <div className="relative h-1.5 bg-secondary rounded-full overflow-hidden mb-1">
                <div
                  className="h-full transition-all"
                  style={{ width: `${Math.min(progressPercent, 100)}%`, backgroundColor: barColor }}
                />
              </div>
              <div className="text-xs text-muted-foreground tnum">
                {profilesUsed}/{totalProfiles} perfiles
                {extraTargetService && (
                  <span> · cupo extra: {extraUsed}/2{extraUsed >= 2 ? ' (lleno)' : ''}</span>
                )}
              </div>
            </div>
            {isExhausted && (
              <span className="status-chip danger whitespace-nowrap">
                Agotado
              </span>
            )}
            {acc.force_available && (
              <span
                className="status-chip whitespace-nowrap"
                style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60a5fa' }}
                title="Se muestra disponible en la tienda aunque el cupo real esté agotado"
              >
                Forzado
              </span>
            )}
          </div>
        </td>
        <td data-l="Contraseña">
          <div className="flex items-center gap-2">
            <div>{showPasswordId === acc.id ? acc.credential_password : '••••••••'}</div>
            <button type="button" onClick={() => handleCopy(acc.credential_password)} className="icon-btn" title="Copiar contraseña">
              <Copy className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setShowPasswordId((s) => (s === acc.id ? null : acc.id))} className="icon-btn" title="Mostrar/ocultar">
              {showPasswordId === acc.id ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </td>
        <td data-l="ID Proveedor">{acc.provider_id || '—'}</td>
        <td data-l="Vencimiento">{expiryDisplay}</td>
        <td data-l="Semáforo">
          <span className={`status-chip ${sem.color === 'green' ? 'success' : sem.color === 'amber' ? 'warning' : sem.color === 'red' ? 'danger' : 'neutral'}`}>
            {sem.label}
          </span>
        </td>
        <td data-l="">
          <div className="acts flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => handleResyncPassword(acc)}
              className="icon-btn"
              title="Repartir correo y contraseña ahora"
            >
              <Send className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => handleEdit(acc)} className="icon-btn" title="Editar cuenta">
              <Pencil className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => handleDelete(acc.id)} className="icon-btn danger" title="Eliminar cuenta">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  const renderAccountCard = (acc: ProviderAccount) => {
    const { linked, profilesUsed, totalProfiles, isExhausted, extraTargetService, extraEmail1, extraEmail2, extraUsed, progressPercent, barColor, expiryDisplay } = getAccountStockDisplay(acc, stock[acc.id]);
    const sem = semaforo(acc.expiry_date);

    return (
      <div key={acc.id} className="admin-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold text-sm leading-5 truncate">{acc.service_name}</div>
            <div className="text-xs text-muted-foreground mt-0.5 truncate">{acc.credential_email}</div>
            {extraTargetService && (
              <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Cupo extra: {extraEmail1 || 'vacío'} · {extraEmail2 || 'vacío'}
              </div>
            )}
          </div>
          <span className={`status-chip shrink-0 ${sem.color === 'green' ? 'success' : sem.color === 'amber' ? 'warning' : sem.color === 'red' ? 'danger' : 'neutral'}`}>
            {sem.label}
          </span>
        </div>

        <div className="mt-3">
          <div className="relative h-1.5 bg-secondary rounded-full overflow-hidden mb-1">
            <div
              className="h-full transition-all"
              style={{ width: `${Math.min(progressPercent, 100)}%`, backgroundColor: barColor }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="tnum">
              {profilesUsed}/{totalProfiles} perfiles &middot; {linked} vinculados
              {extraTargetService && <> &middot; cupo extra: {extraUsed}/2{extraUsed >= 2 ? ' (lleno)' : ''}</>}
            </span>
            <div className="flex items-center gap-1.5">
              {isExhausted && <span className="status-chip danger whitespace-nowrap">Agotado</span>}
              {acc.force_available && (
                <span
                  className="status-chip whitespace-nowrap"
                  style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60a5fa' }}
                  title="Se muestra disponible en la tienda aunque el cupo real esté agotado"
                >
                  Forzado
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-secondary/50 p-2">
            <div className="text-[11px] text-muted-foreground">Contraseña</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="font-semibold truncate">{showPasswordId === acc.id ? acc.credential_password : '••••••••'}</span>
              <button type="button" onClick={() => handleCopy(acc.credential_password)} className="icon-btn shrink-0" title="Copiar contraseña">
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => setShowPasswordId((s) => (s === acc.id ? null : acc.id))} className="icon-btn shrink-0" title="Mostrar/ocultar">
                {showPasswordId === acc.id ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="rounded-lg bg-secondary/50 p-2">
            <div className="text-[11px] text-muted-foreground">Vencimiento</div>
            <div className="font-semibold mt-0.5">{expiryDisplay}</div>
          </div>
        </div>

        {acc.provider_id && (
          <div className="mt-2 text-xs text-muted-foreground truncate">ID Proveedor: {acc.provider_id}</div>
        )}

        <div className="mt-3 flex items-center justify-end gap-2">
          <button type="button" onClick={() => handleResyncPassword(acc)} className="icon-btn" title="Repartir correo y contraseña ahora">
            <Send className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => handleEdit(acc)} className="icon-btn" title="Editar cuenta">
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => handleDelete(acc.id)} className="icon-btn danger" title="Eliminar cuenta">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="px-3 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-xl">Stock</h2>
          <p className="text-sm text-muted-foreground mt-1">Cuentas de proveedor y perfiles disponibles por servicio</p>
        </div>
        <button
          type="button"
          onClick={openNewAccountForm}
          className="inline-flex w-full items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors sm:w-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva cuenta</span>
        </button>
      </div>

      <PendingAutomaticDeliveries />

      <AdminDrawer
        open={formOpen}
        onOpenChange={(next) => { if (!next && !saving) closeForm(); }}
        title={editing?.id ? (() => {
          const style = getServiceStyles(editing.service_name);
          return (
            <div className="flex items-center gap-3">
              <span
                className="grid h-[46px] w-[46px] shrink-0 place-items-center overflow-hidden rounded-[13px] border font-display text-[13px] font-bold"
                style={{ background: style.background, borderColor: style.border, color: style.accent }}
              >
                {editing.service_name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || <KeyRound className="h-5 w-5" />}
              </span>
              <div className="min-w-0">
                <div className="truncate">{editing.service_name || 'Editar cuenta'}</div>
                <p className="truncate font-sans text-[12.5px] font-normal text-[#98a1b3]">{editing.credential_email || 'Cuenta de proveedor'}</p>
              </div>
            </div>
          );
        })() : 'Nueva cuenta'}
        context={editing ? (editing.id ? (() => {
          const chip = 'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs';
          const acc = accounts.find((a) => a.id === editing.id);
          const display = acc ? getAccountStockDisplay(acc, stock[acc.id]) : null;
          return (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {display && (
                <span className={`${chip} font-semibold ${display.isExhausted ? 'border-red-400/30 bg-red-400/[0.07] text-red-300' : 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-300'}`}>
                  {display.isExhausted ? 'Agotada' : `${display.profilesAvailable} libre${display.profilesAvailable === 1 ? '' : 's'}`}
                  <span className="font-normal text-[#98a1b3]">· {display.profilesUsed}/{display.totalProfiles}</span>
                </span>
              )}
              {display && display.expiryDisplay !== '—' && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>Vence {display.expiryDisplay}</span>
              )}
              {editing.force_available && (
                <span className={`${chip} border-[#1a8cff]/30 bg-[#1a8cff]/[0.07] text-[#5aaeff]`}>Forzado</span>
              )}
              {display?.extraTargetService && (
                <span className={`${chip} border-[#283042] text-[#cbd5e1]`}>Cupo extra {display.extraUsed}/2</span>
              )}
            </div>
          );
        })() : (editing.service_name || 'Cuenta de proveedor para repartir perfiles')) : undefined}
        footer={
          <>
            <button type="button" onClick={handleSave} disabled={saving} className="admin-btn primary">
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button type="button" onClick={closeForm} disabled={saving} className="admin-btn">Cancelar</button>
          </>
        }
      >
        {editing && (() => {
          const passwordKey = editing.id ?? creationRequestId;
          const passwordVisible = showPasswordId === passwordKey;
          const copyEmail = (value: string) => {
            if (!value) return;
            void navigator.clipboard.writeText(value).then(
              () => toast.success('Correo copiado'),
              () => toast.error('No se pudo copiar'),
            );
          };
          const acc = editing.id ? accounts.find((a) => a.id === editing.id) : undefined;
          const display = acc ? getAccountStockDisplay(acc, stock[acc.id]) : null;
          const showExtra = stockMoreOpen || !!editing.extra_profile_target_service;
          const showOther = stockMoreOpen || !!editing.provider_id || !!editing.notes;
          const hidden = [!showExtra && 'cupos extra', !showOther && 'ID del proveedor, notas'].filter(Boolean).join(', ');
          return (
            <>
              <DrawerSection icon={KeyRound} title="Acceso">
                <DrawerField label="Servicio" full>
                  <select
                    aria-label="Servicio de Stock"
                    value={editing.service_name}
                    onChange={(e) => changeService(e.target.value)}
                  >
                    <option value="" disabled>Selecciona un servicio</option>
                    {editing.service_name && !serviceOptions.includes(editing.service_name) && (
                      <option value={editing.service_name}>{editing.service_name}</option>
                    )}
                    {serviceOptions.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </DrawerField>

                <DrawerField label="Correo de la cuenta" full>
                  <div className="relative">
                    <input
                      type="email"
                      value={editing.credential_email}
                      onChange={(e) => setEditing((p) => p && ({ ...p, credential_email: e.target.value }))}
                      placeholder="email@servicio.com"
                      autoComplete="off"
                      className="!pr-10"
                    />
                    <button type="button" onClick={() => copyEmail(editing.credential_email)} aria-label="Copiar correo" className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white">
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {acc && acc.credential_email.trim().toLowerCase() !== editing.credential_email.trim().toLowerCase() && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Al guardar se actualizará el correo de los accesos que comparten esta cuenta.
                    </p>
                  )}
                </DrawerField>

                <DrawerField label="Contraseña de la cuenta" full>
                  <div className="relative">
                    <input
                      value={editing.credential_password}
                      onChange={(e) => setEditing((p) => p && ({ ...p, credential_password: e.target.value }))}
                      placeholder="Contraseña"
                      autoComplete="off"
                      spellCheck={false}
                      className={`!pr-[68px] ${passwordVisible ? '' : '[-webkit-text-security:disc]'}`}
                    />
                    <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
                      <button
                        type="button"
                        onClick={() => setShowPasswordId((s) => (s === passwordKey ? null : passwordKey))}
                        aria-label={passwordVisible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        className="grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white"
                      >
                        {passwordVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => void handleCopy(editing.credential_password)} aria-label="Copiar contraseña" className="grid h-7 w-7 place-items-center rounded-lg text-[#98a1b3] hover:bg-white/[0.07] hover:text-white">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </DrawerField>
              </DrawerSection>

              <DrawerSection icon={CalendarClock} title="Perfiles y vigencia">
                <DrawerField label="Perfiles totales">
                  <input
                    aria-label="Perfiles totales"
                    type="number"
                    min="1"
                    value={editing.total_profiles || 1}
                    onChange={(e) => changeCapacity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </DrawerField>

                <DrawerField label="Fecha de vencimiento">
                  <input
                    type="date"
                    value={editing.expiry_date ?? ''}
                    onChange={(e) => setEditing((p) => p && ({ ...p, expiry_date: e.target.value || null }))}
                  />
                </DrawerField>

                <DrawerField label="Cuenta activa">
                  <Switch checked={editing.is_active ?? true}
                    onCheckedChange={(checked) => setEditing((current) => current && ({ ...current, is_active: checked }))}
                    aria-label="Cuenta de proveedor activa" />
                </DrawerField>

                {display && (
                  <p className="full -mt-1 text-xs text-[#98a1b3]">
                    {display.profilesUsed} en uso · {display.profilesAvailable} libres de {display.totalProfiles}
                  </p>
                )}

                <div className="full flex items-center gap-3 rounded-[11px] border border-[#283042] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white">Forzar disponible</p>
                    <p className="text-xs text-[#647086]">Se muestra disponible en tienda y combos aunque no quede cupo. Úsalo si consigues más a demanda.</p>
                  </div>
                  <Switch
                    checked={editing.force_available}
                    onCheckedChange={(checked) => setEditing((p) => p && ({ ...p, force_available: checked }))}
                    aria-label="Forzar disponible"
                    className="shrink-0"
                  />
                </div>
              </DrawerSection>

              {acc ? (
                <>
                  <ProviderAccountProfiles key={acc.id} accountId={acc.id} capacity={acc.total_profiles} onSaved={fetchStock} />
                  <StockPurchaseCosts key={`cost:${acc.id}`} accountId={acc.id} capacity={acc.total_profiles}
                    serviceName={acc.service_name} services={services} suppliers={suppliers} />
                </>
              ) : (
                <>
                  <DrawerSection icon={Users} title="Inventario por perfil">
                    <div className="full space-y-3">
                      {newProfiles.map(({ slot, draft }) => (
                        <StockProfileFields key={slot} slot={slot} value={draft} disabled={saving}
                          onChange={(patch) => setProfileDrafts((current) => ({
                            ...current, [slot]: { ...draft, ...current[slot], ...patch },
                          }))} />
                      ))}
                    </div>
                  </DrawerSection>
                  <DrawerSection title="Costo de proveedor" icon={DollarSign} aside="Opcional">
                    <StockPurchaseCostFields purchase={purchase} onChange={changePurchase} serviceName={editing.service_name}
                      services={services} suppliers={suppliers} capacity={editing.total_profiles} disabled={saving}
                      profiles={newProfiles.map(({ slot, draft }) => ({ slot, name: draft.name || `Perfil ${slot}` }))} />
                  </DrawerSection>
                </>
              )}

              {showExtra && (
                <DrawerSection
                  icon={Users}
                  title="Cupos extra de perfil"
                  aside={editing.extra_profile_target_service
                    ? `${(editing.extra_profile_email_1 ? 1 : 0) + (editing.extra_profile_email_2 ? 1 : 0)}/2 ocupados`
                    : '2 fijos'}
                >
                  <DrawerField label="Servicio al que presta los 2 cupos" full>
                    <select
                      value={editing.extra_profile_target_service}
                      onChange={(e) => { setStockMoreOpen(true); setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_target_service: e.target.value })); }}
                    >
                      <option value="">No presta cupo extra a otro servicio</option>
                      {editing.extra_profile_target_service && !serviceOptions.includes(editing.extra_profile_target_service) && (
                        <option value={editing.extra_profile_target_service}>{editing.extra_profile_target_service}</option>
                      )}
                      {serviceOptions.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-[#647086]">
                      Puede ser otro producto (ej. "Perfil Extra"). No resta de Perfiles totales; cuenta también ventas en combos.
                    </p>
                  </DrawerField>

                  {editing.extra_profile_target_service && (
                    <>
                      <DrawerField label="Cupo 1 · correo del cliente">
                        <input
                          type="email"
                          placeholder="cliente1@correo.com"
                          value={editing.extra_profile_email_1}
                          onChange={(e) => { setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_email_1: e.target.value })); }}
                        />
                      </DrawerField>
                      <DrawerField label="Cupo 2 · correo del cliente">
                        <input
                          type="email"
                          placeholder="cliente2@correo.com"
                          value={editing.extra_profile_email_2}
                          onChange={(e) => { setExtraProfileTouched(true); setEditing((p) => p && ({ ...p, extra_profile_email_2: e.target.value })); }}
                        />
                      </DrawerField>
                      <p className="full -mt-1 text-xs text-[#647086]">
                        Se llenan solos al asignar esta cuenta a una suscripción de "{editing.extra_profile_target_service}" (también en combos). Con los 2 llenos, ese servicio queda sin stock.
                      </p>
                    </>
                  )}
                </DrawerSection>
              )}

              {showOther && (
                <DrawerSection icon={FileText} title="Otros datos">
                  <DrawerField label="ID del proveedor (opcional)" full>
                    <input
                      value={editing.provider_id}
                      onChange={(e) => { setStockMoreOpen(true); setEditing((p) => p && ({ ...p, provider_id: e.target.value })); }}
                    />
                  </DrawerField>
                  <DrawerField label="Notas (opcional)" full>
                    <textarea
                      rows={3}
                      value={editing.notes}
                      onChange={(e) => { setStockMoreOpen(true); setEditing((p) => p && ({ ...p, notes: e.target.value })); }}
                      className="resize-none"
                    />
                  </DrawerField>
                </DrawerSection>
              )}

              {hidden && (
                <button type="button" onClick={() => setStockMoreOpen(true)} className="self-start text-xs font-semibold text-[#5aaeff] hover:underline">
                  Más opciones <span className="font-medium text-[#647086]">({hidden})</span>
                </button>
              )}
            </>
          );
        })()}
      </AdminDrawer>

      <div className="mb-5 flex gap-2 overflow-x-auto" role="tablist" aria-label="Secciones de stock">
        <FilterChip active={tab === 'accounts'} onClick={() => setTab('accounts')}>Cuentas de proveedor ({accounts.length})</FilterChip>
        <FilterChip active={tab === 'products'} onClick={() => setTab('products')}>Productos de la tienda</FilterChip>
      </div>

      {tab === 'products' ? (
        <StoreProductsStockPanel />
      ) : (
        <>
          <div className="admin-kpi-grid">
            <div className="admin-card">
              <div className="kpi-label">Cuentas</div>
              <div className="kpi-value tnum">{accounts.length}</div>
            </div>
            <div className="admin-card">
              <div className="kpi-label">Perfiles libres</div>
              <div className="kpi-value tnum">{kpis.free}</div>
            </div>
            <div className="admin-card">
              <div className="kpi-label">Cuentas agotadas</div>
              <div className="kpi-value tnum">{kpis.exhausted}</div>
            </div>
            <div className={`admin-card ${kpis.expiring > 0 ? 'kpi-crit' : ''}`}>
              <div className="kpi-label">Vencen en 7 días o menos</div>
              <div className="kpi-value tnum">{kpis.expiring}</div>
            </div>
          </div>

          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2">
              <FilterChip active={accountFilter === 'all'} onClick={() => setAccountFilter('all')}>Todas</FilterChip>
              <FilterChip active={accountFilter === 'available'} onClick={() => setAccountFilter('available')}>Con cupo</FilterChip>
              <FilterChip active={accountFilter === 'exhausted'} onClick={() => setAccountFilter('exhausted')}>Agotadas</FilterChip>
              <FilterChip active={accountFilter === 'expiring'} onClick={() => setAccountFilter('expiring')}>Por vencer</FilterChip>
              <FilterChip active={accountFilter === 'expired'} onClick={() => setAccountFilter('expired')}>Vencidas</FilterChip>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="inl sm:w-48"
                aria-label="Filtrar por servicio"
              >
                <option value="">Todos los servicios</option>
                {serviceNamesWithAccounts.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar correo, ID proveedor o cliente…"
                  className="inl pl-8"
                  aria-label="Buscar cuenta"
                />
              </div>
            </div>
          </div>

          <div className="hidden sm:block overflow-x-auto overflow-y-auto max-h-[70vh]">
            <div className="min-w-[1050px]">
              <div className="admin-table-card">
                <table className="w-full table-auto">
                  <thead>
                    <tr>
                      <th>Servicio</th>
                      <th>Correo</th>
                      <th>Stock</th>
                      <th>Contraseña</th>
                      <th>ID Proveedor</th>
                      <th>Vencimiento</th>
                      <th>Semáforo</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">Cargando...</td>
                      </tr>
                    ) : accountGroups.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                          {accounts.length === 0 ? 'No hay cuentas registradas.' : 'No hay cuentas que coincidan con el filtro.'}
                        </td>
                      </tr>
                    ) : (
                      accountGroups.map((group) => (
                        <Fragment key={group.name}>
                          <tr>
                            <td colSpan={8} className="bg-white/[0.03] !py-2">
                              <button
                                type="button"
                                onClick={() => toggleGroup(group.name)}
                                className="flex w-full items-center gap-2 text-left"
                                aria-expanded={!collapsedGroups.has(group.name)}
                              >
                                <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${collapsedGroups.has(group.name) ? '-rotate-90' : ''}`} />
                                <span className="font-semibold text-sm text-foreground">{group.name}</span>
                                <span className="text-xs text-muted-foreground tnum">
                                  {group.rows.length} cuenta{group.rows.length === 1 ? '' : 's'} · {group.free}/{group.total} perfiles libres
                                </span>
                                {group.exhausted > 0 && (
                                  <span className="status-chip danger">{group.exhausted} agotada{group.exhausted === 1 ? '' : 's'}</span>
                                )}
                              </button>
                            </td>
                          </tr>
                          {!collapsedGroups.has(group.name) && group.rows.map(renderAccountRow)}
                        </Fragment>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="space-y-3 sm:hidden">
            {loading ? (
              <div className="admin-card p-4 text-center text-sm text-muted-foreground">Cargando...</div>
            ) : accountGroups.length === 0 ? (
              <div className="admin-card p-4 text-center text-sm text-muted-foreground">
                {accounts.length === 0 ? 'No hay cuentas registradas.' : 'No hay cuentas que coincidan con el filtro.'}
              </div>
            ) : (
              accountGroups.map((group) => (
                <div key={group.name} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.name)}
                    className="flex w-full items-center gap-2 px-1 pt-2 text-left"
                    aria-expanded={!collapsedGroups.has(group.name)}
                  >
                    <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${collapsedGroups.has(group.name) ? '-rotate-90' : ''}`} />
                    <span className="font-semibold text-sm">{group.name}</span>
                    <span className="text-xs text-muted-foreground tnum">{group.free}/{group.total} libres</span>
                  </button>
                  {!collapsedGroups.has(group.name) && group.rows.map(renderAccountCard)}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

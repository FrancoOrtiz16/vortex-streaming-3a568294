import { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw, Plus, X, CalendarClock, Pencil, Save, Check, Loader2, Trash2, Search, Bell, Download, Eye, ChevronDown } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import {
  deleteSimpleSubscription,
  updateSimpleSubscription,
  getSubscriptionCredentials,
  createSubscriptionExpirationNotification,
} from '@/integrations/supabase/subscriptions-helpers';
import ComboSubscriptionCredentials from '@/components/admin/ComboSubscriptionCredentials';
import { toast } from 'sonner';
import { approvePayment } from '@/services/orderService';
import { ExpiryBadge } from '@/components/ExpiryBadge';
import ReceiptImageViewer from '@/components/admin/ReceiptImageViewer';
import { getVETDateInputISO, getVETDateString, getTrafficLightStatus, getDaysUntilExpiry, formatUTCDate } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { exportSubscriptionsToExcel } from '@/lib/subscriptionExcelExport';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import { resolveReceiptPublicUrl } from '@/components/admin/receiptPreviewUtils';

interface Subscription {
  id: string;
  user_id: string;
  service_name: string;
  status: string;
  duration_days?: number;
  next_renewal?: string;
  created_at: string;
  updated_at: string;
  credential_email?: string | null;
  credential_password?: string | null;
  profile_name?: string | null;
  profile_pin?: string | null;
}

interface Profile {
  id?: string;
  user_id?: string | null;
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
}

interface CredentialForm {
  email: string;
  password: string;
  perfil: string;
  pin: string;
}

export function SubscriptionsSection() {
  const [subs, setSubs] = useState<(Subscription & { profile?: Profile })[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ 
    clientName: '', 
    serviceName: '', 
    startDate: '', 
    expiryDate: '', 
    email: '', 
    password: '', 
    profile: '', 
    pin: '' 
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [credForm, setCredForm] = useState<CredentialForm>({ email: '', password: '', perfil: '', pin: '' });
  const [dateForm, setDateForm] = useState<string>('');
  const [durationForm, setDurationForm] = useState<number>(30);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Inline date editing (table row)
  const [inlineDateEditingId, setInlineDateEditingId] = useState<string | null>(null);
  const [inlineDateValue, setInlineDateValue] = useState<string>('');
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [expandedUserIds, setExpandedUserIds] = useState<string[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [notifyingBulk, setNotifyingBulk] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptModalLoading, setReceiptModalLoading] = useState(false);
  const [selectedReceiptUrl, setSelectedReceiptUrl] = useState<string | null>(null);
  const [receiptModalError, setReceiptModalError] = useState<string | null>(null);
  const [receiptUrlByUser, setReceiptUrlByUser] = useState<Record<string, string>>({});
  const [receiptAvailableByUser, setReceiptAvailableByUser] = useState<Record<string, boolean>>({});
  const [adminWhatsApp, setAdminWhatsApp] = useState('');
  const isMountedRef = useRef(true);

  const fetchData = async () => {
    try {
      console.debug('[Admin] Fetching all subscriptions and pending orders');
      const { data: subsData, error: subsError } = await supabase
        .from('subscriptions')
        .select(
          `id, user_id, service_name, status, duration_days, next_renewal, created_at, updated_at, credential_email, credential_password, profile_name, profile_pin, profiles(user_id, display_name, email, phone)`
        )
        .order('created_at', { ascending: false });

      if (subsError) {
        console.error('[Admin] Subscriptions fetch error:', subsError);
        toast.error('Error cargando suscripciones');
        if (isMountedRef.current) {
          setSubs([]);
          setLoading(false);
        }
        return;
      }

      const mapped = (subsData || []).map((s: any) => ({
        ...s,
        profile: Array.isArray(s.profiles) ? s.profiles?.[0] ?? null : s.profiles ?? null,
      }));

      if (isMountedRef.current) {
        setSubs(mapped);
        setLoading(false);
      }
      console.debug('[Admin] Subscriptions loaded:', mapped.length);
      if (isMountedRef.current) {
        prefetchReceiptAvailability(mapped);
      }
    } catch (err) {
      console.error('[Admin] fetchData error:', err);
      if (isMountedRef.current) {
        toast.error('Error cargando datos');
        setLoading(false);
      }
    }
  };

  const startInlineDateEdit = (sub: Subscription) => {
    setInlineDateEditingId(sub.id);
    setInlineDateValue(sub.next_renewal ? formatUTCDate(sub.next_renewal) : formatUTCDate(new Date()));
  };

  const cancelInlineDateEdit = () => {
    setInlineDateEditingId(null);
    setInlineDateValue('');
  };

  const saveInlineDate = async (subId: string) => {
    if (!inlineDateValue) {
      toast.error('Selecciona una fecha válida');
      return;
    }

    setInlineSavingId(subId);
    try {
      const iso = getVETDateInputISO(inlineDateValue);
      const { data, error } = await updateSimpleSubscription(subId, { proxima_fecha: iso });
      if (error) throw error;

      // Update local state to avoid full refetch
      setSubs((prev) => prev.map((p) => (p.id === subId ? { ...p, next_renewal: iso } : p)));

      toast.success('Fecha de vencimiento actualizada');
      setInlineDateEditingId(null);
      setInlineDateValue('');
    } catch (err: any) {
      console.error('[Admin] saveInlineDate error:', err);
      toast.error(`No se pudo guardar la fecha: ${err?.message || err}`);
    } finally {
      setInlineSavingId(null);
    }
  };

  const loadUserReceiptUrl = async (userId: string) => {
    if (!userId) return null;
    if (receiptUrlByUser[userId]) return receiptUrlByUser[userId];

    try {
      const { data: paymentData, error: paymentError } = await supabase
        .from('payment_history')
        .select('receipt_url')
        .eq('user_id', userId)
        .neq('receipt_url', null)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!paymentError && paymentData?.length) {
        const rawReceipt = paymentData[0].receipt_url;
        const normalizedReceiptUrl = await resolveReceiptPublicUrl(rawReceipt, userId);
        if (normalizedReceiptUrl) {
          setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: true }));
          setReceiptUrlByUser((prev) => ({ ...prev, [userId]: normalizedReceiptUrl }));
          return normalizedReceiptUrl;
        }
      }
    } catch (err) {
      console.warn('[Admin] payment_history receipt lookup failed:', err);
    }

    try {
      const { data, error } = await supabase.storage.from('receipts').list(userId);
      if (error || !data || data.length === 0) {
        setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: false }));
        return null;
      }

      const latestFile = data
        .filter((file) => !file.name.startsWith('.'))
        .sort((a, b) => b.name.localeCompare(a.name))[0];

      if (!latestFile) {
        setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: false }));
        return null;
      }

      const path = `${userId}/${latestFile.name}`;
      const urlData = supabase.storage.from('receipts').getPublicUrl(path);
      if (!urlData?.data?.publicUrl) {
        setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: false }));
        return null;
      }

      setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: true }));
      setReceiptUrlByUser((prev) => ({ ...prev, [userId]: urlData.data.publicUrl }));
      return urlData.data.publicUrl;
    } catch (err) {
      setReceiptAvailableByUser((prev) => ({ ...prev, [userId]: false }));
      return null;
    }
  };

  const getReceiptPublicUrl = async (userId: string) => {
    return loadUserReceiptUrl(userId);
  };

  const prefetchReceiptAvailability = async (subscriptionList: (Subscription & { profile?: Profile })[]) => {
    const userIds = Array.from(new Set(subscriptionList.map((sub) => sub.user_id).filter(Boolean)));
    await Promise.all(userIds.map((userId) => loadUserReceiptUrl(userId)));
  };

  const openReceiptModal = async (userId: string) => {
    setReceiptModalOpen(true);
    setReceiptModalLoading(true);
    setSelectedReceiptUrl(null);
    setReceiptModalError(null);

    try {
      const url = await getReceiptPublicUrl(userId);
      if (!url) {
        setReceiptModalError('No se encontró ningún comprobante asociado a esta suscripción.');
      } else {
        setSelectedReceiptUrl(url);
      }
    } catch (err: any) {
      console.error('[Admin] openReceiptModal error:', err);
      setReceiptModalError(err?.message || 'Error cargando el comprobante');
    } finally {
      setReceiptModalLoading(false);
    }
  };

  const closeReceiptModal = () => {
    setReceiptModalOpen(false);
    setSelectedReceiptUrl(null);
    setReceiptModalError(null);
    setReceiptModalLoading(false);
  };

  useEffect(() => {
    isMountedRef.current = true;
    fetchData();

    const fetchAdminWhatsApp = async () => {
      try {
        const { data: waData, error } = await supabase
          .from('app_settings')
          .select('value')
          .eq('key', 'admin_whatsapp')
          .maybeSingle();

        if (error) {
          console.error('[Admin] adminWhatsApp fetch error:', error);
          return;
        }

        if (waData?.value && isMountedRef.current) {
          setAdminWhatsApp(waData.value);
        }
      } catch (err) {
        console.error('[Admin] adminWhatsApp fetch error:', err);
      }
    };

    fetchAdminWhatsApp();

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const startEdit = async (sub: Subscription) => {
    setEditingId(sub.id);
    try {
      // Fetch decrypted credentials via safe wrapper
      const { data: credData, error: credError } = await getSubscriptionCredentials(sub.id);

      if (credError) {
        console.error('[Admin] Credentials fetch error:', credError);
        toast.error('Error cargando credenciales');
        setCredForm({ email: '', password: '', perfil: '', pin: '' });
        return;
      }

      const cred = credData?.[0];
      setCredForm({
        email: cred?.credential_email || sub.credential_email || '',
        password: '',
        perfil: sub.profile_name || '',
        pin: sub.profile_pin || '',
      });
      setDateForm(sub.next_renewal ? formatUTCDate(sub.next_renewal) : '');
      setDurationForm(sub.duration_days ?? 30);
    } catch (err) {
      console.error('[Admin] startEdit error:', err);
      toast.error('Error al cargar edición');
      setEditingId(null);
    }
  };

  const normalizeServiceCode = (name: string) => {
    const cleaned = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return cleaned.length >= 4 ? cleaned.slice(0, 4) : cleaned.padEnd(4, 'X');
  };

  const makeSubscriptionCode = (serviceName: string, sequence: number) => {
    return `VORTEX-${normalizeServiceCode(serviceName)}-${String(sequence).padStart(3, '0')}`;
  };

  const saveCredentials = async (subId: string) => {
    setSaving(true);
    try {
      console.debug('[Admin] Saving credentials for subscription:', subId);

      const payload: any = {};

      if (credForm.email) payload.email_cuenta = credForm.email;
      if (credForm.password) payload.password_cuenta = credForm.password;
      if (credForm.perfil) payload.perfil = credForm.perfil;
      if (credForm.pin) payload.pin = credForm.pin;
      if (dateForm) payload.proxima_fecha = getVETDateInputISO(dateForm);
      if (durationForm !== null) payload.duration_days = durationForm;

      // Si está procesando credenciales, activar a confirmado
      const sub = subs.find(s => s.id === subId);
      if (sub?.status === 'procesando_credenciales') {
        payload.status = 'confirmed';
      }

      const { data, error } = await updateSimpleSubscription(subId, payload);
      if (error) throw error;

      toast.success('✅ Credenciales guardadas');
      setEditingId(null);
      fetchData();
    } catch (err: any) {
      console.error('[Admin] saveCredentials error:', err);
      toast.error(`❌ ${err.message || 'Error guardando credenciales'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubscription = async (subId: string) => {
    const confirmed = window.confirm('¿Estás seguro de que deseas eliminar esta suscripción? Esta acción no se puede deshacer.');
    if (!confirmed) return;

    setDeletingId(subId);
    try {
      console.debug('[Admin] Deleting subscription:', subId);
      const { error } = await deleteSimpleSubscription(subId);

      if (error) throw error;

      toast.success('✅ Suscripción eliminada correctamente');
      fetchData();
    } catch (err: any) {
      console.error('[Admin] deleteSubscription error:', err);
      toast.error(`❌ ${err.message || 'Error eliminando la suscripción'}`);
    } finally {
      setDeletingId(null);
    }
  };

  /**
   * Filtrar suscripciones a notificar: solo estado activo/confirmado y semáforo amarillo
   * (0 a 3 días para vencer). Excluye vencidas (rojo) y activas con mucho margen (verde).
   */
  const yellowSubsToNotify = useMemo(() => {
    return subs.filter(s => {
      const isActive = s.status === 'active' || s.status === 'confirmed' || s.status === 'Activo';
      if (!isActive) return false;
      const status = getTrafficLightStatus(s.next_renewal);
      return status === 'yellow';
    });
  }, [subs]);

  const handleNotifyBulk = async () => {
    if (notifyingBulk) return;
    const targets = yellowSubsToNotify;
    if (targets.length === 0) {
      toast.info('No hay clientes con vencimiento en 3 días o menos.');
      return;
    }

    if (!window.confirm(`Se enviarán ${targets.length} notificación(es) de vencimiento. ¿Continuar?`)) {
      return;
    }

    setNotifyingBulk(true);
    let success = 0;
    let failed = 0;
    const whatsappLinks: string[] = [];

    for (const sub of targets) {
      try {
        const profile: any = (sub as any).profile;
        const clientName = profile?.display_name || profile?.email?.split('@')[0] || 'Cliente';
        const days = getDaysUntilExpiry(sub.next_renewal);
        const expiryDate = sub.next_renewal
          ? formatUTCDate(sub.next_renewal)
          : 'pronto';
        const dayLabel = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`;
        const message =
          `Hola ${clientName}, te recordamos que tu servicio de ${sub.service_name} vence ${dayLabel} ` +
          `(${expiryDate}). Renueva ahora para no perder el acceso. — Vortex Streaming`;

        const result = await createSubscriptionExpirationNotification(
          sub.user_id,
          sub.id,
          sub.service_name,
        );

        const waLink = result?.data?.wa_link;
        const finalMessage = result?.data?.message || message;
        if (waLink) {
          whatsappLinks.push(waLink);
        } else {
          const phone = profile?.phone;
          if (phone) {
            whatsappLinks.push(getWhatsAppUrl(finalMessage, phone));
          }
        }

        if (result.error) {
          const messageErr = result.error?.message || result.error?.error || (typeof result.error === 'string' ? result.error : JSON.stringify(result.error));
          console.warn('[BulkNotify] notify-expiration error for', sub.id, messageErr);
          // Aún contamos como éxito si tenemos al menos canal WhatsApp; si no, fallo.
          const phone = profile?.phone;
          if (phone || result?.data?.wa_link) success++; else failed++;
        } else {
          success++;
        }
      } catch (err) {
        console.error('[BulkNotify] Error notificando suscripción', sub.id, err);
        failed++;
      }
    }

    // Abrir hasta 5 ventanas de WhatsApp para evitar bloqueo de pop-ups masivo.
    whatsappLinks.slice(0, 5).forEach((url, idx) => {
      setTimeout(() => window.open(url, '_blank'), idx * 250);
    });

    if (failed === 0) {
      toast.success(`✅ ${success} alerta(s) procesada(s) con éxito.`);
    } else {
      toast.warning(`Procesadas: ${success}. Fallidas: ${failed}.`);
    }

    setNotifyingBulk(false);
  };

  const confirmRenewal = async (sub: Subscription) => {
    setConfirming(sub.id);
    try {
      console.debug('[Admin] Confirming renewal for subscription:', sub.id);

      const result = await approvePayment(sub.id);
      if (!result.ok) {
        throw new Error(result.error || 'Error al confirmar renovación');
      }

      toast.success('✅ Renovación confirmada — estado actualizado a activo');
      fetchData();
    } catch (err: any) {
      console.error('[Admin] confirmRenewal error:', err);
      toast.error(`❌ ${err.message || 'Error al confirmar renovación'}`);
    } finally {
      setConfirming(null);
    }
  };

  const handleApprovePayment = async (subId: string) => {
    setConfirming(subId);
    try {
      const result = await approvePayment(subId);
      if (!result.ok) {
        throw new Error(result.error || 'Error aprobando pago');
      }

      toast.success('Pago aprobado. Suscripción activada.');
      fetchData();
    } catch (err: any) {
      console.error('[Admin] approve error:', err);
      toast.error('Error aprobando pago');
    } finally {
      setConfirming(null);
    }
  };

  const addManualRecord = async () => {
    if (!form.clientName || !form.serviceName || !form.startDate || !form.expiryDate) {
      toast.error('Completa todos los campos obligatorios');
      return;
    }

    try {
      console.debug('[Admin] Creating manual subscription');

      const startDate = new Date(form.startDate);
      const expiryDate = form.expiryDate ? new Date(form.expiryDate) : null;
      const { data: serviceInfo, error: serviceError } = await supabase
        .from('services')
        .select('plan_type')
        .ilike('name', form.serviceName)
        .maybeSingle();

      if (serviceError) throw serviceError;
      const planType = serviceInfo?.plan_type ? String(serviceInfo.plan_type).trim() : '';
      if (!planType) {
        throw new Error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
      }
      const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
        ? PLAN_TYPE_TO_DAYS[planType]
        : null;
      if (!durationDays || durationDays <= 0) {
        throw new Error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.');
      }

      const autoCalculatedExpiryDate = calculateNextRenewal({
        isFirstApproval: true,
        currentExpiry: null,
        durationDays,
        approvalDate: startDate,
      });
      const effectiveExpiryDateObj = expiryDate && Number.isFinite(expiryDate.getTime())
        ? expiryDate
        : autoCalculatedExpiryDate;
      const effectiveExpiryDateISO = effectiveExpiryDateObj.toISOString().slice(0, 10);

      const payload = {
        user_id: null, // Para clientes externos, no hay user_id
        service_name: form.serviceName,
        status: 'pending_approval', // Cambiado: pendiente de aprobación
        next_renewal: getVETDateInputISO(effectiveExpiryDateISO),
        duration_days: durationDays,
        credential_email: form.email || null,
        credential_password: form.password || null,
        profile_name: form.profile || null,
        profile_pin: form.pin || null,
        // Nota: Para clientes externos, podríamos necesitar campos adicionales en la tabla
      };

      const { error } = await supabase.from('subscriptions').insert([payload]);

      if (error) throw error;

      toast.success('Suscripción manual creada');
      setShowAdd(false);
      setForm({ clientName: '', serviceName: '', startDate: '', expiryDate: '', email: '', password: '', profile: '', pin: '' });
      fetchData();
    } catch (err: any) {
      console.error('[Admin] addManualRecord error:', err);
      toast.error(`Error: ${err.message || 'Error al crear suscripción'}`);
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case 'Activo': return 'bg-emerald-500/20 text-emerald-400';
      case 'active': return 'bg-emerald-500/20 text-emerald-400';
      case 'confirmed': return 'bg-emerald-500/20 text-emerald-400';
      case 'Pendiente de Pago': return 'bg-amber-500/20 text-amber-400';
      case 'expired': return 'bg-destructive/20 text-destructive';
      case 'pending_approval': return 'bg-amber-500/20 text-amber-400';
      case 'procesando_credenciales': return 'bg-blue-500/20 text-blue-400';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'Activo': return 'Activo';
      case 'active': return 'Activo';
      case 'confirmed': return 'Confirmado';
      case 'Pendiente de Pago': return 'Pendiente de Pago';
      case 'expired': return 'Vencido';
      case 'pending_approval': return 'Pendiente';
      case 'procesando_credenciales': return 'Pendiente de Credenciales';
      default: return status;
    }
  };

  const getUserName = (profile?: Profile, userId?: string) => {
    return profile?.display_name || profile?.email || userId || 'Cliente sin nombre';
  };

  const getUserEmail = (profile?: Profile) => {
    return profile?.email || 'No disponible';
  };

  const getInitials = (value: string) => {
    const parts = value.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'CL';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const filteredSubs = useMemo(() => {
    let filtered = subs;
    
    if (statusFilter !== 'all') {
      filtered = filtered.filter(sub => sub.status === statusFilter);
    }
    
    if (!searchQuery.trim()) return filtered;
    
    const query = searchQuery.toLowerCase().trim();
    return filtered.filter(sub => {
      const clientName = (sub.profile?.display_name || sub.profile?.email || sub.user_id || '').toLowerCase();
      const serviceName = (sub.service_name || '').toLowerCase();
      const uniqueId = `vortex-${sub.id?.slice(0, 8) || 'unknown'}`.toLowerCase();
      
      return (
        clientName.includes(query) ||
        serviceName.includes(query) ||
        uniqueId.includes(query)
      );
    });
  }, [subs, searchQuery, statusFilter]);

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;

  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      await exportSubscriptionsToExcel(
        filteredSubs.map((sub) => ({
          id: sub.id,
          client_label: sub.profile?.display_name || sub.profile?.email || sub.user_id || 'Cliente sin nombre',
          user_id: sub.user_id,
          service_name: sub.service_name,
          credential_email: sub.credential_email,
          credential_password: sub.credential_password,
          profile_name: sub.profile_name || sub.profile?.display_name || null,
          next_renewal: sub.next_renewal || null,
          created_at: sub.created_at,
          status: sub.status,
          price: (sub as any).price ?? 0,
        })),
        `suscripciones-streaming-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success('Reporte exportado a Excel');
    } catch (error) {
      console.error('[Admin] Excel export error:', error);
      toast.error('No se pudo exportar el reporte a Excel');
    } finally {
      setExportingExcel(false);
    }
  };

  // Group filtered subs by user
  const groupedUsers = useMemo(() => {
    const groups = new Map<string, {
      userId: string;
      name: string;
      email: string;
      subs: (Subscription & { profile?: Profile })[];
    }>();

    filteredSubs.forEach((sub) => {
      const userId = sub.user_id || sub.profile?.email || sub.profile?.display_name || sub.id;
      const name = getUserName(sub.profile, sub.user_id);
      const email = sub.profile?.email || '';
      const entry = groups.get(userId);

      if (!entry) {
        groups.set(userId, { userId, name, email, subs: [sub] });
      } else {
        entry.subs.push(sub);
      }
    });

    return Array.from(groups.values());
  }, [filteredSubs]);

  const allUserIds = groupedUsers.map((group) => group.userId);
  const isAllExpanded = expandedUserIds.length > 0 && expandedUserIds.length === groupedUsers.length;

  const toggleExpandAll = () => {
    setExpandedUserIds(isAllExpanded ? [] : allUserIds);
  };

  const toggleUserExpansion = (userId: string) => {
    setExpandedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const summaryText = `${groupedUsers.length} usuario${groupedUsers.length === 1 ? '' : 's'} · ${filteredSubs.length} suscripciones total`;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <CalendarClock className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Gestión de Suscripciones</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleNotifyBulk}
            disabled={notifyingBulk || yellowSubsToNotify.length === 0}
            title={
              yellowSubsToNotify.length === 0
                ? 'No hay clientes con vencimiento en 3 días o menos'
                : `Enviar alerta a ${yellowSubsToNotify.length} cliente(s) próximos a vencer`
            }
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            {notifyingBulk ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bell className="w-3.5 h-3.5" />
            )}
            Notificar Vencimientos ({yellowSubsToNotify.length})
          </button>
          <button
            type="button"
            onClick={toggleExpandAll}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary/70 text-sm font-semibold text-foreground hover:bg-secondary transition"
          >
            {isAllExpanded ? 'Contraer todo' : 'Expandir todo'}
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel || filteredSubs.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            {exportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Exportar a Excel
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl gradient-neon text-primary-foreground text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Nueva Suscripción Manual
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar por cliente, email o servicio..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-3 rounded-xl bg-secondary/60 border border-border text-sm placeholder-muted-foreground hover:border-primary/50 focus:outline-none focus:border-primary transition-colors"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <div>{summaryText}</div>
          <div className="flex gap-2 overflow-x-auto">
            {[
              { value: 'all', label: 'Todas' },
              { value: 'Pendiente de Pago', label: 'Confirmaciones Pendientes' },
              { value: 'Activo', label: 'Activas' },
              { value: 'expired', label: 'Vencidas' },
            ].map(tab => (
              <button
                key={tab.value}
                onClick={() => setStatusFilter(tab.value)}
                className={`px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
                  statusFilter === tab.value
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary/60 text-muted-foreground hover:bg-secondary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {showAdd && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="bg-black/40 border border-white/10 backdrop-blur-xl rounded-xl p-5 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-semibold text-sm">Nueva Suscripción Manual</h3>
            <button onClick={() => setShowAdd(false)} className="p-1 rounded-lg hover:bg-secondary"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Nombre del Cliente</label>
              <input
                value={form.clientName}
                onChange={e => setForm(f => ({ ...f, clientName: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
                placeholder="Ej: Juan Pérez"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Servicio</label>
              <select
                value={form.serviceName}
                onChange={e => setForm(f => ({ ...f, serviceName: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
              >
                <option value="">Seleccionar servicio...</option>
                {services.map(s => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Fecha de Inicio</label>
              <input
                type="date"
                value={form.startDate}
                onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Fecha de Vencimiento</label>
              <input
                type="date"
                value={form.expiryDate}
                onChange={e => setForm(f => ({ ...f, expiryDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Usuario/Email</label>
              <input
                value={form.email}
                onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
                placeholder="usuario@servicio.com"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Contraseña</label>
              <input
                type="password"
                value={form.password}
                onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
                placeholder="Contraseña del servicio"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Perfil (opcional)</label>
              <input
                value={form.profile}
                onChange={e => setForm(f => ({ ...f, profile: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
                placeholder="Nombre del perfil"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">PIN (opcional)</label>
              <input
                value={form.pin}
                onChange={e => setForm(f => ({ ...f, pin: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border"
                placeholder="PIN del perfil"
              />
            </div>
          </div>
          <button
            onClick={addManualRecord}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-neon text-primary-foreground text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Crear Suscripción
          </button>
        </motion.div>
      )}

      <div className="space-y-4">
        {groupedUsers.length === 0 ? (
          <div className="bg-black/40 border border-white/10 rounded-3xl p-8 text-center text-slate-400 text-sm">
            No hay suscripciones disponibles.
          </div>
        ) : (
          groupedUsers.map((group) => {
            const isOpen = expandedUserIds.includes(group.userId);
            const expiringSoon = group.subs.some((sub) => {
              const days = getDaysUntilExpiry(sub.next_renewal);
              return days <= 5;
            });

            return (
              <div key={group.userId} className="bg-black/40 border border-white/10 backdrop-blur-xl rounded-3xl overflow-hidden">
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 border-b border-border bg-secondary/15">
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[rgba(26,111,255,0.2)] text-[11px] font-medium text-[#60a5fa]">
                      {getInitials(group.name)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium text-white truncate">{group.name}</p>
                      <p className="text-[10.5px] text-[rgba(255,255,255,0.35)] truncate">{group.email}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="status-chip info">{group.subs.length} suscripciones</span>
                    {expiringSoon && <span className="status-chip warning">Vence pronto</span>}
                    <button
                      type="button"
                      onClick={() => toggleUserExpansion(group.userId)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-secondary/80 px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-secondary"
                    >
                      <span>{isOpen ? 'Contraer' : 'Expandir'}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="overflow-x-auto px-4 pb-4 pt-2">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead>
                        <tr className="border-b border-border/50 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                          <th className="px-4 py-3 text-left">Servicio</th>
                          <th className="px-4 py-3 text-left">Estado</th>
                          <th className="px-4 py-3 text-left">Próxima renovación</th>
                          <th className="px-4 py-3 text-center">Días</th>
                          <th className="px-4 py-3 text-left">Contraseña</th>
                          <th className="px-4 py-3 text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.subs.map((sub) => {
                          const days = getDaysUntilExpiry(sub.next_renewal);
                          const expiresSoon = days <= 5;
                          const passwordLabel = sub.credential_password ? '••••••••' : 'No disponible';
                          const shouldShowWhatsApp = expiresSoon && !!sub.user_id;

                          return (
                            <tr key={sub.id} className="border-b border-white/5 last:border-0 hover:bg-secondary/10 transition-colors">
                              <td className="px-4 py-3 text-foreground">{sub.service_name}</td>
                              <td className="px-4 py-3">
                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase ${statusColor(sub.status)}`}>
                                  {statusLabel(sub.status)}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-muted-foreground text-xs">{sub.next_renewal ? formatUTCDate(sub.next_renewal) : 'No disponible'}</td>
                              <td className="px-4 py-3 text-center">
                                <span className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[10px] font-semibold ${expiresSoon ? 'bg-amber-500/10 text-amber-300' : 'bg-emerald-500/10 text-emerald-300'}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${expiresSoon ? 'bg-amber-300' : 'bg-emerald-300'}`} />
                                  {days >= 0 ? `${days} días` : 'Vencido'}
                                </span>
                              </td>
                              <td className={`px-4 py-3 ${sub.credential_password ? 'text-white' : 'text-muted-foreground'}`}>{passwordLabel}</td>
                              <td className="px-4 py-3">
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openReceiptModal(sub.user_id)}
                                    disabled={!sub.user_id || (sub.user_id in receiptAvailableByUser && !receiptAvailableByUser[sub.user_id])}
                                    className="icon-btn"
                                    title="Ver comprobante"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => editingId === sub.id ? setEditingId(null) : startEdit(sub)}
                                    className="icon-btn"
                                    title="Editar suscripción"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  {sub.service_name?.includes('+') && (
                                    <ComboSubscriptionCredentials
                                      subscriptionId={sub.id}
                                      serviceName={sub.service_name}
                                      triggerLabel="Credenciales"
                                    />
                                  )}
                                  {shouldShowWhatsApp && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const clientName = sub.profile?.display_name || sub.profile?.email || 'Cliente';
                                        const serviceName = sub.service_name || 'tu servicio';
                                        const expiryDate = sub.next_renewal
                                          ? formatUTCDate(sub.next_renewal)
                                          : 'próximamente';

                                        const message = `Hola ${clientName} 👋, te recordamos que tu suscripción de *${serviceName}* vence el *${expiryDate}*. Para renovar y continuar disfrutando del servicio, contáctanos. ¡Gracias por preferirnos! 🎬`;
                                        const encodedMessage = encodeURIComponent(message);
                                        const waUrl = adminWhatsApp
                                          ? `https://wa.me/${adminWhatsApp}?text=${encodedMessage}`
                                          : `https://wa.me/?text=${encodedMessage}`;

                                        window.open(waUrl, '_blank');
                                      }}
                                      className="rounded-xl border px-2 py-1 text-[10px] font-semibold text-[#4ade80] bg-[rgba(34,197,94,0.1)] border-[rgba(34,197,94,0.25)]"
                                      title="Notificar vía WhatsApp"
                                    >
                                      Avisar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSubscription(sub.id)}
                                    disabled={deletingId === sub.id}
                                    className="icon-btn danger"
                                    title="Eliminar suscripción"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
        {receiptModalOpen && (
          <AnimatePresence>
            <motion.div
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <button
                type="button"
                onClick={closeReceiptModal}
                className="absolute inset-0 bg-black/55 backdrop-blur-sm"
                aria-label="Cerrar modal de comprobante"
              />

              <motion.div
                initial={{ opacity: 0, scale: 0.97, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 12 }}
                className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-border bg-background shadow-2xl"
              >
                <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
                  <div>
                    <p className="text-sm font-semibold">Previsualizar comprobante</p>
                    <p className="text-xs text-muted-foreground">Revisa el recibo sin exponer enlaces largos.</p>
                  </div>
                  <button
                    type="button"
                    onClick={closeReceiptModal}
                    className="rounded-full p-2 text-muted-foreground hover:bg-secondary transition"
                    aria-label="Cerrar previsualización"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="max-h-[calc(100vh-8rem)] overflow-auto p-5">
                  {receiptModalLoading ? (
                    <div className="flex min-h-[240px] items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                  ) : receiptModalError ? (
                    <div className="rounded-3xl border border-destructive/30 bg-destructive/10 p-6 text-center text-sm text-destructive">
                      <p>{receiptModalError}</p>
                    </div>
                  ) : selectedReceiptUrl ? (
                    <div className="space-y-4">
                      <div className="rounded-3xl bg-black/5 p-4">
                        <ReceiptImageViewer
                          receiptUrl={selectedReceiptUrl}
                          altText="Comprobante de pago"
                          className="w-full max-h-[70vh] object-contain"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={closeReceiptModal}
                          className="rounded-xl px-4 py-2 bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition"
                        >
                          Cerrar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-3xl border border-muted-foreground/20 bg-secondary/80 p-6 text-center text-sm text-muted-foreground">
                      No se encontró ningún comprobante disponible para esta suscripción.
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          </AnimatePresence>
        )}
        {subs.length === 0 && (
          <div className="glass rounded-xl p-8 text-center text-muted-foreground text-sm">No hay suscripciones registradas</div>
        )}
        {subs.length > 0 && filteredSubs.length === 0 && (
          <div className="glass rounded-xl p-8 text-center text-muted-foreground text-sm">
            No se encontraron resultados para "{searchQuery}". Intenta buscar por cliente, servicio o ID.
          </div>
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Loader2, Zap, Download, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import ReceiptImageViewer from './ReceiptImageViewer';
import { resolveReceiptPublicUrl } from './receiptPreviewUtils';
import { ManualSubscriptionModal } from './ManualSubscriptionModal';
import { EditSubscriptionModal } from './EditSubscriptionModal';
import { UserSubscriptionGroupComponent, type UserGroup } from './UserSubscriptionGroupComponent';
import { approvePayment } from '@/services/orderService';
import { exportSubscriptionsToExcel } from '@/lib/subscriptionExcelExport';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { useAuth } from '@/hooks/useAuth';
import type { ServiceRowData } from './ServiceRow';
/**
 * AdminSubscriptionsNew — Vista en tabla con filas independientes (Sandboxing).
 * Cada ServiceRow gestiona su propio estado. Si una fila falla, el resto sigue.
 * Características:
 * - Sincronización automática de órdenes a suscripciones
 * - Creación manual de suscripciones
 * - Semáforo automático por vencimiento
 */
export default function AdminSubscriptionsNew() {
  const [rows, setRows] = useState<ServiceRowData[]>([]);
  const [highlightedRows, setHighlightedRows] = useState<Record<string, boolean>>({});
  const [approvingSubIds, setApprovingSubIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled'>('all');
  const [pendingRenewalScope, setPendingRenewalScope] = useState<'all' | 'renewals'>('all');
  const MANUAL_MODAL_KEY = 'admin_manual_subscription_modal_open_v1';
  const [showManualModal, setShowManualModal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(MANUAL_MODAL_KEY) === 'true';
  });
  const [services, setServices] = useState<Array<{ id: string; name: string; price: number; plan_type: string | null }>>([]);
  const [providerCosts, setProviderCosts] = useState<Array<{ id: string; service_name: string; cost_per_account: number | null; cost_per_profile: number | null; profiles_per_account: number | null; tipo: string | null; is_active: boolean; service_id?: string | null }>>([]);
  const [providerAccounts, setProviderAccounts] = useState<Array<{ service_name: string; credential_email: string | null }>>([]);
  const [resellerPrices, setResellerPrices] = useState<Array<{ user_id: string; service_id: string; custom_price: number | null }>>([]);
  const [syncing, setSyncing] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<ServiceRowData | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptModalLoading, setReceiptModalLoading] = useState(false);
  const [selectedReceiptUrl, setSelectedReceiptUrl] = useState<string | null>(null);
  const [receiptModalError, setReceiptModalError] = useState<string | null>(null);
  const [receiptAvailableBySubscriptionId, setReceiptAvailableBySubscriptionId] = useState<Record<string, boolean>>({});
  const [receiptAvailableByUserId, setReceiptAvailableByUserId] = useState<Record<string, boolean>>({});
  const [receiptOwnerLabel, setReceiptOwnerLabel] = useState<string>('');
  const [currentReceiptSubscriptionId, setCurrentReceiptSubscriptionId] = useState<string | undefined>(undefined);
  const [currentReceiptUserId, setCurrentReceiptUserId] = useState<string | undefined>(undefined);
  const [deletingReceipt, setDeletingReceipt] = useState(false);
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});
  const [fetchError, setFetchError] = useState<string | null>(null);
  const isMountedRef = useRef(true);
  const profileCacheRef = useRef<Map<string, { display_name: string | null; email: string | null; phone: string | null; profile_phone: string | null }>>(new Map());
  const highlightTimerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  /**
   * Cargar los servicios disponibles para el selector
   */
  const fetchServices = async () => {
    try {
      const { data, error } = await supabase
        .from('services')
        .select('id, name, price, plan_type')
        .eq('is_available', true)
        .order('name');

      if (error) throw error;
      setServices(data || []);
    } catch (err) {
      console.error('[AdminSubscriptionsNew] Error fetching services:', err);
    }
  };

  /**
   * Sincronizar órdenes completadas a suscripciones pendientes
   */
  const parseDurationDaysFromProductName = (productName: string): number => {
    const durationMatch = productName.match(/(\d{1,3})\s*(?:dí?as|days|d)\b/i);
    if (durationMatch) {
      const parsed = Number(durationMatch[1]);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
    return 30;
  };

  const extractResellerPriceFromNotes = (notes?: string | null): number | null => {
    if (!notes) return null;
    const match = notes.match(/reseller_price:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (!match) return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const handleSyncOrders = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, user_id, customer_email, product_name, total, notes, status, created_at' as any)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      const orders = ((data as any) ?? []) as Array<{
        id: string;
        user_id: string;
        customer_email: string;
        product_name: string;
        total: number;
        notes?: string | null;
        status: string;
        created_at: string;
      }>;

      if (orders.length === 0) {
        toast.info('ℹ️ No hay órdenes pendientes para sincronizar');
        return;
      }

      let synced = 0;
      let failed = 0;

      for (const order of orders) {
        try {
          const userId = order.user_id || undefined;
          let resolvedUserId = userId;

          if (!resolvedUserId && order.customer_email) {
            const { data: profile, error: profileError } = await supabase
              .from('profiles')
              .select('user_id')
              .eq('email', order.customer_email)
              .maybeSingle();

            if (profileError) throw profileError;
            if (profile?.user_id) resolvedUserId = profile.user_id;
          }

          if (!resolvedUserId) {
            throw new Error('No se pudo enlazar la orden a un usuario registrado');
          }

          const cleanServiceName = order.product_name?.replace(/\s*x\d+$/i, '').trim() || order.product_name;

          const { data: existingSubscriptions, error: subError } = await supabase
            .from('subscriptions')
            .select('id, service_id, service_name, next_renewal, duration_days, status')
            .eq('user_id', resolvedUserId)
            .eq('status', 'active')
            .ilike('service_name', `%${cleanServiceName}%`)
            .order('created_at', { ascending: false })
            .limit(1);

          if (subError) throw subError;

          const now = new Date();
          const resellerPrice = extractResellerPriceFromNotes(order.notes);

          if (existingSubscriptions && existingSubscriptions.length > 0) {
            const [current] = existingSubscriptions;
            const baseDate = current.next_renewal ? new Date(current.next_renewal) : null;
            const effectiveBase = Number.isNaN(baseDate?.getTime() ?? NaN) ? null : baseDate;
            const serviceId = (current as any)?.service_id ?? null;
            const serviceName = (current as any)?.service_name ?? '';

            let planType: string | null = null;
            if (serviceId) {
              const { data: serviceInfo } = await supabase
                .from('services')
                .select('plan_type')
                .eq('id', serviceId)
                .maybeSingle();
              planType = serviceInfo?.plan_type ?? null;
            }
            if (!planType && serviceName) {
              const { data: serviceInfo } = await supabase
                .from('services')
                .select('plan_type')
                .ilike('name', serviceName)
                .maybeSingle();
              planType = serviceInfo?.plan_type ?? null;
            }
            if (!planType || String(planType).trim() === '') {
              throw new Error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
            }
            const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
              ? PLAN_TYPE_TO_DAYS[planType]
              : null;
            if (!durationDays || durationDays <= 0) {
              throw new Error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.');
            }
            const updatedRenewal = calculateNextRenewal({
              isFirstApproval: false,
              currentExpiry: effectiveBase,
              durationDays,
            });

            const updateData: Record<string, any> = {
              status: 'active',
              last_renewal: now.toISOString(),
              next_renewal: updatedRenewal.toISOString(),
              duration_days: durationDays,
            };
            if (resellerPrice !== null) {
              updateData.custom_price = resellerPrice;
            }

            const { error: updateError } = await supabase
              .from('subscriptions')
              .update(updateData)
              .eq('id', current.id);

            if (updateError) throw updateError;
          } else {
            const { data: catalogService, error: catalogError } = await supabase
              .from('services')
              .select('id, plan_type')
              .ilike('name', cleanServiceName)
              .maybeSingle();
            if (catalogError) throw catalogError;
            const planType = catalogService?.plan_type ? String(catalogService.plan_type).trim() : '';
            if (!planType) {
              throw new Error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
            }
            const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
              ? PLAN_TYPE_TO_DAYS[planType]
              : null;
            if (!durationDays || durationDays <= 0) {
              throw new Error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.');
            }
            const { error: insertError } = await supabase
              .from('subscriptions')
              .insert([{
                user_id: resolvedUserId,
                service_id: catalogService?.id ?? null,
                service_name: cleanServiceName,
                status: 'active',
                duration_days: durationDays,
                last_renewal: now.toISOString(),
                next_renewal: calculateNextRenewal({
                  isFirstApproval: true,
                  currentExpiry: null,
                  durationDays,
                }).toISOString(),
                custom_price: resellerPrice,
              }]);

            if (insertError) throw insertError;
          }

          const { error: orderUpdateError } = await supabase
            .from('orders')
            .update({ status: 'completed' })
            .eq('id', order.id)
            .eq('status', 'pending');

          if (orderUpdateError) throw orderUpdateError;

          synced++;
        } catch (orderErr: any) {
          failed++;
          console.warn('[AdminSubscriptionsNew] Sync failed for order:', order.id, orderErr?.message || orderErr);
        }
      }

      toast.success(`✅ Sincronización completada: ${synced} órdenes procesadas${failed > 0 ? `, ${failed} fallidas` : ''}`);
      fetchAll();
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] Sync error:', err);
      toast.error(err?.message || 'Error sincronizando órdenes');
    } finally {
      setSyncing(false);
    }
  };

  /**
   * Cargar todas las suscripciones y perfil de usuarios
   */
  const getProfileLabel = (profile: { display_name: string | null; email: string | null; phone: string | null; profile_phone: string | null } | null, subscription: any) => {
    return profile?.display_name || profile?.email || subscription.user_id?.slice(0, 8) || 'Desconocido';
  };


  const activeSubscriptionCountByEmail = useMemo(() => {
    const counts: Record<string, number> = {};
    rows.forEach((row) => {
      const email = row.credential_email?.trim().toLowerCase();
      if (!email) return;
      if (row.status === 'active' || row.status === 'confirmed') {
        counts[email] = (counts[email] || 0) + 1;
      }
    });
    return counts;
  }, [rows]);

  const findProviderCostForSubscription = useCallback((subscription: ServiceRowData) => {
    const email = subscription.credential_email?.trim().toLowerCase() || '';

    if (subscription.service_id) {
      const profileCost = providerCosts.find(
        (cost) => cost.is_active && cost.tipo === 'profile' && cost.service_id === subscription.service_id
      );
      if (profileCost) return profileCost;
    }

    if (email) {
      let accountCost = providerCosts.find(
        (cost) =>
          cost.is_active &&
          cost.tipo === 'account' &&
          (cost as any).credential_email?.trim().toLowerCase() === email
      );

      if (!accountCost) {
        const accountEntry = providerAccounts.find((acc) => acc.credential_email?.trim().toLowerCase() === email);
        if (accountEntry) {
          accountCost = providerCosts.find(
            (cost) =>
              cost.is_active &&
              cost.tipo === 'account' &&
              cost.service_name?.toLowerCase() === accountEntry.service_name?.toLowerCase()
          );
        }
      }

      if (accountCost) return accountCost;
    }

    const exactCost = providerCosts.find(
      (cost) => cost.is_active && cost.service_name?.toLowerCase() === subscription.service_name?.toLowerCase()
    );
    if (exactCost) return exactCost;

    return providerCosts.find(
      (cost) => cost.is_active && subscription.service_name?.toLowerCase().includes(cost.service_name?.toLowerCase() || '')
    ) || null;
  }, [providerAccounts, providerCosts]);

  const calculateSubscriptionProfit = useCallback((subscription: ServiceRowData): number | null => {
    if (!subscription.service_id) return null;

    const providerCost = providerCosts.find(
      (cost) =>
        cost.is_active &&
        cost.tipo === 'profile' &&
        cost.service_id === subscription.service_id
    );

    if (!providerCost || providerCost.cost_per_profile == null) return null;

    const costPerProfile = Number(providerCost.cost_per_profile) || 0;
    const resellerPrice = resellerPrices.find(
      (row) =>
        row.user_id === subscription.user_id &&
        row.service_id === subscription.service_id
    );

    if (
      resellerPrice &&
      resellerPrice.custom_price !== null &&
      resellerPrice.custom_price !== undefined
    ) {
      return Number(resellerPrice.custom_price) - costPerProfile;
    }

    const servicePrice = services.find((service) => service.id === subscription.service_id)?.price;
    if (typeof servicePrice !== 'number') return null;

    return servicePrice - costPerProfile;
  }, [providerCosts, resellerPrices, services]);

  const rowsWithProfit = useMemo(() => {
    return rows.map((row) => ({
      ...row,
      profit: calculateSubscriptionProfit(row),
    }));
  }, [calculateSubscriptionProfit, rows]);

  const clearHighlightTimer = (id: string) => {
    const existing = highlightTimerRef.current[id];
    if (existing) {
      clearTimeout(existing);
      delete highlightTimerRef.current[id];
    }
  };

  const highlightRow = (id: string) => {
    if (!id) return;
    clearHighlightTimer(id);
    setHighlightedRows((prev) => ({ ...prev, [id]: true }));
    highlightTimerRef.current[id] = setTimeout(() => {
      setHighlightedRows((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete highlightTimerRef.current[id];
    }, 1800);
  };

  const fetchProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('user_id, display_name, email, phone, profile_phone')
      .eq('user_id', userId)
      .single();

    if (error) {
      console.warn('[AdminSubscriptionsNew] Error fetching profile for realtime update:', error);
      return null;
    }

    return data as { user_id: string; display_name: string | null; email: string | null; phone: string | null; profile_phone: string | null };
  };

  const mapSubscriptionRow = (subscription: any, profile?: { display_name: string | null; email: string | null; phone: string | null; profile_phone: string | null } | null): ServiceRowData => {
    const prof = profile || profileCacheRef.current.get(subscription.user_id) || null;
    return {
      id: subscription.id,
      user_id: subscription.user_id,
      service_name: subscription.service_name,
      status: subscription.status,
      next_renewal: subscription.next_renewal,
      last_renewal: subscription.last_renewal,
      credential_email: subscription.credential_email,
      credential_password: subscription.credential_password,
      profile_name: subscription.profile_name,
      profile_pin: subscription.profile_pin,
      subscription_code: subscription.subscription_code ?? null,
      receipt_url: subscription.receipt_url ?? null,
      phone: prof?.phone ?? prof?.profile_phone ?? undefined,
      profile_phone: prof?.profile_phone ?? prof?.phone ?? undefined,
      profile_display_name: prof?.display_name ?? null,
      profile_email: prof?.email ?? null,
      service_id: subscription.service_id ?? null,
      client_label: getProfileLabel(prof, subscription),
      order_id: null,
    };
  };

  const fetchAll = async () => {
    try {
      setFetchError(null);
      setLoading(true);
      const [subsRes, profilesRes, costsRes, accountsRes, resellerPricesRes] = await Promise.all([
        supabase
          .from('subscriptions')
          .select('id, user_id, service_name, status, next_renewal, last_renewal, credential_email, credential_password, profile_name, profile_pin, receipt_url, service_id')
          .order('created_at', { ascending: false }),
        supabase.from('profiles').select('user_id, display_name, email, phone, profile_phone'),
        supabase.from('provider_costs').select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, tipo, is_active, service_id'),
        supabase.from('provider_accounts').select('service_name, credential_email'),
        supabase.from('reseller_prices').select('user_id:reseller_id, service_id, custom_price'),
      ]);

      if (subsRes.error) {
        const message = subsRes.error.message || 'Error cargando suscripciones';
        setFetchError(message);
        toast.error(message);
        return;
      }

      const profileMap = new Map<string, { display_name: string | null; email: string | null; phone: string | null; profile_phone: string | null }>();
      (profilesRes.data || []).forEach((p: any) => profileMap.set(p.user_id, {
        display_name: p.display_name,
        email: p.email,
        phone: p.phone,
        profile_phone: p.profile_phone,
      }));
      profileCacheRef.current = profileMap;
      setProviderCosts((costsRes.data as any[]) || []);
      setProviderAccounts((accountsRes.data as any[]) || []);
      setResellerPrices((resellerPricesRes.data as any[]) || []);

      const mapped: ServiceRowData[] = (subsRes.data || []).map((s: any) => {
        const prof = profileMap.get(s.user_id) ?? null;
        return mapSubscriptionRow(s, prof);
      });

      if (isMountedRef.current) {
        setRows(mapped);
        fetchReceiptAvailability(mapped);
      }
    } catch (err: any) {
      const message = err?.message || 'Error cargando suscripciones';
      console.error('[AdminSubscriptionsNew] fetch error', err);
      setFetchError(message);
      toast.error(message);
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  };

  const fetchReceiptAvailability = async (rows: ServiceRowData[]) => {
    try {
      const subscriptionIds = Array.from(new Set(rows.map((row) => row.id))).filter(Boolean);
      const userIds = Array.from(new Set(rows.map((row) => row.user_id))).filter(Boolean);
      
      if (subscriptionIds.length === 0 && userIds.length === 0) {
        setReceiptAvailableBySubscriptionId({});
        setReceiptAvailableByUserId({});
        return;
      }

      // ⭐ NUEVA LÓGICA: Buscar en subscriptions.receipt_url (donde se guardan ahora)
      const subscriptionsQuery = supabase
        .from('subscriptions')
        .select('id, user_id, receipt_url')
        .neq('receipt_url', null);

      const { data: subscriptionsData, error: subsError } = await (async () => {
        if (subscriptionIds.length > 0 && userIds.length > 0) {
          return subscriptionsQuery.or(
            `id.in.(${subscriptionIds.join(',')}),user_id.in.(${userIds.join(',')})`
          );
        }
        if (subscriptionIds.length > 0) {
          return subscriptionsQuery.in('id', subscriptionIds);
        }
        return subscriptionsQuery.in('user_id', userIds);
      })();

      if (subsError) {
        console.warn('[AdminSubscriptionsNew] subscriptions receipt_url load error:', subsError);
      }

      // ⭐ FALLBACK: También buscar en payment_history para compatibilidad hacia atrás
      // Búsqueda más robusta: primero por subscription_id, luego por user_id
      let paymentData: any[] = [];

      // Intento 1: Buscar por subscription_id (más específico)
      if (subscriptionIds.length > 0) {
        const { data: phBySubId } = await supabase
          .from('payment_history')
          .select('subscription_id, user_id, receipt_url')
          .in('subscription_id', subscriptionIds)
          .neq('receipt_url', null)
          .order('created_at', { ascending: false });
        
        if (phBySubId && phBySubId.length > 0) {
          paymentData = [...paymentData, ...phBySubId];
          console.debug('[AdminSubscriptionsNew] Found receipts by subscription_id:', phBySubId.length);
        }
      }

      // Intento 2: También buscar por user_id para capturar comprobantes sin subscription_id asociado
      // (esto es importante para clientes que subieron comprobantes en pagos anteriores)
      if (userIds.length > 0) {
        const { data: phByUserId } = await supabase
          .from('payment_history')
          .select('subscription_id, user_id, receipt_url')
          .in('user_id', userIds)
          .neq('receipt_url', null)
          .order('created_at', { ascending: false });
        
        if (phByUserId && phByUserId.length > 0) {
          // Evitar duplicados: solo añadir si no está ya en paymentData
          const existingUserIds = new Set(paymentData.map((p: any) => p.user_id));
          const newReceipts = phByUserId.filter((r: any) => !existingUserIds.has(r.user_id));
          paymentData = [...paymentData, ...newReceipts];
          console.debug('[AdminSubscriptionsNew] Found receipts by user_id:', newReceipts.length);
        }
      }

      if (paymentData.length === 0) {
        console.debug('[AdminSubscriptionsNew] No receipt found in payment_history');
      }

      const subscriptionMap: Record<string, boolean> = {};
      const userMap: Record<string, boolean> = {};

      // Procesar subscriptions.receipt_url (PRIORIDAD)
      (subscriptionsData || []).forEach((item: any) => {
        if (item.receipt_url) {
          subscriptionMap[item.id] = true;
          if (item.user_id) userMap[item.user_id] = true;
        }
      });

      // Procesar payment_history.receipt_url (FALLBACK)
      (paymentData || []).forEach((item: any) => {
        if (item.receipt_url) {
          if (item.subscription_id) subscriptionMap[item.subscription_id] = true;
          if (item.user_id) userMap[item.user_id] = true;
        }
      });

      if (isMountedRef.current) {
        setReceiptAvailableBySubscriptionId(subscriptionMap);
        setReceiptAvailableByUserId(userMap);
      }
    } catch (err) {
      console.error('[AdminSubscriptionsNew] fetchReceiptAvailability error:', err);
    }
  };

  const openReceiptModal = async (subscriptionId: string | undefined, userId?: string | undefined, label?: string) => {
    setReceiptModalOpen(true);
    setReceiptModalLoading(true);
    setSelectedReceiptUrl(null);
    setReceiptModalError(null);
    setReceiptOwnerLabel(label || 'Comprobante de pago');
    setCurrentReceiptSubscriptionId(subscriptionId);
    setCurrentReceiptUserId(userId);

    try {
      let receiptUrl: string | null = null;

      // ⭐ PASO 1: Buscar en subscriptions.receipt_url (PRIORIDAD)
      if (subscriptionId) {
        const { data: subData, error: subError } = await supabase
          .from('subscriptions')
          .select('receipt_url')
          .eq('id', subscriptionId)
          .maybeSingle();

        if (!subError && subData?.receipt_url) {
          receiptUrl = subData.receipt_url;
          console.debug('[AdminSubscriptionsNew] Receipt found in subscriptions:', subscriptionId);
        }
      }

      // ⭐ PASO 2: Si no encontró en subscriptions, buscar en payment_history (FALLBACK)
      if (!receiptUrl) {
        // Búsqueda progresiva en payment_history:
        // 1. Primero por subscription_id (si existe)
        // 2. Luego por user_id (para casos donde subscription_id sea NULL)
        
        if (subscriptionId) {
          const { data: phBySub } = await supabase
            .from('payment_history')
            .select('receipt_url')
            .eq('subscription_id', subscriptionId)
            .neq('receipt_url', null)
            .order('created_at', { ascending: false })
            .limit(1);
          
          if (phBySub?.[0]?.receipt_url) {
            receiptUrl = phBySub[0].receipt_url;
            console.debug('[AdminSubscriptionsNew] Receipt found in payment_history by subscription_id');
          }
        }

        // Si no encontró por subscription_id, buscar por user_id
        if (!receiptUrl && userId) {
          const { data: phByUser } = await supabase
            .from('payment_history')
            .select('receipt_url')
            .eq('user_id', userId)
            .neq('receipt_url', null)
            .order('created_at', { ascending: false })
            .limit(1);
          
          if (phByUser?.[0]?.receipt_url) {
            receiptUrl = phByUser[0].receipt_url;
            console.debug('[AdminSubscriptionsNew] Receipt found in payment_history by user_id');
          }
        }
      }

      if (!receiptUrl) {
        setReceiptModalError('No se encontró comprobante para esta suscripción.');
        return;
      }

      const normalizedReceiptUrl = await resolveReceiptPublicUrl(receiptUrl, userId);

      if (!normalizedReceiptUrl) {
        setReceiptModalError('No se pudo resolver la URL del comprobante.');
      } else {
        setSelectedReceiptUrl(normalizedReceiptUrl);
      }
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] openReceiptModal error:', err);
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
    setReceiptOwnerLabel('');
    setCurrentReceiptSubscriptionId(undefined);
    setCurrentReceiptUserId(undefined);
  };

  const handleDeleteReceipt = async () => {
    if (!selectedReceiptUrl) return;
    setDeletingReceipt(true);
    try {
      const marker = '/object/public/receipts/';
      const markerIndex = selectedReceiptUrl.indexOf(marker);
      if (markerIndex !== -1) {
        const storagePath = selectedReceiptUrl.slice(markerIndex + marker.length).split('?')[0];
        const { error: storageError } = await supabase.storage
          .from('receipts')
          .remove([storagePath]);
        if (storageError) {
          console.warn('[AdminSubscriptionsNew] Error borrando archivo del storage:', storageError);
        }
      } else {
        console.warn('[AdminSubscriptionsNew] No se pudo determinar el path del storage para:', selectedReceiptUrl);
      }

      if (currentReceiptSubscriptionId) {
        await supabase
          .from('subscriptions')
          .update({ receipt_url: null })
          .eq('id', currentReceiptSubscriptionId)
          .eq('receipt_url', selectedReceiptUrl);
      }

      await supabase
        .from('payment_history')
        .update({ receipt_url: null })
        .eq('receipt_url', selectedReceiptUrl);

      if (currentReceiptSubscriptionId) {
        setReceiptAvailableBySubscriptionId((prev) => {
          const next = { ...prev };
          delete next[currentReceiptSubscriptionId];
          return next;
        });
      }
      if (currentReceiptUserId) {
        setReceiptAvailableByUserId((prev) => {
          const next = { ...prev };
          delete next[currentReceiptUserId];
          return next;
        });
      }

      toast.success('Comprobante eliminado correctamente');
      closeReceiptModal();
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] handleDeleteReceipt error:', err);
      toast.error(err?.message || 'Error eliminando el comprobante');
    } finally {
      setDeletingReceipt(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(MANUAL_MODAL_KEY, String(showManualModal));
  }, [showManualModal]);

  // Realtime: refrescar la tabla cuando se inserte/actualice/borre cualquier suscripción.
  useEffect(() => {
    const channel = supabase.channel('admin-subscriptions-realtime');

    const handleSubscriptionChange = async (payload: any) => {
      console.debug('[AdminSubscriptionsNew] Realtime subscription change:', payload);
      const { eventType, new: newRow, old: oldRow } = payload;

      if (eventType === 'INSERT' && newRow) {
        const profile = newRow.user_id ? await fetchProfile(newRow.user_id) : null;
        const row = mapSubscriptionRow(newRow, profile);
        if (isMountedRef.current) {
          setRows((prev) => [row, ...prev]);
          highlightRow(row.id);
          toast.success('Nueva suscripción recibida');
        }
        return;
      }

      if (eventType === 'UPDATE' && newRow) {
        const profile = newRow.user_id ? await fetchProfile(newRow.user_id) : null;
        const row = mapSubscriptionRow(newRow, profile);
        if (isMountedRef.current) {
          setRows((prev) => {
            const hasExisting = prev.some((item) => item.id === row.id);
            if (hasExisting) {
              return prev.map((item) => (item.id === row.id ? row : item));
            }
            return [row, ...prev];
          });
          highlightRow(row.id);
          toast.success('Suscripción actualizada en tiempo real');
        }
        return;
      }

      if (eventType === 'DELETE' && oldRow) {
        if (isMountedRef.current) {
          setRows((prev) => prev.filter((item) => item.id !== oldRow.id));
          toast.success('Suscripción eliminada');
        }
        return;
      }

      // Fallback: recargar si no sabemos exactamente qué pasó.
      if (isMountedRef.current) {
        fetchAll();
      }
    };

    const handleProfileChange = async (payload: any) => {
      console.debug('[AdminSubscriptionsNew] Realtime profile change:', payload);
      const profile = payload.new;
      if (!profile?.user_id) return;
      profileCacheRef.current.set(profile.user_id, {
        display_name: profile.display_name,
        email: profile.email,
        phone: profile.phone,
        profile_phone: profile.profile_phone,
      });

      if (!isMountedRef.current) return;
      setRows((prev) => {
        const updatedIds: string[] = [];
        const next = prev.map((item) => {
          if (item.user_id !== profile.user_id) return item;
          updatedIds.push(item.id);
          return {
            ...item,
            phone: profile.phone ?? profile.profile_phone ?? item.phone,
            profile_phone: profile.profile_phone ?? profile.phone ?? item.profile_phone,
            client_label: getProfileLabel(profile, item),
          };
        });

        updatedIds.forEach(highlightRow);
        return next;
      });

      toast.success('Datos de contacto actualizados');
    };

    const handlePaymentHistoryChange = (payload: any) => {
      console.debug('[AdminSubscriptionsNew] Realtime payment_history change:', payload);
      if (isMountedRef.current) {
        fetchAll();
        toast.info('Actividad de pago registrada, tabla actualizada.');
      }
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, handleProfileChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_history' }, handlePaymentHistoryChange)
      .subscribe();

    return () => {
      Object.values(highlightTimerRef.current).forEach(clearTimeout);
      supabase.removeChannel(channel);
    };
  }, []);

  const pendingCount = useMemo(
    () => rows.filter((r) => r.status === 'pending_approval' || r.status === 'procesando_credenciales').length,
    [rows]
  );

  const activeSubscriptionsCount = useMemo(
    () => rows.filter((r) => r.status === 'active' || r.status === 'confirmed').length,
    [rows]
  );

  const dueSoonCount = useMemo(() => {
    return rows.filter((r) => {
      if (r.status !== 'active' && r.status !== 'confirmed') return false;
      if (!r.next_renewal) return false;
      const days = getDaysUntilExpiry(r.next_renewal);
      return days !== null && days <= 7;
    }).length;
  }, [rows]);

  const expiredCount = useMemo(
    () => rows.filter((r) => r.status === 'expired').length,
    [rows]
  );

  const cancelledCount = useMemo(
    () => rows.filter((r) => r.status === 'cancelled').length,
    [rows]
  );

  const uniqueServicesCount = useMemo(
    () => new Set(rows.map((r) => r.service_name)).size,
    [rows]
  );

  const statusBadgeClasses = (status?: string | null) => {
    if (status === 'pending_approval' || status === 'procesando_credenciales') {
      return 'bg-amber-500/15 border border-amber-500/30 text-amber-200';
    }
    if (status === 'expired') {
      return 'bg-destructive/15 border border-destructive/30 text-destructive';
    }
    return 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200';
  };

  const formatDate = (value?: string | null) => {
    if (!value) return 'N/A';
    return new Date(value).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' });
  };

  const getInitials = (label: string) => {
    const words = label.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'US';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  };

  const isActiveSubscription = (status?: string | null) => {
    return status === 'active' || status === 'confirmed';
  };

  const { isAdmin } = useAuth();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rowsWithProfit;
    if (filter === 'pending') {
      list = list.filter((r) => r.status === 'pending_approval' || r.status === 'procesando_credenciales');
      if (pendingRenewalScope === 'renewals') {
        list = list.filter((r) => {
          const serviceName = (r.service_name || '').toLowerCase();
          return serviceName.includes('renovación') || serviceName.includes('renovacion');
        });
      }
    }
    if (filter === 'dueSoon') {
      list = list.filter((r) => {
        if (r.status === 'expired' || r.status === 'cancelled') return false;
        if (!r.next_renewal) return false;
        const days = getDaysUntilExpiry(r.next_renewal);
        return days !== null && days <= 7;
      });
    }
    if (filter === 'expired') {
      list = list.filter((r) => r.status === 'expired');
    }
    if (filter === 'cancelled') {
      list = list.filter((r) => r.status === 'cancelled');
    }
    if (q) {
      list = list.filter((r) => {
        const email = r.profile_email || '';
        return (
          r.client_label.toLowerCase().includes(q) ||
          email.toLowerCase().includes(q) ||
          r.service_name.toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [rows, search, filter]);

  const groupedUsers = useMemo(() => {
    const groups = new Map<string, Omit<UserGroup, 'subscriptions' | 'activeSubscriptionCount' | 'anyExpiringSoon' | 'initials'>>();

    filtered.forEach((row) => {
      const existing = groups.get(row.user_id);
      const displayName = row.profile_display_name || row.client_label;
      const email = row.profile_email ?? null;
      if (!existing) {
        groups.set(row.user_id, {
          user_id: row.user_id,
          display_name: displayName,
          email,
        });
      }
    });

    return Array.from(groups.values()).map((group) => {
      const subscriptions = filtered
        .filter((row) => row.user_id === group.user_id)
        .sort((a, b) => (a.service_name || '').localeCompare(b.service_name || ''));
      const activeSubscriptionCount = subscriptions.filter((sub) => isActiveSubscription(sub.status)).length;
      const anyExpiringSoon = subscriptions.some((sub) => {
        if (!sub.next_renewal) return false;
        const days = getDaysUntilExpiry(sub.next_renewal);
        return days !== null && days <= 5;
      });
      return {
        ...group,
        subscriptions,
        activeSubscriptionCount,
        anyExpiringSoon,
        initials: getInitials(group.display_name),
      };
    }).sort((a, b) => a.display_name.localeCompare(b.display_name));
  }, [filtered]);

  const toggleUserExpanded = (userId: string) => {
    setExpandedUsers((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const expandAllUsers = () => {
    const expanded: Record<string, boolean> = {};
    groupedUsers.forEach((group) => {
      expanded[group.user_id] = true;
    });
    setExpandedUsers(expanded);
  };

  const collapseAllUsers = () => {
    setExpandedUsers({});
  };

  const handleEditSubscription = (sub: ServiceRowData) => {
    setEditingSubscription(sub);
  };

  const handleDeleteSubscription = async (subId: string) => {
    if (!window.confirm('¿Eliminar esta suscripción? Esta acción no se puede deshacer.')) return;

    try {
      const { error } = await supabase.from('subscriptions').delete().eq('id', subId);
      if (error) throw error;

      setRows((prev) => prev.filter((row) => row.id !== subId));
      toast.success('✅ Suscripción eliminada');
    } catch (err: any) {
      console.error('[AdminSubscriptionsNew] delete subscription error:', err);
      toast.error(err?.message || 'Error eliminando suscripción');
    }
  };

  const handleApprovePayment = async (subId: string) => {
    // Guard contra doble click: si ya se está aprobando este id, ignorar.
    if (approvingSubIds.has(subId)) return;
    setApprovingSubIds((prev) => {
      const next = new Set(prev);
      next.add(subId);
      return next;
    });
    try {
      const result = await approvePayment(subId);
      if (result?.error) {
        const errorMsg = typeof result.error === 'string' ? result.error : (result.error as any)?.message || 'Error aprobando pago';
        throw new Error(errorMsg);
      }
      toast.success('Pago aprobado correctamente');
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || 'Error aprobando pago');
    } finally {
      setApprovingSubIds((prev) => {
        const next = new Set(prev);
        next.delete(subId);
        return next;
      });
    }
  };

  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      await exportSubscriptionsToExcel(
        filtered.map((row) => ({
          id: row.id,
          client_label: row.client_label || 'Cliente sin nombre',
          user_id: row.user_id,
          service_name: row.service_name,
          credential_email: row.credential_email,
          credential_password: row.credential_password,
          profile_name: row.profile_name || row.client_label || null,
          next_renewal: row.next_renewal || null,
          created_at: row.last_renewal || null,
          status: row.status,
          price: 0,
        })),
        `suscripciones-streaming-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success('Reporte exportado a Excel');
    } catch (error) {
      console.error('[AdminSubscriptionsNew] export error:', error);
      toast.error('No se pudo exportar el reporte a Excel');
    } finally {
      setExportingExcel(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5 md:space-y-6">
      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground mb-2">Admin</p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Gestión de suscripciones</h1>
          {fetchError ? (
            <div className="mt-3 rounded-3xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              <strong>Error:</strong> {fetchError}
            </div>
          ) : null}
          <p className="text-xs sm:text-sm text-slate-400 mt-2">
            Sincronización automática de ventas + Creación manual + Semáforo de vencimiento
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type='button'
            onClick={handleSyncOrders}
            disabled={syncing}
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
            title="Sincronizar órdenes completadas con suscripciones"
          >
            {syncing ? (
              <Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin" />
            ) : (
              <Zap className="w-3.5 sm:w-4 h-3.5 sm:h-4" />
            )}
            {syncing ? 'Sincronizando...' : 'Sincronizar Órdenes'}
          </button>
          <button
            type='button'
            onClick={handleExportExcel}
            disabled={exportingExcel || filtered.length === 0}
            className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition"
            title="Exportar el listado actual a Excel"
          >
            {exportingExcel ? <Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin" /> : <Download className="w-3.5 sm:w-4 h-3.5 sm:h-4" />}
            {exportingExcel ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Suscripciones totales</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{activeSubscriptionsCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Pendientes</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{pendingCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Vencen en 7 días</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{dueSoonCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Servicios distintos</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{uniqueServicesCount}</p>
        </div>
      </div>

      <div className="relative w-full md:max-w-md">
        <Search className="absolute left-3 sm:left-4 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cliente o servicio..."
          className="w-full rounded-3xl border border-border bg-secondary/70 py-2 sm:py-3 pl-10 sm:pl-12 pr-3 sm:pr-4 text-xs sm:text-sm text-white outline-none focus:border-primary transition"
        />
      </div>

      <div className="flex justify-end mb-2">
        <button
          type="button"
          onClick={() => setShowManualModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-semibold transition"
        >
          <span>+ Nueva suscripción manual</span>
        </button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2 overflow-x-auto pb-2 md:pb-0">
          <button
            type="button"
            onClick={expandAllUsers}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Expandir todo
          </button>
          <button
            type="button"
            onClick={collapseAllUsers}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Contraer todo
          </button>
        </div>
        <div className="flex flex-col gap-3 sm:gap-2 sm:flex-row sm:items-center">
          {filter === 'pending' && (
            <div className="inline-flex rounded-3xl border border-white/10 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setPendingRenewalScope('all')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'all'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Todos los pendientes
              </button>
              <button
                type="button"
                onClick={() => setPendingRenewalScope('renewals')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'renewals'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Solo renovaciones
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 sm:gap-2 overflow-x-auto pb-2 md:pb-0">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.3)]'
                  : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              Todas ({rows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('dueSoon')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'dueSoon'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                  : 'bg-amber-500/10 border border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
              }`}
            >
              Vence pronto ({dueSoonCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center gap-1.5 sm:gap-2 flex-shrink-0 whitespace-nowrap ${
                filter === 'pending'
                  ? 'bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                  : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              Confirmaciones Pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('expired')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'expired'
                  ? 'bg-gray-600 text-white shadow-[0_0_20px_rgba(75,85,99,0.35)]'
                  : 'bg-gray-500/10 border border-gray-500/30 text-gray-300 hover:bg-gray-500/20'
              }`}
            >
              Expirados ({expiredCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('cancelled')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'cancelled'
                  ? 'bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.35)]'
                  : 'bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20'
              }`}
            >
              Cancelados ({cancelledCount})
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {groupedUsers.map((group) => (
          <UserSubscriptionGroupComponent
            key={group.user_id}
            group={group}
            isOpen={Boolean(expandedUsers[group.user_id])}
            onToggleExpand={toggleUserExpanded}
            statusBadgeClasses={statusBadgeClasses}
            formatDate={formatDate}
            openReceiptModal={openReceiptModal}
            onEditSubscription={handleEditSubscription}
            onDeleteSubscription={handleDeleteSubscription}
            onApprovePayment={handleApprovePayment}
            isAdmin={isAdmin}
            approvingSubIds={approvingSubIds}
          />
        ))}
        {groupedUsers.length === 0 && (
          <div className="text-center py-6 sm:py-8 text-xs sm:text-sm text-muted-foreground rounded-2xl border border-white/10 bg-black/40">
            No se encontraron suscripciones.
          </div>
        )}
      </div>

      {/* Modal de Nueva Suscripción Manual */}
      <ManualSubscriptionModal
        isOpen={showManualModal}
        onClose={() => setShowManualModal(false)}
        onSuccess={() => {
          setShowManualModal(false);
          fetchAll();
        }}
        services={services}
      />

      <EditSubscriptionModal
        isOpen={editingSubscription !== null}
        subscription={editingSubscription}
        onClose={() => setEditingSubscription(null)}
        onSuccess={() => {
          setEditingSubscription(null);
          fetchAll();
        }}
      />

      {receiptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={closeReceiptModal} />
          <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#030712] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-white">Previsualizar comprobante</p>
                <p className="text-xs text-slate-400">{receiptOwnerLabel || 'Comprobante de pago'}</p>
              </div>
              <button
                type="button"
                onClick={closeReceiptModal}
                className="rounded-full p-2 text-slate-300 hover:bg-white/10 transition"
                aria-label="Cerrar previsualización"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="min-h-[260px] max-h-[calc(100vh-10rem)] overflow-auto p-5">
              {receiptModalLoading ? (
                <div className="flex min-h-[240px] items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                </div>
              ) : receiptModalError ? (
                <div className="rounded-3xl border border-destructive/20 bg-destructive/10 p-6 text-center text-sm text-destructive">
                  {receiptModalError}
                </div>
              ) : selectedReceiptUrl ? (
                <div className="space-y-4">
                  <ReceiptImageViewer
                    receiptUrl={selectedReceiptUrl}
                    altText="Comprobante de pago"
                    className="w-full h-auto max-h-[70vh] object-contain"
                  />
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleDeleteReceipt}
                      disabled={deletingReceipt}
                      className="w-full rounded-xl px-4 py-3 bg-destructive/10 border border-destructive/30 text-destructive text-sm font-semibold hover:bg-destructive/20 transition disabled:opacity-50"
                    >
                      {deletingReceipt ? 'Eliminando...' : '🗑️ Eliminar comprobante'}
                    </button>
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
                </div>
              ) : (
                <div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-300">
                  No se encontró ningún comprobante para esta suscripción.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';

type OrderRow = {
  id: string;
  user_id: string;
  customer_email: string;
  product_name: string;
  total: number;
  notes?: string | null;
  status: string;
  created_at: string;
};

type SubscriptionRow = {
  id: string;
  service_id: string | null;
  service_name: string | null;
  next_renewal: string | null;
  duration_days: number | null;
  status: string;
};

type ServiceInfoRow = {
  plan_type: string | null;
};

type CatalogServiceRow = {
  id: string | null;
  plan_type: string | null;
};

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

export function useOrderSync(onSyncComplete: () => void) {
  const [syncing, setSyncing] = useState(false);

  const handleSyncOrders = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase
        .from<OrderRow>('orders')
        .select('id, user_id, customer_email, product_name, total, notes, status, created_at' as const)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      const orders = data ?? [];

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
            const serviceId = current.service_id ?? null;
            const serviceName = current.service_name ?? '';

            let planType: string | null = null;
            if (serviceId) {
              const { data: serviceInfo } = await supabase
                .from<ServiceInfoRow>('services')
                .select('plan_type')
                .eq('id', serviceId)
                .maybeSingle();
              planType = serviceInfo?.plan_type ?? null;
            }
            if (!planType && serviceName) {
              const { data: serviceInfo } = await supabase
                .from<ServiceInfoRow>('services')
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

            const updateData: Record<string, unknown> = {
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
              .from<CatalogServiceRow>('services')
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
        } catch (orderErr: unknown) {
          failed++;
          const errorMessage = orderErr instanceof Error ? orderErr.message : String(orderErr);
          console.warn('[useOrderSync] Sync failed for order:', order.id, errorMessage);
        }
      }

      toast.success(`✅ Sincronización completada: ${synced} órdenes procesadas${failed > 0 ? `, ${failed} fallidas` : ''}`);
      onSyncComplete();
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error('[useOrderSync] Sync error:', err);
      toast.error(errorMessage || 'Error sincronizando órdenes');
    } finally {
      setSyncing(false);
    }
  };

  return { syncing, handleSyncOrders };
}

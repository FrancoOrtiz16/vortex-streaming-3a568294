import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { toast } from 'sonner';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';

type OrderRow = Database['public']['Tables']['orders']['Row'];
type SubscriptionRow = Database['public']['Tables']['subscriptions']['Row'];
type ServiceInfoRow = Database['public']['Tables']['services']['Row'];
type CatalogServiceRow = Database['public']['Tables']['services']['Row'];

const parseDurationDaysFromProductName = (productName: string): number => {
  const durationMatch = productName.match(/(\d{1,3})\s*(?:dí?as|days|d)\b/i);
  if (durationMatch) {
    const parsed = Number(durationMatch[1]);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return 30;
};

/**
 * Seguridad: el precio de revendedor NUNCA se toma del campo libre `orders.notes`
 * (cualquier usuario autenticado puede escribir ahí). Se valida contra el rol real
 * del usuario y la tabla `reseller_prices`.
 */
const resolveResellerPrice = async (
  userId: string,
  serviceId: string | null,
): Promise<number | null> => {
  if (!userId || !serviceId) return null;

  const { data: roleRow, error: roleError } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .eq('role', 'reseller')
    .maybeSingle();

  if (roleError || !roleRow) return null;

  const { data: priceRow, error: priceError } = await supabase
    .from('reseller_prices')
    .select('custom_price')
    .eq('reseller_id', userId)
    .eq('service_id', serviceId)
    .maybeSingle();

  if (priceError || !priceRow) return null;

  const parsed = Number((priceRow as { custom_price: number | null }).custom_price);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export function useOrderSync(onSyncComplete: () => void) {
  const [syncing, setSyncing] = useState(false);

  const handleSyncOrders = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, user_id, customer_email, product_name, total, notes, status, created_at')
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

          if (existingSubscriptions && existingSubscriptions.length > 0) {
            const [current] = existingSubscriptions;
            const baseDate = current.next_renewal ? new Date(current.next_renewal) : null;
            const effectiveBase = Number.isNaN(baseDate?.getTime() ?? NaN) ? null : baseDate;
            const serviceId = current.service_id ?? null;
            const serviceName = current.service_name ?? '';

            let planType: string | null = null;
            if (serviceId) {
              const { data: serviceInfo } = await supabase
                .from('services')
                .select('plan_type')
                .eq('id', serviceId)
                .maybeSingle();
              const typedServiceInfo = serviceInfo as ServiceInfoRow | null;
              planType = typedServiceInfo?.plan_type ?? null;
            }
            if (!planType && serviceName) {
              const { data: serviceInfo } = await supabase
                .from('services')
                .select('plan_type')
                .ilike('name', serviceName)
                .maybeSingle();
              const typedServiceInfo = serviceInfo as ServiceInfoRow | null;
              planType = typedServiceInfo?.plan_type ?? null;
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
            const resellerPrice = await resolveResellerPrice(resolvedUserId, serviceId);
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
            const typedCatalogService = catalogService as CatalogServiceRow | null;
            const planType = typedCatalogService?.plan_type ? String(typedCatalogService.plan_type).trim() : '';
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
                service_id: typedCatalogService?.id ?? null,
                service_name: cleanServiceName,
                status: 'active',
                duration_days: durationDays,
                last_renewal: now.toISOString(),
                next_renewal: calculateNextRenewal({
                  isFirstApproval: true,
                  currentExpiry: null,
                  durationDays,
                }).toISOString(),
                custom_price: await resolveResellerPrice(
                  resolvedUserId,
                  typedCatalogService?.id ?? null,
                ),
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
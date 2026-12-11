import { toast } from 'sonner';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * En una superficie de preview de Lovable (ver isLovablePreviewEnvironment
 * en src/lib/lovablePreview.ts), la app usa la MISMA base de datos que
 * producción — no existe un proyecto de Supabase separado para preview
 * (client.ts hardcodea un único proyecto porque las env vars de Lovable no
 * se inyectan de forma confiable en el build publicado). Sin este guard,
 * cualquier prueba en preview (una compra, aprobar un pago, editar algo
 * desde el admin) queda escrita como un dato real en producción.
 *
 * Este wrapper intercepta el cliente de Supabase completo y bloquea, antes
 * de que salga cualquier request de red, todo lo que escribe: insert/
 * update/upsert/delete de tablas, RPCs que no estén explícitamente
 * marcadas como de solo lectura, subir/borrar/mover archivos de Storage, e
 * invocaciones de Edge Functions (todas tienen efectos reales — mandar un
 * push, crear un pago de Binance, etc.). `auth.*` y las suscripciones de
 * `postgres_changes` (son lecturas en vivo, no escrituras) quedan intactas
 * para que el resto de la app siga siendo usable en preview.
 */

const READ_ONLY_RPCS = new Set([
  'find_subscription_by_code',
  'get_active_profile_buyer_breakdown_by_email',
  'get_active_profile_counts_by_email',
  'get_active_profile_revenue_by_email',
  'get_combo_items_credentials',
  'get_combo_items_credentials_batch',
  'get_combo_stock',
  'get_combo_stock_breakdown',
  'get_latest_credential_change',
  'get_pending_credential_changes',
  'get_provider_accounts_decrypted',
  'get_provider_stock',
  'get_public_reviews',
  'get_public_stock',
  'get_immediate_delivery_services',
  'admin_provider_profiles',
  'admin_stock_costs',
  'admin_automatic_stock_counts',
  'admin_automatic_delivery_margins',
  'admin_combo_subscription_costs',
  'admin_latest_streaming_margins',
  'admin_pending_automatic_deliveries',
  'admin_recent_binance_transfer_deliveries',
  'admin_review_combo_margin',
  'admin_support_activity',
  'admin_support_members',
  'support_my_sections',
  'support_workspace',
  'support_section_rows',
  'support_receipt_details',
  'support_customers',
  'support_subscription_access',
  'support_subscription_queue',
  'support_subscription_dashboard',
  'subscription_recent_approvals',
  'support_subscription_reminder',
  'my_recent_binance_transfer_deliveries',
  'get_public_store_stats',
  'get_reseller_demo_prices',
  'get_subscription_credentials',
  'get_subscriptions_credentials_batch',
  'has_role',
  'is_maintenance_mode',
  'preview_promo_code',
]);

const MUTATING_QUERY_METHODS = new Set(['insert', 'update', 'upsert', 'delete']);
const MUTATING_STORAGE_METHODS = new Set([
  'upload',
  'update',
  'remove',
  'move',
  'copy',
  'uploadToSignedUrl',
  'createSignedUploadUrl',
  'emptyBucket',
]);

let lastWarnAt = 0;
function notifyBlocked(description: string) {
  console.warn(`[Preview] Escritura bloqueada: ${description}`);
  // Un solo checkout puede disparar varias escrituras en cadena (crear
  // varias suscripciones, payment_history, etc.) — evita apilar un toast
  // por cada una.
  const now = Date.now();
  if (now - lastWarnAt < 1500) return;
  lastWarnAt = now;
  toast.error('Estás en la vista previa: los cambios no se guardan ni afectan producción.', {
    id: 'preview-write-blocked',
  });
}

function blockedResult(description: string) {
  notifyBlocked(description);
  return {
    data: null,
    error: {
      message: `[Preview] Bloqueado: ${description}. Este es un entorno de preview, no se permiten escrituras reales.`,
      code: 'PREVIEW_WRITE_BLOCKED',
      details: null,
      hint: null,
    },
    count: null,
    status: 403,
    statusText: 'Preview - write blocked',
  };
}

/** Envuelve el resultado encadenable de insert/update/upsert/delete (o de
 * un método mutante de storage) para que, sin importar cuántos filtros más
 * se encadenen (.eq(), .select(), .single()...), la resolución final
 * (el `.then` que dispara el fetch real) quede interceptada. */
function wrapMutatingChain<T extends object>(builder: T, description: string): T {
  return new Proxy(builder, {
    get(target, prop, receiver) {
      if (prop === 'then') {
        return (resolve?: (value: unknown) => unknown) => {
          const result = blockedResult(description);
          return Promise.resolve(resolve ? resolve(result) : result);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          const result = value.apply(target, args);
          return result && typeof result === 'object' ? wrapMutatingChain(result as object, description) : result;
        };
      }
      return value;
    },
  }) as T;
}

function wrapQueryBuilder(queryBuilder: unknown, table: string) {
  return new Proxy(queryBuilder as object, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && MUTATING_QUERY_METHODS.has(prop)) {
        return (...args: unknown[]) => {
          const result = (target as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
          return wrapMutatingChain(result as object, `${prop} en "${table}"`);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function wrapStorageBucket(bucket: unknown, bucketName: string) {
  return new Proxy(bucket as object, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && MUTATING_STORAGE_METHODS.has(prop)) {
        return (..._args: unknown[]) => Promise.resolve(blockedResult(`storage.${prop} en bucket "${bucketName}"`));
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function wrapStorage(storage: unknown) {
  return new Proxy(storage as object, {
    get(target, prop, receiver) {
      if (prop === 'from') {
        return (bucketName: string) => wrapStorageBucket((target as { from: (b: string) => unknown }).from(bucketName), bucketName);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

export function wrapSupabaseClientForPreview<T extends SupabaseClient>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === 'from') {
        return (table: string) => wrapQueryBuilder((target.from as (t: string) => unknown)(table), String(table));
      }
      if (prop === 'rpc') {
        return (fn: string, ...rest: unknown[]) => {
          if (READ_ONLY_RPCS.has(fn)) {
            return (target.rpc as (...a: unknown[]) => unknown)(fn, ...rest);
          }
          return Promise.resolve(blockedResult(`rpc "${fn}"`));
        };
      }
      if (prop === 'storage') {
        return wrapStorage(target.storage);
      }
      if (prop === 'functions') {
        const fns = target.functions;
        return new Proxy(fns, {
          get(fnsTarget, fnsProp, fnsReceiver) {
            if (fnsProp === 'invoke') {
              return (name: string) => Promise.resolve(blockedResult(`edge function "${name}"`));
            }
            return Reflect.get(fnsTarget, fnsProp, fnsReceiver);
          },
        });
      }
      // auth.* y channel()/realtime quedan intactos: son login/sesión y
      // lecturas en vivo, no escrituras a datos de negocio.
      return Reflect.get(target, prop, receiver);
    },
  }) as T;
}

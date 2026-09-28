// Borra del bucket `receipts` los comprobantes que ya no hace falta guardar,
// para no acumular espacio. La regla de QUÉ se puede borrar vive en la base
// (public.receipts_cleanup_candidates, ver
// supabase/migrations/20260928020000_receipts_retention_cleanup.sql): más de
// 30 días subido y sin ser el comprobante vigente de una suscripción activa
// ni de un pago/pedido todavía pendiente de revisar.
//
// Esta función existe solo porque Supabase no permite borrar archivos de
// Storage con un DELETE directo sobre storage.objects — hay que pasar por la
// API de Storage. La dispara pg_cron una vez por día (job `cleanup-receipts`).
//
// Acceso: solo con el mismo secreto compartido que usan los triggers para
// send-admin-push (app_settings.push_trigger_secret o PUSH_TRIGGER_SECRET).
// `?dry_run=1` devuelve lo que se borraría sin borrar nada.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders } from '../_shared/cors.ts';

declare const Deno: any;

const BUCKET = 'receipts';
const RETENTION_DAYS = 30;
const BATCH_SIZE = 500;
// Tope por corrida para no pasarse del tiempo máximo de la Edge Function;
// lo que quede se borra en la corrida del día siguiente.
const MAX_BATCHES = 20;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

async function isAuthorized(req: Request): Promise<boolean> {
  const providedSecret = req.headers.get('x-push-trigger-secret');
  if (!providedSecret) return false;
  const { data: secretRow } = await admin
    .from('app_settings')
    .select('value')
    .eq('key', 'push_trigger_secret')
    .maybeSingle();
  const accepted = [Deno.env.get('PUSH_TRIGGER_SECRET'), secretRow?.value].filter(Boolean) as string[];
  return accepted.includes(providedSecret);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    if (!(await isAuthorized(req))) return json({ error: 'No autorizado' }, 401);

    const dryRun = new URL(req.url).searchParams.get('dry_run') === '1';

    if (dryRun) {
      const { data, error } = await admin.rpc('receipts_cleanup_candidates', {
        p_retention_days: RETENTION_DAYS,
        p_limit: 1000,
      });
      if (error) throw error;
      return json({ dry_run: true, would_delete: (data ?? []).length, files: data ?? [] });
    }

    let deletedFiles = 0;
    let clearedReferences = 0;

    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const { data: candidates, error: candidatesError } = await admin.rpc('receipts_cleanup_candidates', {
        p_retention_days: RETENTION_DAYS,
        p_limit: BATCH_SIZE,
      });
      if (candidatesError) throw candidatesError;

      const names = ((candidates ?? []) as Array<{ name: string }>).map((c) => c.name);
      if (names.length === 0) break;

      const { data: removed, error: removeError } = await admin.storage.from(BUCKET).remove(names);
      if (removeError) throw removeError;

      const removedNames = (removed ?? []).map((obj: { name: string }) => obj.name);
      // Si Storage no borró ninguno, cortar: si no, la próxima vuelta traería
      // los mismos candidatos y el loop giraría en falso hasta MAX_BATCHES.
      if (removedNames.length === 0) break;
      deletedFiles += removedNames.length;

      // Deja en NULL los receipt_url que apuntaban a esos archivos, para que
      // el panel muestre "sin comprobante" en vez de una imagen rota.
      const { data: cleared, error: clearError } = await admin.rpc('receipts_cleanup_clear_references', {
        p_names: removedNames,
      });
      if (clearError) {
        console.warn('[cleanup-receipts] Error limpiando referencias:', clearError);
      } else {
        clearedReferences += Number(cleared) || 0;
      }

      if (names.length < BATCH_SIZE) break;
    }

    console.log(`[cleanup-receipts] ${deletedFiles} archivos borrados, ${clearedReferences} referencias limpiadas`);
    return json({ deleted_files: deletedFiles, cleared_references: clearedReferences });
  } catch (err: any) {
    console.error('[cleanup-receipts] Error:', err);
    return json({ error: err?.message || 'Error limpiando comprobantes' }, 500);
  }
});

import { useEffect, useState, useCallback } from 'react';
import { Star, Check, Trash2, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { FilterChip } from './FilterChip';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

interface PendingReview {
  id: string;
  user_id: string | null;
  service_id: string | null;
  rating: number;
  comment: string | null;
  is_approved: boolean;
  created_at: string;
  reviewer_display_name: string | null;
  service_name_snapshot: string | null;
  client_label?: string;
  service_name?: string;
}

export function ReviewsModerationSection() {
  const [reviews, setReviews] = useState<PendingReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'all'>('pending');

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    try {
      const { data: reviewsData, error: reviewsError } = await supabase
        .from('service_reviews' as any)
        .select('id, user_id, service_id, rating, comment, is_approved, created_at, reviewer_display_name, service_name_snapshot')
        .order('created_at', { ascending: false });

      if (reviewsError) throw reviewsError;

      const rows = (reviewsData as any[]) || [];
      const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(Boolean)));
      const serviceIds = Array.from(new Set(rows.map((r) => r.service_id).filter(Boolean)));

      const [profilesRes, servicesRes] = await Promise.all([
        userIds.length > 0
          ? supabase.from('profiles').select('user_id, display_name, email').in('user_id', userIds)
          : Promise.resolve({ data: [] as any[] }),
        serviceIds.length > 0
          ? supabase.from('services').select('id, name').in('id', serviceIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const profileMap = new Map((profilesRes.data || []).map((p: any) => [p.user_id, p]));
      const serviceMap = new Map((servicesRes.data || []).map((s: any) => [s.id, s.name]));

      // Se prioriza el dato en vivo (perfil/servicio actuales); si la cuenta o el
      // servicio ya no existen (eliminados), se usa el respaldo permanente
      // guardado en la propia reseña al momento de publicarse.
      const enriched = rows.map((r) => ({
        ...r,
        client_label:
          profileMap.get(r.user_id)?.display_name ||
          profileMap.get(r.user_id)?.email ||
          r.reviewer_display_name ||
          'Cliente',
        service_name: serviceMap.get(r.service_id) || r.service_name_snapshot || 'Servicio',
      }));

      setReviews(enriched);
    } catch (err: any) {
      console.error('[ReviewsModerationSection] fetchReviews error:', err);
      toast.error('Error cargando reseñas');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  useRealtimeRefresh('admin-reviews', ['service_reviews'], () => {
    void fetchReviews();
  });

  const handleApprove = async (id: string) => {
    setProcessingId(id);
    try {
      const { error } = await supabase
        .from('service_reviews' as any)
        .update({ is_approved: true })
        .eq('id', id);
      if (error) throw error;
      toast.success('Reseña aprobada');
      fetchReviews();
    } catch (err: any) {
      toast.error(err?.message || 'Error aprobando reseña');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (id: string) => {
    setProcessingId(id);
    try {
      const { error } = await supabase
        .from('service_reviews' as any)
        .delete()
        .eq('id', id);
      if (error) throw error;
      toast.success('Reseña eliminada');
      fetchReviews();
    } catch (err: any) {
      toast.error(err?.message || 'Error eliminando reseña');
    } finally {
      setProcessingId(null);
    }
  };

  const filteredReviews = reviews.filter((r) => {
    if (filter === 'pending') return !r.is_approved;
    if (filter === 'approved') return r.is_approved;
    return true;
  });

  const pendingCount = reviews.filter((r) => !r.is_approved).length;
  const approvedCount = reviews.filter((r) => r.is_approved).length;

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display font-bold text-xl">Moderación de Comentarios</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {pendingCount} reseña{pendingCount === 1 ? '' : 's'} pendiente{pendingCount === 1 ? '' : 's'} de aprobación
          </p>
        </div>
      </div>

      <div className="flex gap-2">
        <FilterChip active={filter === 'pending'} onClick={() => setFilter('pending')}>
          Pendientes ({pendingCount})
        </FilterChip>
        <FilterChip active={filter === 'approved'} onClick={() => setFilter('approved')}>
          Aprobadas ({approvedCount})
        </FilterChip>
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
          Todas ({reviews.length})
        </FilterChip>
      </div>

      {filteredReviews.length === 0 ? (
        <div className="admin-card text-center text-sm text-muted-foreground">
          No hay reseñas en esta categoría.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReviews.map((review) => (
            <div key={review.id} className="admin-card">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-start gap-2">
                  {!review.is_approved && (
                    <span
                      className="mt-1.5 w-2 h-2 rounded-full bg-[var(--admin-amber)] shrink-0"
                      aria-label="Nueva reseña pendiente"
                      title="Nueva"
                    />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-foreground">{review.client_label}</p>
                    <p className="text-xs text-muted-foreground">{review.service_name} · {new Date(review.created_at).toLocaleDateString()}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`w-4 h-4 ${i < review.rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/30'}`}
                    />
                  ))}
                </div>
              </div>
              {review.comment && (
                <p className="text-sm text-foreground mb-3">{review.comment}</p>
              )}
              <div className="flex items-center gap-2">
                <span className={`status-chip ${review.is_approved ? 'success' : 'warning'}`}>
                  {review.is_approved ? 'Aprobada' : 'Nuevo'}
                </span>
                {!review.is_approved && (
                  <button
                    type="button"
                    onClick={() => handleApprove(review.id)}
                    disabled={processingId === review.id}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition disabled:opacity-50"
                  >
                    <Check className="w-3 h-3" />
                    Aprobar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleReject(review.id)}
                  disabled={processingId === review.id}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-destructive/10 text-destructive hover:bg-destructive/20 transition disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" />
                  Eliminar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

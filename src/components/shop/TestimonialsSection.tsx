import { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Star, MessageSquarePlus, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';

interface PublicReview {
  id: string;
  display_name: string;
  rating: number;
  comment: string | null;
  created_at: string;
  service_name: string | null;
}

interface EligibleService {
  service_id: string;
  service_name: string;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function TestimonialsSection() {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [eligibleServices, setEligibleServices] = useState<EligibleService[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchPublicReviews = useCallback(async () => {
    setLoadingReviews(true);
    try {
      const { data, error } = await supabase.rpc('get_public_reviews' as any);
      if (error) throw error;
      setReviews((data as PublicReview[]) || []);
    } catch (err: any) {
      console.error('[TestimonialsSection] fetchPublicReviews error:', err);
    } finally {
      setLoadingReviews(false);
    }
  }, []);

  const fetchEligibleServices = useCallback(async () => {
    if (!user?.id) {
      setEligibleServices([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('service_id, service_name')
        .eq('user_id', user.id)
        .not('service_id', 'is', null);

      if (error) throw error;

      const seen = new Set<string>();
      const unique: EligibleService[] = [];
      (data || []).forEach((row: any) => {
        if (row.service_id && !seen.has(row.service_id)) {
          seen.add(row.service_id);
          unique.push({ service_id: row.service_id, service_name: row.service_name });
        }
      });
      setEligibleServices(unique);
    } catch (err: any) {
      console.error('[TestimonialsSection] fetchEligibleServices error:', err);
    }
  }, [user?.id]);

  useEffect(() => { fetchPublicReviews(); }, [fetchPublicReviews]);
  useEffect(() => { fetchEligibleServices(); }, [fetchEligibleServices]);

  const handleSubmit = async () => {
    if (!selectedServiceId) {
      toast.error('Selecciona el servicio que deseas calificar');
      return;
    }
    if (rating < 1) {
      toast.error('Selecciona una calificación de 1 a 5 estrellas');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.rpc('submit_service_review' as any, {
        _service_id: selectedServiceId,
        _rating: rating,
        _comment: comment.trim() || null,
      });

      if (error) throw error;

      toast.success('¡Gracias por tu opinión!');
      setFormOpen(false);
      setSelectedServiceId('');
      setRating(0);
      setComment('');
    } catch (err: any) {
      console.error('[TestimonialsSection] handleSubmit error:', err);
      toast.error(err?.message || 'Error enviando tu reseña');
    } finally {
      setSubmitting(false);
    }
  };

  // Rota sola cada 7 s entre las opiniones publicadas.
  const [active, setActive] = useState(0);
  const total = reviews.length;
  useEffect(() => {
    if (total < 2) return;
    const id = setInterval(() => setActive((i) => (i + 1) % total), 7000);
    return () => clearInterval(id);
  }, [total, active]);
  const go = (delta: number) => setActive((i) => (i + delta + total) % total);
  const review = total > 0 ? reviews[active % total] : null;

  // Mientras carga, o si todavía no hay opiniones (y nadie puede dejar una),
  // no ocupa lugar en la portada.
  if (loadingReviews || (!review && !user)) return null;

  return (
    <div
      id="testimonios"
      className="relative flex min-w-0 basis-full flex-col gap-2 rounded-2xl border border-[#283042] bg-[#0f131b]/90 px-4 py-3 sm:basis-[280px] sm:grow"
      aria-label="Opiniones de clientes"
    >
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Opiniones verificadas</span>
        {total > 1 && (
          <div className="ml-auto flex items-center gap-1">
            <button type="button" onClick={() => go(-1)} aria-label="Opinión anterior" className="grid h-6 w-6 place-items-center rounded-full border border-[#283042] text-[#98a1b3] transition hover:text-white">
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Opinión siguiente" className="grid h-6 w-6 place-items-center rounded-full border border-[#283042] text-[#98a1b3] transition hover:text-white">
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {review ? (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={review.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center gap-0.5" aria-label={`${review.rating} de 5`}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  className={`h-3.5 w-3.5 ${i < review.rating ? 'fill-[#e0ae3e] text-[#e0ae3e]' : 'text-slate-600'}`}
                />
              ))}
            </div>
            {review.comment && (
              <p className="line-clamp-2 text-[13px] leading-5 text-[#cdd3df]">“{review.comment}”</p>
            )}
            <div className="flex items-center gap-2">
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-[#283042] bg-[#151a24] text-[10px] font-bold text-[#5aaeff]">
                {getInitials(review.display_name)}
              </div>
              <p className="min-w-0 truncate text-xs text-white">
                <span className="font-semibold">{review.display_name}</span>
                {review.service_name && <span className="text-[#647086]"> · {review.service_name}</span>}
              </p>
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#4ade80]">
                <Check className="h-3.5 w-3.5" />
                Verificado
              </span>
            </div>
          </motion.div>
        </AnimatePresence>
      ) : (
        <p className="text-[13px] text-[#98a1b3]">Aún no hay opiniones publicadas. ¡Sé el primero!</p>
      )}

      {user && (
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-[#5aaeff] transition hover:text-white"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Dejar mi opinión
        </button>
      )}

      <Dialog open={formOpen && !!user} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="flex-row items-start gap-3 space-y-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
              <MessageSquarePlus className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <DialogTitle>Dejar mi opinión</DialogTitle>
              <DialogDescription>Cuéntales a otros clientes cómo te fue.</DialogDescription>
            </div>
          </DialogHeader>
          {eligibleServices.length === 0 ? (
            <p className="rounded-[12px] border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[13px] text-amber-200">
              Solo puedes calificar servicios que hayas contratado. Aún no tienes ninguno registrado.
            </p>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">Servicio a calificar</label>
                <select
                  value={selectedServiceId}
                  onChange={(e) => setSelectedServiceId(e.target.value)}
                  className="h-11 w-full min-w-0 rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15 [&>option]:bg-[#0f131b]"
                >
                  <option value="">Selecciona un servicio...</option>
                  {eligibleServices.map((svc) => (
                    <option key={svc.service_id} value={svc.service_id}>{svc.service_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">Tu calificación</label>
                <div className="flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, i) => {
                    const value = i + 1;
                    const filled = value <= (hoverRating || rating);
                    return (
                      <button
                        key={value}
                        type="button"
                        onMouseEnter={() => setHoverRating(value)}
                        onMouseLeave={() => setHoverRating(0)}
                        onClick={() => setRating(value)}
                        aria-label={`${value} de 5`}
                        className="rounded-[8px] p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
                      >
                        <Star className={`w-7 h-7 transition-colors ${filled ? 'fill-amber-400 text-amber-400' : 'text-[#3a4357]'}`} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]">Comentario (opcional)</label>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  placeholder="Cuéntanos tu experiencia..."
                  className="w-full min-w-0 resize-none rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 py-2.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
                />
              </div>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="h-11 w-full rounded-[12px] bg-[#2563eb] px-4 text-[14px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submitting ? 'Enviando...' : 'Enviar opinión'}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

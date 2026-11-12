import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Star, Loader2, MessageSquarePlus, Quote, Check } from 'lucide-react';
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

const AVATAR_PALETTE = [
  { bg: 'bg-blue-500/20', text: 'text-blue-300', ring: 'ring-blue-500/30' },
  { bg: 'bg-emerald-500/20', text: 'text-emerald-300', ring: 'ring-emerald-500/30' },
  { bg: 'bg-amber-500/20', text: 'text-amber-300', ring: 'ring-amber-500/30' },
  { bg: 'bg-purple-500/20', text: 'text-purple-300', ring: 'ring-purple-500/30' },
  { bg: 'bg-rose-500/20', text: 'text-rose-300', ring: 'ring-rose-500/30' },
  { bg: 'bg-cyan-500/20', text: 'text-cyan-300', ring: 'ring-cyan-500/30' },
];

function getAvatarStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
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

  return (
    <section className="relative bg-transparent py-16">
      <div className="absolute -left-8 top-12 w-96 h-96 rounded-full bg-[rgba(10,120,255,0.08)] blur-[120px] pointer-events-none hidden md:block" />
      <div className="absolute right-28 top-24 w-72 h-72 rounded-full bg-[rgba(88,34,180,0.06)] blur-[100px] pointer-events-none hidden md:block" />
      <div className="mx-auto relative max-w-[1480px] px-4">
        <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff] mb-3">Testimonios reales</p>
            <h2 className="font-display text-3xl md:text-4xl font-bold leading-tight text-white">
              Lo que dicen nuestros clientes
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[#98a1b3]">Opiniones verificadas de clientes con suscripción activa.</p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => setFormOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 self-start rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10"
            >
              <MessageSquarePlus className="w-4 h-4" />
              Dejar mi opinión
            </button>
          )}
        </div>

        {formOpen && user && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="mb-10 rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-6 backdrop-blur-sm"
          >
            {eligibleServices.length === 0 ? (
              <p className="text-sm text-slate-400">
                Solo puedes calificar servicios que hayas contratado. Aún no tienes ninguno registrado.
              </p>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-slate-400 mb-1.5 block">Servicio a calificar</label>
                  <select
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none"
                  >
                    <option value="">Selecciona un servicio...</option>
                    {eligibleServices.map((svc) => (
                      <option key={svc.service_id} value={svc.service_id}>{svc.service_name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-400 mb-1.5 block">Tu calificación</label>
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
                          className="p-0.5 transition-transform hover:scale-110"
                        >
                          <Star className={`w-7 h-7 transition-colors ${filled ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-400 mb-1.5 block">Comentario (opcional)</label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    rows={3}
                    placeholder="Cuéntanos tu experiencia..."
                    className="w-full px-3 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none resize-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
                >
                  {submitting ? 'Enviando...' : 'Enviar opinión'}
                </button>
              </div>
            )}
          </motion.div>
        )}

        {loadingReviews ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-slate-500" />
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-[30px] border border-slate-700/40 bg-slate-900/60 p-8 text-center">
            <p className="text-sm text-slate-400">Aún no hay opiniones publicadas. ¡Sé el primero!</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 items-stretch">
            {reviews.map((review, index) => {
              return (
                <motion.div
                  key={review.id}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.3, delay: Math.min(index * 0.06, 0.24) }}
                  className="group relative flex h-full flex-col gap-3.5 rounded-2xl border border-white/10 bg-[#0f131b] p-5 transition-colors hover:border-blue-500/25"
                >
                  {/* Orden de la preview: estrellas, comentario y abajo quién
                      lo escribe, con el sello de verificado a la derecha. */}
                  <div className="flex items-center gap-0.5" aria-label={`${review.rating} de 5`}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${i < review.rating ? 'fill-[#e0ae3e] text-[#e0ae3e]' : 'text-slate-600'}`}
                      />
                    ))}
                  </div>

                  <p className="flex-1 text-sm leading-6 text-[#cdd3df]">{review.comment || ' '}</p>

                  <div className="flex items-center gap-2.5">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#283042] bg-[#151a24] text-xs font-bold text-[#5aaeff]">
                      {getInitials(review.display_name)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{review.display_name}</p>
                      {review.service_name && (
                        <p className="text-xs text-[#647086] truncate">{review.service_name}</p>
                      )}
                    </div>
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#4ade80]">
                      <Check className="w-3.5 h-3.5" />
                      Verificado
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

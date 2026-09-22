import { useState, useEffect, useRef } from 'react';
import { useSEO } from '@/hooks/useSEO';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { fetchProfileWhatsAppPhone, saveProfileWhatsAppPhone, validateWhatsAppDigits, sanitizePhoneDigitsInput, parsePhoneParts, COUNTRY_CODES } from '@/lib/profilePhone';
import { supabase } from '@/integrations/supabase/client';
import type { RealtimeChannel } from '@supabase/supabase-js';

const ProfilePage = () => {
  useSEO({
    title: 'Mi Perfil | Vortex Streaming',
    description: 'Perfil de usuario de Vortex Streaming: datos de contacto y número de WhatsApp.',
    path: '/profile',
    noindex: true,
  });
  const { user } = useAuth();
  const navigate = useNavigate();
  const [phoneCountryCode, setPhoneCountryCode] = useState('+58');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!user?.id) {
        setLoading(false);
        return;
      }
      try {
        const phoneValue = await fetchProfileWhatsAppPhone(user.id);
        const parts = parsePhoneParts(phoneValue);
        setPhoneCountryCode(parts.countryCode);
        setPhoneDigits(parts.digits);
      } catch (err) {
        console.error('[Profile] Exception', err);
      } finally {
        setLoading(false);
      }
    };
    load();
    return () => {
      if (channelRef.current) supabase.removeChannel(channelRef.current);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`profiles-${user.id}`)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `user_id=eq.${user.id}`
        }, (payload) => {
          const updatedProfile: any = payload.new;
          const oldProfile: any = payload.old;
          const newPhone = updatedProfile.phone ?? updatedProfile.profile_phone ?? null;
          if (newPhone) {
            const parts = parsePhoneParts(newPhone);
            setPhoneCountryCode(parts.countryCode);
            setPhoneDigits(parts.digits);
          }

          // Redirigir solo en transición de no verificado -> verificado
          if (!oldProfile?.is_verified && updatedProfile.is_verified) {
            console.debug('[Profile] Perfil verificado, permaneciendo en la página de perfil.');
          }
        })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);
  const handleSave = async () => {
    if (!user?.id) return;

    setPhoneError('');
    const cleanedDigits = sanitizePhoneDigitsInput(phoneDigits, phoneCountryCode);
    const validationError = validateWhatsAppDigits(cleanedDigits);
    if (validationError) {
      setPhoneError(validationError);
      return;
    }

    const fullPhone = `${phoneCountryCode}${cleanedDigits}`;

    setSaving(true);
    try {
      const { error } = await saveProfileWhatsAppPhone(user.id, fullPhone);
      if (error) throw error;
      toast.success('Número guardado');
      navigate('/');
    } catch (err: any) {
      console.error('[Profile] Save error', err);
      toast.error(err?.message || 'Error guardando número');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <div className="container mx-auto px-4 pt-24 pb-12 max-w-3xl">
        <h1 className="font-display text-2xl font-bold mb-4">Mi Perfil</h1>
        <div className="glass rounded-2xl p-6">
          <div className="flex flex-col gap-2 mb-4">
            <p className="text-sm text-muted-foreground">Aquí puedes añadir o editar tu número de WhatsApp. Este número se usa para contacto, soporte y entrega de tus compras.</p>
            {phoneDigits ? (
              <p className="text-xs text-emerald-300">Número actual: <span className="font-medium text-white">{phoneCountryCode}{phoneDigits}</span></p>
            ) : (
              <p className="text-xs text-amber-300">Aún no tienes un número de WhatsApp registrado. Es obligatorio para poder comprar.</p>
            )}
          </div>

          <label className="text-xs text-muted-foreground mb-2 block">Número de WhatsApp</label>
          <div className="flex gap-2">
            <select
              value={phoneCountryCode}
              onChange={(e) => {
                const newCode = e.target.value;
                setPhoneCountryCode(newCode);
                setPhoneDigits((prev) => sanitizePhoneDigitsInput(prev, newCode));
              }}
              aria-label="Prefijo del país"
              className="w-[104px] shrink-0 px-2 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none"
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.code}
                </option>
              ))}
            </select>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              value={phoneDigits}
              onChange={(e) => setPhoneDigits(sanitizePhoneDigitsInput(e.target.value, phoneCountryCode))}
              placeholder="4121234567"
              required
              className="w-full px-3 py-2 rounded-xl bg-secondary text-sm border border-border focus:border-primary focus:outline-none"
            />
          </div>
          {phoneError && <p className="mt-1 text-xs text-red-400">{phoneError}</p>}
          <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', marginTop: '6px' }}>
            Número obligatorio. Elegí tu país y escribí el número sin el 0 inicial.
            Ejemplo (Venezuela): 4121234567
          </p>
          <div className="flex gap-3 mt-4 flex-wrap">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
            >
              {saving ? 'Guardando...' : phoneDigits ? 'Actualizar WhatsApp' : 'Añadir WhatsApp'}
            </button>
            <button
              onClick={() => navigate(-1)}
              className="px-4 py-2 rounded-xl bg-secondary text-secondary-foreground"
            >
              Volver
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;

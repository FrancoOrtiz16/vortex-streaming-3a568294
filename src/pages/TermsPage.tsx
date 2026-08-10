import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import logo from '@/assets/vortex-logo.png';

const TermsPage = () => {
  const [termsText, setTermsText] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchTerms = async () => {
      try {
        const { data } = await supabase
          .from('app_settings' as any)
          .select('value')
          .eq('key', 'terms_and_conditions')
          .maybeSingle();
        setTermsText((data as any)?.value ?? '');
      } catch {
        setTermsText('');
      } finally {
        setLoading(false);
      }
    };
    fetchTerms();
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 relative">
      <div className="absolute top-1/3 left-1/3 w-80 h-80 rounded-full bg-neon/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/3 right-1/3 w-60 h-60 rounded-full bg-gold/5 blur-[100px] pointer-events-none" />

      <div className="w-full max-w-2xl glass rounded-2xl p-8 relative z-10">
        <Link to="/" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver
        </Link>

        <div className="flex items-center gap-2.5 mb-5">
          <img src={logo} alt="Vortex Streaming" className="w-9 h-9 rounded-lg object-contain" />
          <div className="leading-tight">
            <div className="font-display font-bold text-sm">VORTEX</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Streaming</div>
          </div>
        </div>

        <h1 className="font-display font-bold text-2xl mb-6">Términos y Condiciones</h1>

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
            {termsText || 'Términos y condiciones no disponibles aún.'}
          </div>
        )}
      </div>
    </div>
  );
};

export default TermsPage;

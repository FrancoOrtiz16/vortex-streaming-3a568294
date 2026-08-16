import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export function useTermsText() {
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

  return { termsText, loading };
}

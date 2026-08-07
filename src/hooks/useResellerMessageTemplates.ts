import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_TYPES,
  type ResellerMessageTemplateType,
} from '@/components/reseller/resellerMessageTemplates';

type TemplateRow = { template_type: ResellerMessageTemplateType; message: string };

interface UseResellerMessageTemplatesResult {
  templates: Record<ResellerMessageTemplateType, string>;
  loading: boolean;
  saveTemplate: (type: ResellerMessageTemplateType, message: string) => Promise<boolean>;
  resetTemplate: (type: ResellerMessageTemplateType) => Promise<boolean>;
}

export default function useResellerMessageTemplates(resellerId?: string | null): UseResellerMessageTemplatesResult {
  const [overrides, setOverrides] = useState<Partial<Record<ResellerMessageTemplateType, string>>>({});
  const [loading, setLoading] = useState(true);

  const loadTemplates = useCallback(async () => {
    if (!resellerId) {
      setOverrides({});
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data, error } = await supabase
      .from('reseller_message_templates')
      .select('template_type, message')
      .eq('reseller_id', resellerId);

    if (error) {
      console.error('[useResellerMessageTemplates] load error:', error);
      setOverrides({});
      setLoading(false);
      return;
    }

    const next: Partial<Record<ResellerMessageTemplateType, string>> = {};
    (data as TemplateRow[] | null ?? []).forEach((row) => {
      next[row.template_type] = row.message;
    });
    setOverrides(next);
    setLoading(false);
  }, [resellerId]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const saveTemplate = useCallback(
    async (type: ResellerMessageTemplateType, message: string) => {
      if (!resellerId) return false;

      const { error } = await supabase
        .from('reseller_message_templates')
        .upsert(
          { reseller_id: resellerId, template_type: type, message },
          { onConflict: 'reseller_id,template_type' },
        );

      if (error) {
        console.error('[useResellerMessageTemplates] save error:', error);
        return false;
      }

      setOverrides((prev) => ({ ...prev, [type]: message }));
      return true;
    },
    [resellerId],
  );

  const resetTemplate = useCallback(
    async (type: ResellerMessageTemplateType) => {
      if (!resellerId) return false;

      const { error } = await supabase
        .from('reseller_message_templates')
        .delete()
        .eq('reseller_id', resellerId)
        .eq('template_type', type);

      if (error) {
        console.error('[useResellerMessageTemplates] reset error:', error);
        return false;
      }

      setOverrides((prev) => {
        const next = { ...prev };
        delete next[type];
        return next;
      });
      return true;
    },
    [resellerId],
  );

  const templates = TEMPLATE_TYPES.reduce(
    (acc, type) => {
      acc[type] = overrides[type] ?? DEFAULT_TEMPLATES[type];
      return acc;
    },
    {} as Record<ResellerMessageTemplateType, string>,
  );

  return { templates, loading, saveTemplate, resetTemplate };
}

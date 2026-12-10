import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface SupportPriority {
  kind: 'receipts' | 'orders' | 'restock' | 'gaming' | 'credentials';
  id: string;
  title: string;
  since: string;
}

export interface SupportWorkspace {
  receipts: number;
  orders: number;
  restock: number;
  gaming: number;
  priority: SupportPriority[];
}

export function useSupportSections(userId?: string) {
  return useQuery({
    enabled: Boolean(userId),
    queryKey: ['support', userId, 'permissions'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_my_sections');
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 15_000,
    retry: 1,
  });
}

export function useSupportWorkspace(userId?: string, enabled = true) {
  const queryClient = useQueryClient();
  const workspace = useQuery({
    enabled: Boolean(userId && enabled),
    queryKey: ['support', userId, 'workspace'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_workspace');
      if (error) throw error;
      return data as unknown as SupportWorkspace;
    },
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: 1,
  });

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRefresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['support', userId, 'permissions'] });
        void queryClient.invalidateQueries({ queryKey: ['support', userId, 'workspace'] });
        void queryClient.invalidateQueries({ queryKey: ['support', userId, 'queue'] });
      }, 350);
    };

    const channel = supabase.channel('support-operations', { config: { private: true } })
      .on('broadcast', { event: 'changed' }, scheduleRefresh)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') scheduleRefresh();
      });

    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
      queryClient.removeQueries({ queryKey: ['support', userId] });
    };
  }, [queryClient, userId]);

  return workspace;
}

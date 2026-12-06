import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReceiptText } from 'lucide-react';
import { supabaseFunctionsUrl } from '@/integrations/supabase/client';
import { resolveReceiptPublicUrl } from './receiptPreviewUtils';

export interface SupportReceipt {
  path: string;
  userId: string;
}

export function useSupportReceipt(operatorId: string, receipt: SupportReceipt | null) {
  return useQuery({
    enabled: Boolean(receipt),
    queryKey: ['support', operatorId, 'receipt', receipt?.userId, receipt?.path],
    queryFn: async () => {
      if (!receipt) return null;
      const origin = new URL(supabaseFunctionsUrl).origin;
      const path = receipt.path.trim();
      if (/^https?:\/\//i.test(path)) {
        const url = new URL(path);
        if (url.origin !== origin || !/^\/storage\/v1\/object\/(public|sign)\/receipts\//.test(url.pathname)) return null;
        url.pathname = url.pathname.replace('/object/sign/', '/object/public/');
        url.search = '';
        url.hash = '';
        return resolveReceiptPublicUrl(url.href, receipt.userId);
      }
      const resolved = await resolveReceiptPublicUrl(path, receipt.userId);
      return resolved && new URL(resolved).origin === origin ? resolved : null;
    },
    staleTime: 45_000,
    gcTime: 60_000,
    retry: false,
  });
}

export function SupportReceiptThumbnail({ operatorId, receipt, title, onOpen }: {
  operatorId: string;
  receipt: SupportReceipt;
  title: string;
  onOpen: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { data: url } = useSupportReceipt(operatorId, visible ? receipt : null);

  useEffect(() => {
    if (!button.current || visible) return;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true);
    }, { rootMargin: '120px' });
    observer.observe(button.current);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <button ref={button} type="button" className="support-receipt-thumbnail" onClick={onOpen} aria-label={'Ampliar comprobante de ' + title}>
      {url && failedUrl !== url
        ? <img src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />
        : <ReceiptText className="h-6 w-6 text-slate-400" aria-hidden="true" />}
    </button>
  );
}

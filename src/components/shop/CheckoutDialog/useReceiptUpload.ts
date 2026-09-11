import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

/** Sube y valida la captura del comprobante de pago a Supabase Storage. */
export function useReceiptUpload() {
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, userId: string | undefined) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Solo se permiten imágenes');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('La imagen no debe superar 5MB');
      return;
    }

    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));

    if (!userId) return;
    setUploading(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `${userId}/${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('receipts').upload(path, file);
      if (error) {
        toast.error('Error subiendo comprobante');
        setReceiptFile(null);
        setReceiptPreview(null);
        return;
      }
      const { data: urlData } = supabase.storage.from('receipts').getPublicUrl(path);
      setReceiptUrl(urlData.publicUrl);
      toast.success('Comprobante cargado');
    } catch (err) {
      console.error('[Checkout] Error subiendo comprobante:', err);
      toast.error('Error subiendo comprobante');
      setReceiptFile(null);
      setReceiptPreview(null);
    } finally {
      setUploading(false);
    }
  };

  /** Restaura desde sessionStorage (o limpia si no había nada persistido). */
  const restoreReceipt = (url: string | null) => {
    setReceiptUrl(url);
    setReceiptPreview(url);
    setReceiptFile(null);
  };

  const resetReceipt = () => {
    setReceiptFile(null);
    setReceiptPreview(null);
    setReceiptUrl(null);
  };

  return {
    receiptFile,
    receiptPreview,
    uploading,
    receiptUrl,
    handleFileChange,
    restoreReceipt,
    resetReceipt,
    setReceiptUrl,
  };
}

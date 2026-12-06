import { useState, type FormEvent } from 'react';
import { RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';

interface ReplaceSharedAccessDialogProps {
  subscriptionId: string;
  comboItemId?: string;
  service: string;
  currentEmail: string;
  disabled?: boolean;
  onReplaced: () => void;
}

export function ReplaceSharedAccessDialog({ subscriptionId, comboItemId, service, currentEmail, disabled, onReplaced }: ReplaceSharedAccessDialogProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function replace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const newEmail = email.trim();
    if (!newEmail || newEmail.toLowerCase() === currentEmail.trim().toLowerCase()) {
      setFeedback('Escribe un correo distinto al actual.');
      return;
    }

    setSaving(true);
    setFeedback('');
    try {
      const { data, error } = await supabase.rpc('admin_replace_shared_subscription_access', {
        p_subscription_id: subscriptionId,
        p_combo_item_id: comboItemId ?? null,
        p_expected_email: currentEmail,
        p_new_email: newEmail,
        p_new_password: password || null,
      });
      if (error) {
        setFeedback(error.code === 'PGRST202' ? 'Aplica la migración de Stock para habilitar esta opción.' : error.message);
        return;
      }

      toast.success(data === 1 ? 'Se actualizó 1 acceso' : `Se actualizaron ${data} accesos`);
      setOpen(false);
      onReplaced();
    } catch {
      setFeedback('No se pudo reemplazar el acceso. Intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (saving) return;
      if (next) {
        setEmail('');
        setPassword('');
        setFeedback('');
      }
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <button type="button" className="admin-btn full inline-flex items-center gap-2 justify-self-start" disabled={disabled}>
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          Reemplazar acceso por caída
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reemplazar acceso por caída</DialogTitle>
          <DialogDescription>Se actualizarán los accesos vigentes que comparten esta cuenta, incluidos los servicios dentro de combos.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={replace}>
          <p className="break-all text-sm">{service} · {currentEmail}</p>
          <label className="block space-y-1.5 text-sm">
            <span>Correo nuevo</span>
            <Input required type="email" autoComplete="off" disabled={saving} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span>Contraseña nueva (opcional)</span>
            <Input type="password" autoComplete="new-password" disabled={saving} value={password}
              onChange={(event) => setPassword(event.target.value)} placeholder="Se conserva la actual si lo dejas vacío" />
          </label>
          {feedback && <p role="alert" className="text-sm text-red-300">{feedback}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Volver</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Reemplazando…' : 'Confirmar reemplazo'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';

interface Props {
  subscriptionId: string;
  comboItemId?: string;
  name?: string | null;
  onSaved: (name: string) => void;
}

export function ProfileNameEditor({ subscriptionId, comboItemId, name, onSaved }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const next = draft?.trim();
    if (!next || saving) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('update_my_subscription_profile_name', {
        p_subscription_id: subscriptionId, p_combo_item_id: comboItemId, p_name: next,
      });
      if (error) throw error;
      onSaved(data);
      setDraft(null);
      toast.success('Nombre del perfil guardado');
    } catch (error) {
      toast.error((error as { message?: string }).message ?? 'No se pudo guardar el nombre del perfil');
    } finally {
      setSaving(false);
    }
  }

  return draft === null ? (
    <Button type="button" size="sm" variant="outline" onClick={() => setDraft(name ?? '')}>
      <Pencil aria-hidden="true" /> Editar nombre del perfil
    </Button>
  ) : (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="block space-y-1 text-xs">
        <span>Nombre del perfil</span>
        <input className="inl" value={draft} maxLength={120} required disabled={saving}
          onChange={(event) => setDraft(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setDraft(null)}>Volver</Button>
        <Button type="submit" size="sm" disabled={saving || !draft.trim()}>{saving ? 'Guardando…' : 'Guardar nombre'}</Button>
      </div>
    </form>
  );
}

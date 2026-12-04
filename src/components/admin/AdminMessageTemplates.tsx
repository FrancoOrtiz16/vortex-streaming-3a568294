import { useEffect, useState } from 'react';
import { MessageCircle, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import {
  adminMessageKey, adminMessageTemplates, adminMessageTokens, adminMessageTypes, validateAdminMessage,
  type AdminMessageType,
} from '@/lib/adminMessageTemplates';

export function AdminMessageTemplates() {
  const [type, setType] = useState<AdminMessageType>('credentials');
  const [drafts, setDrafts] = useState<Partial<Record<AdminMessageType, string>>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.from('app_settings').select('key, value').in('key', adminMessageTypes.map(adminMessageKey))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setLoadError(true);
        else {
          const values = new Map((data ?? []).map(({ key, value }) => [key, value]));
          setDrafts(Object.fromEntries(adminMessageTypes.map((key) => [
            key, values.get(adminMessageKey(key)) || adminMessageTemplates[key].message,
          ])));
        }
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const draft = drafts[type] ?? adminMessageTemplates[type].message;

  async function save() {
    const problem = validateAdminMessage(type, draft);
    if (problem) { toast.error(problem); return; }
    setSaving(true);
    try {
      const { error } = await supabase.from('app_settings').upsert({
        key: adminMessageKey(type), value: draft.trim(), updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });
      if (error) throw error;
      toast.success('Plantilla guardada');
    } catch {
      toast.error('No se pudo guardar la plantilla');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-card space-y-3">
      <h3 className="flex items-center gap-2 font-semibold text-white">
        <MessageCircle className="h-4 w-4 text-emerald-400" aria-hidden="true" /> Plantillas de WhatsApp
      </h3>
      {loadError ? <p role="alert" className="text-sm text-muted-foreground">No se pudieron cargar las plantillas.</p>
        : loading ? <p role="status" className="text-sm text-muted-foreground">Cargando plantillas…</p>
        : (
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <label className="block space-y-1 text-sm">
              <span>Tipo de mensaje</span>
              <select className="inl" value={type} onChange={(event) => setType(event.target.value as AdminMessageType)} disabled={saving}>
                {adminMessageTypes.map((key) => <option key={key} value={key}>{adminMessageTemplates[key].label}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span>Mensaje</span>
              <textarea className="inl min-h-[12rem] resize-y" rows={10} value={draft} maxLength={3000} required disabled={saving}
                onChange={(event) => setDrafts((current) => ({ ...current, [type]: event.target.value }))} />
            </label>
            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">Variables disponibles</summary>
              <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                {adminMessageTokens(type).map(({ token, label }) => (
                  <div key={token}><dt className="font-mono text-primary">{token}</dt><dd className="text-muted-foreground">{label}</dd></div>
                ))}
              </dl>
            </details>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saving}><Save aria-hidden="true" /> Guardar plantilla</Button>
              <Button type="button" variant="outline" disabled={saving}
                onClick={() => setDrafts((current) => ({ ...current, [type]: adminMessageTemplates[type].message }))}>Usar texto original</Button>
            </div>
          </form>
        )}
    </section>
  );
}

import { useEffect, useState } from 'react';
import { Loader2, MessageSquareText, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
  TEMPLATE_PLACEHOLDERS_BY_TYPE,
  TEMPLATE_TYPES,
  type ResellerMessageTemplateType,
} from './resellerMessageTemplates';

const TABS_GRID_CLASS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

interface ResellerMessageTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: Record<ResellerMessageTemplateType, string>;
  saveTemplate: (type: ResellerMessageTemplateType, message: string) => Promise<boolean>;
  resetTemplate: (type: ResellerMessageTemplateType) => Promise<boolean>;
  /** Qué plantillas mostrar en el diálogo. Por defecto, todas. */
  types?: ResellerMessageTemplateType[];
}

export function ResellerMessageTemplatesDialog({
  open,
  onOpenChange,
  templates,
  saveTemplate,
  resetTemplate,
  types = TEMPLATE_TYPES,
}: ResellerMessageTemplatesDialogProps) {
  const [drafts, setDrafts] = useState<Record<ResellerMessageTemplateType, string>>(templates);
  const [savingType, setSavingType] = useState<ResellerMessageTemplateType | null>(null);

  useEffect(() => {
    if (open) setDrafts(templates);
  }, [open, templates]);

  const handleSave = async (type: ResellerMessageTemplateType) => {
    const message = drafts[type]?.trim();
    if (!message) {
      toast.error('El mensaje no puede estar vacío.');
      return;
    }

    setSavingType(type);
    const ok = await saveTemplate(type, message);
    setSavingType(null);

    if (ok) toast.success('Mensaje guardado');
    else toast.error('No se pudo guardar el mensaje.');
  };

  const handleReset = async (type: ResellerMessageTemplateType) => {
    setSavingType(type);
    const ok = await resetTemplate(type);
    setSavingType(null);

    if (ok) {
      setDrafts((prev) => ({ ...prev, [type]: DEFAULT_TEMPLATES[type] }));
      toast.success('Se restauró el mensaje predeterminado');
    } else {
      toast.error('No se pudo restaurar el mensaje.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto border-white/[0.07] bg-[#0b0d14] text-white sm:rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-lg text-white">
            <MessageSquareText className="h-5 w-5 text-[#60A5FA]" aria-hidden="true" />
            Mensajes de WhatsApp
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-400">
            Personaliza los mensajes que reciben tus clientes. Estos cambios solo afectan a tu cuenta.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={types[0]} className="mt-2">
          {types.length > 1 && (
            <TabsList className={`grid w-full bg-white/[0.04] ${TABS_GRID_CLASS[types.length] ?? 'grid-cols-4'}`}>
              {types.map((type) => (
                <TabsTrigger key={type} value={type} className="text-xs data-[state=active]:bg-[#1a5fd6]/30">
                  {TEMPLATE_LABELS[type]}
                </TabsTrigger>
              ))}
            </TabsList>
          )}

          {types.map((type) => (
            <TabsContent key={type} value={type} className="space-y-3">
              <p className="text-xs text-slate-400">{TEMPLATE_DESCRIPTIONS[type]}</p>

              <textarea
                value={drafts[type] ?? ''}
                onChange={(event) => setDrafts((prev) => ({ ...prev, [type]: event.target.value }))}
                rows={10}
                className="w-full rounded-2xl border border-white/10 bg-[#0b0f18] p-3 font-mono text-xs text-white outline-none transition placeholder:text-slate-500 focus:border-[#3B82F6]"
              />

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-500">
                  Variables disponibles
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {TEMPLATE_PLACEHOLDERS_BY_TYPE[type].map((placeholder) => (
                    <span
                      key={placeholder.token}
                      title={placeholder.description}
                      className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-[#60A5FA]"
                    >
                      {placeholder.token}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleReset(type)}
                  disabled={savingType === type}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Restaurar predeterminado
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(type)}
                  disabled={savingType === type}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  {savingType === type ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Guardar
                </button>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

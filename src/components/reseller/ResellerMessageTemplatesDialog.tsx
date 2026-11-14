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
  // minmax(0,1fr): una regla global de celular colapsa `.grid.grid-cols-2`.
  2: 'grid-cols-[repeat(2,minmax(0,1fr))]',
  3: 'grid-cols-[repeat(3,minmax(0,1fr))]',
  4: 'grid-cols-[repeat(4,minmax(0,1fr))]',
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
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader className="flex-row items-start gap-3 space-y-0">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-400/[0.12] text-emerald-400">
            <MessageSquareText className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <DialogTitle>Mensajes de WhatsApp</DialogTitle>
            <DialogDescription>
              Personaliza los mensajes que reciben tus clientes. Solo afecta a tu cuenta.
            </DialogDescription>
          </div>
        </DialogHeader>

        <Tabs defaultValue={types[0]} className="min-w-0">
          {types.length > 1 && (
            <TabsList className={`mb-3 grid h-11 w-full rounded-[12px] border border-[#283042] bg-white/[0.03] p-1 ${TABS_GRID_CLASS[types.length] ?? 'grid-cols-[repeat(4,minmax(0,1fr))]'}`}>
              {types.map((type) => (
                <TabsTrigger key={type} value={type} className="h-full min-w-0 truncate rounded-[9px] px-1.5 text-[12.5px] font-semibold text-[#98a1b3] data-[state=active]:bg-[#1a8cff]/20 data-[state=active]:text-white data-[state=active]:shadow-none">
                  {TEMPLATE_LABELS[type]}
                </TabsTrigger>
              ))}
            </TabsList>
          )}

          {types.map((type) => (
            <TabsContent key={type} value={type} className="mt-0 space-y-3">
              <p className="text-[13px] text-[#98a1b3]">{TEMPLATE_DESCRIPTIONS[type]}</p>

              <textarea
                value={drafts[type] ?? ''}
                onChange={(event) => setDrafts((prev) => ({ ...prev, [type]: event.target.value }))}
                rows={10}
                className="w-full min-w-0 rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 py-3 font-mono text-[13px] leading-relaxed text-white transition placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
              />

              <div className="rounded-[14px] border border-[#283042] bg-[#0f131b] px-3.5 py-3">
                <p className="text-[12px] font-medium text-[#98a1b3]">
                  Variables disponibles
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {TEMPLATE_PLACEHOLDERS_BY_TYPE[type].map((placeholder) => (
                    <span
                      key={placeholder.token}
                      title={placeholder.description}
                      className="rounded-[8px] border border-[#283042] bg-white/[0.03] px-2 py-0.5 font-mono text-[11.5px] text-[#5aaeff]"
                    >
                      {placeholder.token}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => handleReset(type)}
                  disabled={savingType === type}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] border border-[#283042] bg-white/[0.03] px-4 text-[14px] font-semibold text-white transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Restaurar predeterminado
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(type)}
                  disabled={savingType === type}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] bg-[#2563eb] px-5 text-[14px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
                >
                  {savingType === type ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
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

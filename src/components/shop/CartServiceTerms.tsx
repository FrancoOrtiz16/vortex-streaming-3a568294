import { useMemo, useState } from 'react';
import { ChevronDown, ScrollText } from 'lucide-react';
import { useServices } from '@/hooks/useServices';
import type { CartItem } from '@/store/cartStore';
import { resolveServiceTerms } from '@/lib/serviceTerms';

/**
 * Términos y condiciones de los servicios del carrito, antes de pagar. Cada
 * servicio tiene los suyos (Admin → Inventario); las recargas gaming no
 * tienen. Plegable para no alargar el pago.
 */
export function CartServiceTerms({ items }: { items: CartItem[] }) {
  const { services } = useServices();
  const [open, setOpen] = useState(false);

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ key: string; name: string; text: string }> = [];
    items.forEach(({ product }) => {
      if (product.product_type === 'gaming_topup') return;
      const service = services.find((s) => s.id === product.id);
      const groupKey = (service?.group_name || service?.name || product.name).toLowerCase();
      const text = resolveServiceTerms(service, product.name);
      const key = `${groupKey}::${text}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ key, name: service?.group_name || service?.name || product.name, text });
    });
    return list;
  }, [items, services]);

  if (entries.length === 0) return null;

  return (
    <div className="rounded-[14px] border border-[#283042] bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
          <ScrollText className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-white">Términos de tus servicios</span>
          <span className="block truncate text-[11.5px] text-[#647086]">
            Al enviar tu pago aceptas los de {entries.length === 1 ? entries[0].name : `${entries.length} servicios`}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#647086] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-[#1c2230] px-3.5 py-3">
          {entries.map((entry) => (
            <div key={entry.key}>
              <p className="text-[12px] font-semibold text-white">{entry.name}</p>
              <p className="mt-1 whitespace-pre-line text-[12.5px] leading-relaxed text-[#98a1b3]">{entry.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

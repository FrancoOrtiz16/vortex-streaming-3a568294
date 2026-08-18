import { Fragment, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { CatalogPriceRow } from './resellerCatalogMessage';
import { formatBs, formatUsd, uniqueInOrder } from './resellerCatalogMessage';

interface ResellerCatalogPriceTableProps {
  rows: CatalogPriceRow[];
  exchangeRate: number;
  onSave: (serviceId: string, salePrice: number | null) => Promise<boolean>;
}

function CatalogPriceInput({
  row,
  exchangeRate,
  onSave,
}: {
  row: CatalogPriceRow;
  exchangeRate: number;
  onSave: (serviceId: string, salePrice: number | null) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(row.salePrice !== null ? String(row.salePrice) : '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(row.salePrice !== null ? String(row.salePrice) : '');
  }, [row.salePrice]);

  const handleBlur = async () => {
    const trimmed = draft.trim();
    const nextValue = trimmed === '' ? null : Number(trimmed.replace(',', '.'));

    if (nextValue !== null && (Number.isNaN(nextValue) || nextValue < 0)) {
      setDraft(row.salePrice !== null ? String(row.salePrice) : '');
      return;
    }

    if (nextValue === row.salePrice) return;

    setSaving(true);
    const ok = await onSave(row.serviceId, nextValue);
    setSaving(false);
    if (!ok) setDraft(row.salePrice !== null ? String(row.salePrice) : '');
  };

  const parsedDraft = Number(draft.replace(',', '.'));
  const hasValidDraft = draft.trim() !== '' && !Number.isNaN(parsedDraft) && parsedDraft >= 0;
  const margin = hasValidDraft ? parsedDraft - row.configuredPrice : null;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs text-slate-500">$</span>
        <input
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={handleBlur}
          placeholder="0.00"
          className="w-28 rounded-xl border border-white/10 bg-[#0b0f18] py-2 pl-6 pr-2 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-[#3B82F6]"
        />
        {saving && <Loader2 className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#60A5FA]" />}
      </div>
      {hasValidDraft && (
        <span className="text-[11px] text-slate-500">
          {formatBs(parsedDraft * exchangeRate)}
          {margin !== null && (
            <span className={margin >= 0 ? 'ml-1.5 text-emerald-400' : 'ml-1.5 text-red-400'}>
              ({margin >= 0 ? '+' : ''}
              {formatUsd(margin)})
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export function ResellerCatalogPriceTable({ rows, exchangeRate, onSave }: ResellerCatalogPriceTableProps) {
  const categories = uniqueInOrder(rows.map((row) => row.categoryName));

  return (
    <div className="space-y-6">
      {categories.map((categoryName) => {
        const categoryRows = rows.filter((row) => row.categoryName === categoryName);
        const groupNames = uniqueInOrder(categoryRows.map((row) => row.groupName));

        return (
          <div key={categoryName} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#60A5FA]">{categoryName}</h3>
            <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Servicio</th>
                    <th className="px-4 py-3 font-medium">Precio configurado</th>
                    <th className="px-4 py-3 font-medium">Tu precio de venta</th>
                  </tr>
                </thead>
                <tbody>
                  {groupNames.map((groupName) => {
                    const groupRows = categoryRows.filter((row) => row.groupName === groupName);
                    const sameName = groupRows.every((row) => row.serviceName === groupRows[0].serviceName);

                    return (
                      <Fragment key={groupName}>
                        {groupRows.length > 1 && (
                          <tr key={`${groupName}-header`} className="bg-white/[0.02]">
                            <td colSpan={3} className="px-4 pt-3 text-[11px] font-semibold text-slate-400">
                              {groupName}
                            </td>
                          </tr>
                        )}
                        {groupRows.map((row) => (
                          <tr key={row.serviceId} className="border-b border-white/[0.04] last:border-0">
                            <td className="px-4 py-3 text-white">
                              {groupRows.length > 1 && sameName ? row.durationLabel || row.serviceName : row.serviceName}
                              {groupRows.length > 1 && !sameName && row.durationLabel && (
                                <span className="ml-1.5 text-[11px] text-slate-500">({row.durationLabel})</span>
                              )}
                              {groupRows.length === 1 && row.durationLabel && (
                                <span className="ml-1.5 text-[11px] text-slate-500">({row.durationLabel})</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-300">
                              {formatUsd(row.configuredPrice)}
                              <span className="ml-1.5 text-[11px] text-slate-500">
                                / {formatBs(row.configuredPrice * exchangeRate)}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <CatalogPriceInput row={row} exchangeRate={exchangeRate} onSave={onSave} />
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

import type { ReactNode } from 'react';

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

export function FilterChip({ active, onClick, children }: FilterChipProps) {
  return (
    <button type="button" onClick={onClick} className={`fchip${active ? ' active' : ''}`}>
      {children}
    </button>
  );
}

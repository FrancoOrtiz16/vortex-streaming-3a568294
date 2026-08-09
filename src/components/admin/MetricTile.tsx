import type { ReactNode } from 'react';

interface MetricTileProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Text color of the figure — the only place color is allowed to carry meaning. */
  color?: string;
  /** Marks the one tile that requires the admin's action (amber hairline). */
  critical?: boolean;
}

export function MetricTile({ label, value, hint, color, critical }: MetricTileProps) {
  return (
    <div className={critical ? 'kpi-crit' : undefined}>
      <p className="kpi-label">{label}</p>
      <p className="kpi-value tnum" style={color ? { color } : undefined}>
        {value}
      </p>
      {hint && <p className="kpi-hint">{hint}</p>}
    </div>
  );
}

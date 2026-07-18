import {
  ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

interface SalesTrendChartProps {
  data: Array<{ day: string; ventas: number; costos: number; ganancia: number }>;
}

export function SalesTrendChart({ data }: SalesTrendChartProps) {
  return (
    <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4 h-full flex flex-col">
      <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Tendencia — última semana</h3>
      <div className="flex-1 min-h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                background: '#07070f',
                border: '0.5px solid rgba(255,255,255,0.1)',
                borderRadius: '12px',
                fontSize: '12px',
              }}
              labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
              formatter={(value: number, name: string) => [
                '$' + value.toFixed(2),
                name === 'ventas' ? 'Ingresos'
                  : name === 'costos' ? 'Costos'
                  : 'Ganancia real'
              ]}
            />
            <Legend
              wrapperStyle={{
                fontSize: '11px',
                color: 'rgba(255,255,255,0.4)',
                width: '100%',
                paddingTop: '6px',
              }}
              iconSize={8}
              formatter={(value) =>
                value === 'ventas' ? 'Ingresos'
                : value === 'costos' ? 'Costos'
                : 'Ganancia real'
              }
            />
            <Bar dataKey="ventas" fill="#3b82f6" opacity={0.75} radius={[6,6,0,0]} maxBarSize={28} />
            <Bar dataKey="costos" fill="#ef4444" opacity={0.45} radius={[6,6,0,0]} maxBarSize={28} />
            <Line
              type="monotone"
              dataKey="ganancia"
              stroke="#34d399"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              strokeDasharray="4 2"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex gap-4 text-[11px]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: '#3b82f6' }} />
          <span className="text-muted-foreground">Ingresos</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: 'rgba(239,68,68,0.6)' }} />
          <span className="text-muted-foreground">Costos</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: '#34d399' }} />
          <span className="text-muted-foreground">Ganancia</span>
        </div>
      </div>
    </div>
  );
}

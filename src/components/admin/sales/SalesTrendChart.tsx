import {
  ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

interface SalesTrendChartProps {
  data: Array<{ day: string; ventas: number; costos: number; ganancia: number }>;
}

export function SalesTrendChart({ data }: SalesTrendChartProps) {
  return (
    <div className="admin-card p-3 sm:p-4">
      <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Tendencia — última semana</h3>
      <div className="h-[200px] sm:h-[160px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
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
                borderRadius: '8px',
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
            <Bar dataKey="ventas" fill="#1a6fff" opacity={0.8} radius={[3,3,0,0]} maxBarSize={32} />
            <Bar dataKey="costos" fill="#ef4444" opacity={0.6} radius={[3,3,0,0]} maxBarSize={32} />
            <Line
              type="monotone"
              dataKey="ganancia"
              stroke="#22c55e"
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
          <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: '#1a6fff' }} />
          <span className="text-muted-foreground">Ingresos</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: 'rgba(239,68,68,0.4)' }} />
          <span className="text-muted-foreground">Costos</span>
        </div>
      </div>
    </div>
  );
}

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type { TrackPoint } from '../types';

interface Props {
  points: TrackPoint[];
  onHoverPoint: (pt: TrackPoint | null) => void;
}

export function ElevationChart({ points, onHoverPoint }: Props) {
  if (!points || points.length < 2) return null;

  // Downsample if huge GPX so chart stays buttery smooth
  const step = Math.max(1, Math.floor(points.length / 180));
  const data = points.filter((_, idx) => idx % step === 0 || idx === points.length - 1);

  return (
    <div className="elevation-panel">
      <div className="elevation-header">
        <span>Elevation Profile (hover to track on map)</span>
        <span className="elevation-legend">
          <i className="dot" style={{ background: '#22c55e' }} /> Flat
          <i className="dot" style={{ background: '#f97316', marginLeft: 8 }} /> Climb
          <i className="dot" style={{ background: '#ef4444', marginLeft: 8 }} /> Steep (&gt;6%)
        </span>
      </div>
      <div style={{ width: '100%', height: 135 }}>
        <ResponsiveContainer>
          <AreaChart
            data={data}
            margin={{ top: 8, right: 16, left: -16, bottom: 0 }}
            onMouseMove={(state: any) => {
              const idx = Number(state?.activeTooltipIndex);
              if (!Number.isNaN(idx) && data[idx]) {
                onHoverPoint(data[idx]);
              }
            }}
            onMouseLeave={() => onHoverPoint(null)}
          >
            <defs>
              <linearGradient id="eleFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.45} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis
              dataKey="distKm"
              tickFormatter={(v) => `${Number(v).toFixed(1)}k`}
              stroke="#64748b"
              fontSize={11}
            />
            <YAxis
              domain={['dataMin - 10', 'dataMax + 10']}
              tickFormatter={(v) => `${Math.round(v)}m`}
              stroke="#64748b"
              fontSize={11}
            />
            <Tooltip
              contentStyle={{
                background: '#0f172a',
                border: '1px solid #334155',
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(value: any) => [`${Math.round(Number(value))} m`, 'Elevation']}
              labelFormatter={(label) => `Distance: ${Number(label).toFixed(2)} km`}
            />
            <Area
              type="monotone"
              dataKey="ele"
              stroke="#38bdf8"
              strokeWidth={2}
              fill="url(#eleFill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
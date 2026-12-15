import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
import { formatDate } from '../domain/dates';
import type { ScatterPoint, TrendPoint } from '../domain/stats';
import type { Result } from '../domain/types';
import type { WeekCalories } from '../domain/calories';

export const COLORS = { W: '#1E88E5', D: '#C7D2E0', L: '#D6274B', grid: '#DCE6F2', muted: '#5B6B85', blue: '#0057B8', blue2: '#3D7FC4', navy: '#00234C' };
const LABEL: Record<Result, string> = { W: 'Win', D: 'Draw', L: 'Loss' };
const axis = { stroke: COLORS.grid, tick: { fill: COLORS.muted, fontSize: 11, fontFamily: 'Space Mono, monospace' }, tickLine: false };

function ResultDot(props: { cx?: number; cy?: number; payload?: TrendPoint | ScatterPoint; value?: unknown }) {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined || !payload || ('personal' in payload && payload.personal === null)) return null;
  const c = COLORS[payload.result];
  return <circle cx={cx} cy={cy} r={5} fill={c} stroke="#fff" strokeWidth={2} />;
}

export function ResultLegend({ extra }: { extra?: React.ReactNode }) {
  return (
    <div className="chart-legend" aria-hidden="true">
      <span><i className="swatch" style={{ background: COLORS.W }} />Win</span>
      <span><i className="swatch" style={{ background: COLORS.D, outline: '1px solid #9aa9bd' }} />Draw</span>
      <span><i className="swatch" style={{ background: COLORS.L }} />Loss</span>
      {extra}
    </div>
  );
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <>
      <div className="chart" role="img" aria-label="Personal rating over time, with opponent rating as a dashed line">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
            <CartesianGrid stroke={COLORS.grid} vertical={false} />
            <XAxis dataKey="index" {...axis} tickFormatter={(i: number) => (data[i] ? formatDate(data[i].date, false) : '')} minTickGap={24} />
            <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} {...axis} />
            <Tooltip
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as TrendPoint | undefined;
                if (!active || !p) return null;
                return (
                  <div className="tooltip">
                    <div>{formatDate(p.date)} · {LABEL[p.result]}</div>
                    <div>Me <b>{p.personal ?? '—'}</b> · Opp <b>{p.opponent ?? '—'}</b></div>
                  </div>
                );
              }}
            />
            <Line type="monotone" dataKey="opponent" stroke={COLORS.blue2} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="personal" stroke={COLORS.navy} strokeWidth={2} dot={<ResultDot />} activeDot={{ r: 7 }} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ResultLegend
        extra={
          <>
            <span><i className="swatch" style={{ background: COLORS.navy, borderRadius: 0, height: 2, width: 16 }} />My rating</span>
            <span><i className="swatch line" />Opponent</span>
          </>
        }
      />
    </>
  );
}

export function ResultScatter({ data, xLabel, xUnit }: { data: ScatterPoint[]; xLabel: string; xUnit: string }) {
  const series = (['W', 'D', 'L'] as const).map((r) => ({ r, pts: data.filter((p) => p.result === r) }));
  return (
    <>
      <div className="chart" role="img" aria-label={`${xLabel} against personal rating`}>
        <ResponsiveContainer>
          <ScatterChart margin={{ top: 8, right: 8, bottom: 16, left: -24 }}>
            <CartesianGrid stroke={COLORS.grid} />
            <XAxis type="number" dataKey="x" name={xLabel} {...axis} label={{ value: xLabel, position: 'insideBottom', offset: -10, fill: COLORS.muted, fontSize: 11 }} allowDecimals={false} />
            <YAxis type="number" dataKey="y" domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} {...axis} />
            <ZAxis range={[70, 70]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as ScatterPoint | undefined;
                if (!active || !p) return null;
                return (
                  <div className="tooltip">
                    <div>{formatDate(p.date)} · {LABEL[p.result]}</div>
                    <div>{xLabel}: <b>{Number.isInteger(p.x) ? p.x : p.x.toFixed(2)}{xUnit}</b> · Rating <b>{p.y}</b></div>
                  </div>
                );
              }}
            />
            {series.map(({ r, pts }) => (
              <Scatter key={r} data={pts} fill={COLORS[r]} stroke="#fff" strokeWidth={2} isAnimationActive={false} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <ResultLegend />
    </>
  );
}

export function WeeklyBars({ data }: { data: WeekCalories[] }) {
  return (
    <div className="chart" role="img" aria-label="Estimated calories per week, last 12 weeks">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke={COLORS.grid} vertical={false} />
          <XAxis dataKey="weekStart" {...axis} tickFormatter={(d: string) => formatDate(d, false)} minTickGap={16} />
          <YAxis {...axis} />
          <Tooltip
            cursor={{ fill: 'rgba(0,87,184,0.06)' }}
            content={({ active, payload }) => {
              const w = payload?.[0]?.payload as WeekCalories | undefined;
              if (!active || !w) return null;
              return (
                <div className="tooltip">
                  <div>Week of {formatDate(w.weekStart)}</div>
                  <div>≈ <b>{Math.round(w.calories)}</b> kcal · {w.matches} matches</div>
                </div>
              );
            }}
          />
          <Bar dataKey="calories" fill={COLORS.blue} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

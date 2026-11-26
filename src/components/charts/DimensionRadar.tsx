import React, { useState } from 'react';
import type { DimensionScore } from '../../types/audit';

interface DimensionRadarProps {
  dimensions: DimensionScore[];
}

export const DimensionRadar: React.FC<DimensionRadarProps> = ({ dimensions }) => {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const cx = 130;
  const cy = 112;
  const maxR = 72;
  const count = dimensions.length;

  const getPoint = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const levels = [0.25, 0.5, 0.75, 1];
  const dataPoints = dimensions.map((d, i) => getPoint(i, Math.max(0.05, d.score / 100)));
  const dataPolygon = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const activeDim = dimensions.find((d) => d.key === activeKey) ?? dimensions[0];

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          四维能力雷达
        </span>
        <span className="text-xs text-slate-400 dark:text-slate-500">悬停维度查看扣分明细</span>
      </div>

      <div className="my-1 flex flex-col items-center gap-3 sm:flex-row">
        <svg viewBox="0 0 260 224" className="h-48 w-56 shrink-0">
          {/* Reference grid polygons */}
          {levels.map((lvl) => {
            const poly = dimensions
              .map((_, i) => {
                const pt = getPoint(i, lvl);
                return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={poly}
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
                className="text-slate-200 dark:text-slate-800"
              />
            );
          })}

          {/* Axis spokes */}
          {dimensions.map((d, i) => {
            const outer = getPoint(i, 1);
            return (
              <line
                key={d.key}
                x1={cx}
                y1={cy}
                x2={outer.x}
                y2={outer.y}
                stroke="currentColor"
                strokeWidth="1"
                className="text-slate-200 dark:text-slate-800"
              />
            );
          })}

          {/* Score area polygon */}
          <polygon
            points={dataPolygon}
            fill="rgba(37, 99, 235, 0.16)"
            stroke="#2563eb"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Interactive vertices */}
          {dimensions.map((d, i) => {
            const pt = dataPoints[i];
            const isActive = activeDim?.key === d.key;
            const color =
              d.score >= 85 ? '#10b981' : d.score >= 65 ? '#2563eb' : d.score >= 45 ? '#f59e0b' : '#e11d48';
            return (
              <g
                key={d.key}
                className="cursor-pointer"
                onMouseEnter={() => setActiveKey(d.key)}
                onClick={() => setActiveKey(d.key)}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 6 : 4.5}
                  fill={color}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              </g>
            );
          })}

          {/* Labels positioned around the 4 cardinal axes */}
          {dimensions.map((d, i) => {
            const labelPos = [
              { x: cx, y: 20, anchor: 'middle' as const },
              { x: 248, y: cy + 4, anchor: 'end' as const },
              { x: cx, y: 212, anchor: 'middle' as const },
              { x: 12, y: cy + 4, anchor: 'start' as const },
            ][i] ?? { x: cx, y: cy, anchor: 'middle' as const };
            const isActive = activeDim?.key === d.key;
            return (
              <g
                key={`lbl-${d.key}`}
                className="cursor-pointer"
                onMouseEnter={() => setActiveKey(d.key)}
                onClick={() => setActiveKey(d.key)}
              >
                <text
                  x={labelPos.x}
                  y={labelPos.y}
                  textAnchor={labelPos.anchor}
                  className={`text-[11px] font-medium ${
                    isActive
                      ? 'fill-blue-600 font-semibold dark:fill-blue-400'
                      : 'fill-slate-600 dark:fill-slate-300'
                  }`}
                >
                  {d.label} ({d.score})
                </text>
              </g>
            );
          })}
        </svg>

        {/* Dimension quick list & deduction preview */}
        <div className="flex w-full flex-1 flex-col gap-2">
          {dimensions.map((dim) => {
            const selected = activeDim?.key === dim.key;
            const barColor =
              dim.score >= 85
                ? 'bg-emerald-500'
                : dim.score >= 65
                  ? 'bg-blue-500'
                  : dim.score >= 45
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
            return (
              <button
                key={dim.key}
                type="button"
                onMouseEnter={() => setActiveKey(dim.key)}
                onClick={() => setActiveKey(dim.key)}
                className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                  selected
                    ? 'border-blue-300 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/30'
                    : 'border-slate-100 bg-slate-50/70 hover:border-slate-200 dark:border-slate-800 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {dim.label}
                    <span className="ml-1.5 text-[11px] text-slate-400">
                      {Math.round(dim.weight * 100)}%
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                    {dim.score}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                  <div
                    className={`h-full rounded-full ${barColor}`}
                    style={{ width: `${dim.score}%`, transition: 'width 400ms ease' }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {activeDim && (
        <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <div className="font-medium text-slate-800 dark:text-slate-100">
            {activeDim.label}：{activeDim.summary}
          </div>
          {activeDim.deductions.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {activeDim.deductions.slice(0, 3).map((d, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[11px] text-rose-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-rose-400 dark:ring-slate-700"
                >
                  -{d.points} {d.reason}
                </span>
              ))}
            </div>
          ) : (
            <div className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
              该维度无扣分项
            </div>
          )}
        </div>
      )}
    </div>
  );
};

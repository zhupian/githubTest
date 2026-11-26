import React from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { AuditReport } from '../../types/audit';

interface ScoreGaugeProps {
  report: AuditReport;
}

const GRADE_TONES: Record<
  AuditReport['grade'],
  {
    stroke: string;
    text: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  A: {
    stroke: '#10b981',
    text: 'text-emerald-600 dark:text-emerald-400',
    badge:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    icon: ShieldCheck,
  },
  B: {
    stroke: '#2563eb',
    text: 'text-blue-600 dark:text-blue-400',
    badge:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    icon: ShieldCheck,
  },
  C: {
    stroke: '#f59e0b',
    text: 'text-amber-600 dark:text-amber-400',
    badge:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    icon: AlertTriangle,
  },
  D: {
    stroke: '#e11d48',
    text: 'text-rose-600 dark:text-rose-400',
    badge:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    icon: ShieldAlert,
  },
};

const GAUGE_CX = 100;
const GAUGE_BASE_Y = 104;
const GAUGE_RADIUS = 78;
const GAUGE_STROKE_WIDTH = 14;
const GAUGE_ARC_PATH = `M ${GAUGE_CX - GAUGE_RADIUS} ${GAUGE_BASE_Y} A ${GAUGE_RADIUS} ${GAUGE_RADIUS} 0 0 1 ${GAUGE_CX + GAUGE_RADIUS} ${GAUGE_BASE_Y}`;

export const ScoreGauge: React.FC<ScoreGaugeProps> = ({ report }) => {
  const { overallScore, rawWeightedScore, cappedByCritical, capReason, grade, readinessLabel } =
    report;

  const circumference = Math.PI * GAUGE_RADIUS;
  const clamped = Math.max(0, Math.min(100, overallScore));
  const dashOffset = circumference * (1 - clamped / 100);

  const tone = GRADE_TONES[grade];
  const StatusIcon = tone.icon;
  const wasActuallyLowered = rawWeightedScore > overallScore;

  return (
    <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex w-full items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          接入就绪度总分
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tone.badge}`}
        >
          <StatusIcon className="h-3.5 w-3.5" />
          {grade} 级 · {readinessLabel}
        </span>
      </div>

      <div className="relative my-2 flex flex-col items-center">
        <svg viewBox="0 0 200 120" className="h-36 w-56 overflow-visible">
          <path
            d={GAUGE_ARC_PATH}
            fill="none"
            stroke="currentColor"
            strokeWidth={GAUGE_STROKE_WIDTH}
            strokeLinecap="round"
            className="text-slate-100 dark:text-slate-800"
          />
          <path
            d={GAUGE_ARC_PATH}
            fill="none"
            stroke={tone.stroke}
            strokeWidth={GAUGE_STROKE_WIDTH}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
          <text x="16" y="118" className="fill-slate-400 text-[9px] font-medium">
            0
          </text>
          <text x="95" y="16" className="fill-slate-400 text-[9px] font-medium">
            50
          </text>
          <text x="172" y="118" className="fill-slate-400 text-[9px] font-medium">
            100
          </text>
        </svg>

        <div className="-mt-16 flex flex-col items-center">
          <div className={`text-5xl font-bold tracking-tight tabular-nums ${tone.text}`}>
            {overallScore}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">满分 100 分</div>
        </div>
      </div>

      {cappedByCritical ? (
        <div className="mt-3 w-full rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs leading-relaxed text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          <div className="font-semibold">
            {wasActuallyLowered
              ? `已触发高危熔断（加权原分 ${rawWeightedScore} → 封顶 ${overallScore}）`
              : `触发高危阻断（加权得分 ${rawWeightedScore} 分）`}
          </div>
          <div className="mt-0.5 text-rose-600/90 dark:text-rose-300/80">{capReason}</div>
        </div>
      ) : (
        <div className="mt-3 w-full rounded-xl bg-slate-50 px-3 py-2 text-center text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          四维加权得分 {rawWeightedScore} 分，未触发高危安全熔断
        </div>
      )}
    </div>
  );
};

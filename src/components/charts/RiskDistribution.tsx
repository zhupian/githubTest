import React from 'react';
import type { AuditReport, RiskCategory, Severity } from '../../types/audit';

interface RiskDistributionProps {
  report: AuditReport;
  onSelectFilter: (filter: { severity?: Severity | 'all'; category?: RiskCategory | 'all' }) => void;
}

const SEVERITIES: Array<{
  key: Severity;
  label: string;
  bar: string;
  chip: string;
}> = [
  {
    key: 'critical',
    label: '高危阻断',
    bar: 'bg-rose-600',
    chip: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  },
  {
    key: 'high',
    label: '高风险',
    bar: 'bg-orange-500',
    chip: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
  },
  {
    key: 'medium',
    label: '中风险',
    bar: 'bg-amber-400',
    chip: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  {
    key: 'low',
    label: '低风险',
    bar: 'bg-slate-400',
    chip: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
];

const CATEGORIES: Array<{ key: RiskCategory; label: string; bar: string }> = [
  { key: 'secrets', label: '密钥与敏感信息', bar: 'bg-rose-500' },
  { key: 'windows', label: 'Windows 专用脚本', bar: 'bg-amber-500' },
  { key: 'paths', label: '硬编码路径', bar: 'bg-indigo-500' },
  { key: 'completeness', label: '工程完整度缺口', bar: 'bg-sky-500' },
];

export const RiskDistribution: React.FC<RiskDistributionProps> = ({ report, onSelectFilter }) => {
  const total = report.findings.length;
  const sevCounts: Record<Severity, number> = {
    critical: report.stats.critical,
    high: report.stats.high,
    medium: report.stats.medium,
    low: report.stats.low,
  };

  const catCounts: Record<RiskCategory, number> = {
    secrets: report.findings.filter((f) => f.category === 'secrets').length,
    windows: report.findings.filter((f) => f.category === 'windows').length,
    paths: report.findings.filter((f) => f.category === 'paths').length,
    completeness: report.findings.filter((f) => f.category === 'completeness').length,
  };

  const maxCat = Math.max(1, ...Object.values(catCounts));

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          风险等级与类别分布
        </span>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          共检出 {total} 项
        </span>
      </div>

      {/* Stacked severity bar */}
      <div className="mt-4">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          {total === 0 ? (
            <div className="h-full w-full bg-emerald-500" />
          ) : (
            SEVERITIES.map((s) => {
              const count = sevCounts[s.key];
              if (count === 0) return null;
              return (
                <button
                  key={s.key}
                  type="button"
                  title={`${s.label}: ${count}`}
                  onClick={() => onSelectFilter({ severity: s.key, category: 'all' })}
                  className={`${s.bar} h-full transition-opacity hover:opacity-85`}
                  style={{ width: `${(count / total) * 100}%` }}
                />
              );
            })
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SEVERITIES.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelectFilter({ severity: s.key, category: 'all' })}
              className={`flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-xs transition hover:shadow-xs ${s.chip}`}
            >
              <span>{s.label}</span>
              <span className="font-bold tabular-nums">{sevCounts[s.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Category bars */}
      <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        {CATEGORIES.map((cat) => {
          const count = catCounts[cat.key];
          const pct = count === 0 ? 0 : Math.max(8, Math.round((count / maxCat) * 100));
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => onSelectFilter({ category: cat.key, severity: 'all' })}
              className="group block w-full text-left"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 group-hover:text-blue-600 dark:text-slate-300 dark:group-hover:text-blue-400">
                  {cat.label}
                </span>
                <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {count} 项
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${count === 0 ? 'bg-emerald-400/50' : cat.bar}`}
                  style={{ width: `${count === 0 ? 0 : pct}%`, transition: 'width 400ms ease' }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

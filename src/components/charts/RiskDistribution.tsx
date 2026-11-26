import React, { useMemo } from 'react';
import {
  CATEGORY_META,
  CATEGORY_ORDER_LIST,
  SEVERITY_META,
  SEVERITY_ORDER_LIST,
} from '../../data/riskMeta';
import type { AuditReport, RiskCategory, Severity } from '../../types/audit';

interface RiskDistributionProps {
  report: AuditReport;
  onSelectFilter: (filter: { severity?: Severity | 'all'; category?: RiskCategory | 'all' }) => void;
}

export const RiskDistribution: React.FC<RiskDistributionProps> = ({ report, onSelectFilter }) => {
  const total = report.findings.length;
  const sevCounts: Record<Severity, number> = {
    critical: report.stats.critical,
    high: report.stats.high,
    medium: report.stats.medium,
    low: report.stats.low,
  };

  const catCounts = useMemo<Record<RiskCategory, number>>(
    () =>
      report.findings.reduce<Record<RiskCategory, number>>(
        (acc, f) => {
          acc[f.category] += 1;
          return acc;
        },
        { secrets: 0, windows: 0, paths: 0, completeness: 0 },
      ),
    [report.findings],
  );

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
            SEVERITY_ORDER_LIST.map((sevKey) => {
              const count = sevCounts[sevKey];
              if (count === 0) return null;
              const meta = SEVERITY_META[sevKey];
              return (
                <button
                  key={sevKey}
                  type="button"
                  title={`${meta.label}: ${count}`}
                  onClick={() => onSelectFilter({ severity: sevKey, category: 'all' })}
                  className={`${meta.bar} h-full transition-opacity hover:opacity-85`}
                  style={{ width: `${(count / total) * 100}%` }}
                />
              );
            })
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SEVERITY_ORDER_LIST.map((sevKey) => {
            const meta = SEVERITY_META[sevKey];
            return (
              <button
                key={sevKey}
                type="button"
                onClick={() => onSelectFilter({ severity: sevKey, category: 'all' })}
                className={`flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-xs transition hover:shadow-xs ${meta.chip}`}
              >
                <span>{meta.label}</span>
                <span className="font-bold tabular-nums">{sevCounts[sevKey]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category bars */}
      <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        {CATEGORY_ORDER_LIST.map((catKey) => {
          const meta = CATEGORY_META[catKey];
          const count = catCounts[catKey];
          const pct = count === 0 ? 0 : Math.max(8, Math.round((count / maxCat) * 100));
          return (
            <button
              key={catKey}
              type="button"
              onClick={() => onSelectFilter({ category: catKey, severity: 'all' })}
              className="group block w-full text-left"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 group-hover:text-blue-600 dark:text-slate-300 dark:group-hover:text-blue-400">
                  {meta.label}
                </span>
                <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {count} 项
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${meta.bar}`}
                  style={{ width: `${pct}%`, transition: 'width 400ms ease' }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

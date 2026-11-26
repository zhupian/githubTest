import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  KeyRound,
  Monitor,
  FolderTree,
  FileWarning,
  Search,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import type { Finding, RiskCategory, Severity } from '../types/audit';

interface RiskExplorerProps {
  findings: Finding[];
  severityFilter: Severity | 'all';
  categoryFilter: RiskCategory | 'all';
  onChangeSeverity: (sev: Severity | 'all') => void;
  onChangeCategory: (cat: RiskCategory | 'all') => void;
}

const SEV_META: Record<Severity, { label: string; badge: string }> = {
  critical: {
    label: '高危阻断',
    badge: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800',
  },
  high: {
    label: '高风险',
    badge: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800',
  },
  medium: {
    label: '中风险',
    badge: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800',
  },
  low: {
    label: '低风险',
    badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

const CAT_META: Record<
  RiskCategory,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  secrets: { label: '密钥安全', icon: KeyRound },
  windows: { label: 'Windows 脚本', icon: Monitor },
  paths: { label: '硬编码路径', icon: FolderTree },
  completeness: { label: '工程完整度', icon: FileWarning },
};

export const RiskExplorer: React.FC<RiskExplorerProps> = ({
  findings,
  severityFilter,
  categoryFilter,
  onChangeSeverity,
  onChangeCategory,
}) => {
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    findings.slice(0, 3).forEach((f) => initial.add(f.id));
    return initial;
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        (f.filePath ?? '').toLowerCase().includes(q) ||
        f.ruleId.toLowerCase().includes(q)
      );
    });
  }, [findings, severityFilter, categoryFilter, query]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section
      id="risk-explorer"
      className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            主要风险清单与代码定位
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            所有敏感密钥片段均已强制脱敏展示，点击任意条目查看上下文与修复建议
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文件路径、规则或关键字..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Filter bars */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'critical', 'high', 'medium', 'low'] as const).map((sev) => {
            const active = severityFilter === sev;
            const count =
              sev === 'all' ? findings.length : findings.filter((f) => f.severity === sev).length;
            return (
              <button
                key={sev}
                type="button"
                onClick={() => onChangeSeverity(sev)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {sev === 'all' ? '全部等级' : SEV_META[sev].label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'secrets', 'windows', 'paths', 'completeness'] as const).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onChangeCategory(cat)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {cat === 'all' ? '全部分类' : CAT_META[cat].label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Findings List */}
      <div className="mt-3 space-y-2">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-10 text-center dark:border-slate-800">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              {findings.length === 0 ? '太棒了，未检出任何风险告警' : '当前筛选条件下没有匹配的风险项'}
            </p>
            {(severityFilter !== 'all' || categoryFilter !== 'all' || query) && (
              <button
                type="button"
                onClick={() => {
                  onChangeSeverity('all');
                  onChangeCategory('all');
                  setQuery('');
                }}
                className="mt-2 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                重置全部筛选条件
              </button>
            )}
          </div>
        ) : (
          filtered.map((finding) => {
            const expanded = expandedIds.has(finding.id);
            const sevMeta = SEV_META[finding.severity];
            const catMeta = CAT_META[finding.category];
            const CatIcon = catMeta.icon;

            return (
              <div
                key={finding.id}
                className="overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/40 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/30 dark:hover:border-slate-700"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(finding.id)}
                  className="flex w-full items-start gap-3 px-3.5 py-3 text-left"
                >
                  <span className="mt-0.5 text-slate-400">
                    {expanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sevMeta.badge}`}
                      >
                        {sevMeta.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <CatIcon className="h-3 w-3" />
                        {catMeta.label}
                      </span>
                      {finding.isDocOrTest && (
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
                          文档/测试降权
                        </span>
                      )}
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {finding.title}
                      </span>
                    </div>

                    {finding.filePath && (
                      <div className="mt-1 flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                        <span className="truncate">
                          {finding.filePath}
                          {finding.lineNumber ? `:${finding.lineNumber}` : ''}
                        </span>
                        <span className="text-[10px] text-slate-400">[{finding.ruleId}]</span>
                      </div>
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-slate-200/70 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/70">
                    <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                      {finding.description}
                    </p>

                    {finding.snippet && (
                      <div className="mt-2.5 overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] leading-relaxed text-slate-100 dark:bg-slate-950">
                        <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {finding.filePath}
                            {finding.lineNumber ? ` · 第 ${finding.lineNumber} 行` : ''}
                          </span>
                          {finding.category === 'secrets' && (
                            <span className="text-emerald-400">已脱敏</span>
                          )}
                        </div>
                        <pre className="whitespace-pre-wrap break-all">{finding.snippet}</pre>
                      </div>
                    )}

                    <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                      <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div className="leading-relaxed">
                        <span className="font-semibold">修复建议：</span>
                        {finding.suggestion}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};

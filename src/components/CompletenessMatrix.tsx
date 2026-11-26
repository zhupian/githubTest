import React from 'react';
import { CheckCircle2, AlertCircle, XCircle, FileText, Package, Terminal } from 'lucide-react';
import type { AuditReport, CompletenessCheckItem } from '../types/audit';

interface CompletenessMatrixProps {
  report: AuditReport;
}

const GROUP_META: Record<
  CompletenessCheckItem['group'],
  { title: string; icon: React.ComponentType<{ className?: string }> }
> = {
  readme: { title: 'README 与接入文档', icon: FileText },
  dependencies: { title: '依赖清单与版本锁', icon: Package },
  startup: { title: '启动脚本与环境模板', icon: Terminal },
};

export const CompletenessMatrix: React.FC<CompletenessMatrixProps> = ({ report }) => {
  const groups: CompletenessCheckItem['group'][] = ['readme', 'dependencies', 'startup'];

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            工程完整度检查矩阵
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            识别 README 要素、多语言依赖清单、锁文件与跨平台启动脚本覆盖度
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {report.stats.detectedStacks.length > 0 ? (
            report.stats.detectedStacks.map((stack) => (
              <span
                key={stack}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {stack}
              </span>
            ))
          ) : (
            <span className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-600 dark:bg-rose-950/50 dark:text-rose-300">
              未识别语言栈
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-3.5 md:grid-cols-3">
        {groups.map((groupKey) => {
          const meta = GROUP_META[groupKey];
          const Icon = meta.icon;
          const items = report.completenessItems.filter((i) => i.group === groupKey);

          return (
            <div
              key={groupKey}
              className="flex flex-col rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                {meta.title}
              </div>

              <div className="mt-3 space-y-2.5">
                {items.map((item) => {
                  const StatusIcon =
                    item.status === 'pass'
                      ? CheckCircle2
                      : item.status === 'warn'
                        ? AlertCircle
                        : XCircle;
                  const iconColor =
                    item.status === 'pass'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : item.status === 'warn'
                        ? 'text-amber-500 dark:text-amber-400'
                        : 'text-rose-500 dark:text-rose-400';

                  return (
                    <div
                      key={item.key}
                      className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-700/70"
                    >
                      <div className="flex items-start gap-2">
                        <StatusIcon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {item.label}
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            {item.detail}
                          </p>
                          {item.matchedFiles.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {item.matchedFiles.slice(0, 3).map((file) => (
                                <span
                                  key={file}
                                  className="max-w-full truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                  title={file}
                                >
                                  {file}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

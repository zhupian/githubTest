import React from 'react';
import { Clock, Trash2, X, Github, FolderOpen, FileArchive, Sparkles } from 'lucide-react';
import type { AuditReport } from '../types/audit';

interface HistoryDrawerProps {
  open: boolean;
  history: AuditReport[];
  activeReportId?: string;
  onClose: () => void;
  onSelect: (report: AuditReport) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  open,
  history,
  activeReportId,
  onClose,
  onSelect,
  onDelete,
  onClear,
}) => {
  if (!open) return null;

  const getSourceIcon = (type: AuditReport['repo']['sourceType']) => {
    switch (type) {
      case 'github':
        return Github;
      case 'local-folder':
        return FolderOpen;
      case 'zip':
        return FileArchive;
      default:
        return Sparkles;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-sm flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              本地体检历史（{history.length}）
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="text-xs text-rose-600 hover:underline dark:text-rose-400"
              >
                清空
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {history.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              暂无本地扫描记录，完成一次仓库体检后将自动缓存于此。
            </div>
          ) : (
            history.map((item) => {
              const Icon = getSourceIcon(item.repo.sourceType);
              const isActive = item.id === activeReportId;
              const badgeColor =
                item.grade === 'A'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  : item.grade === 'B'
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                    : item.grade === 'C'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300';

              return (
                <div
                  key={item.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                    isActive
                      ? 'border-blue-400 bg-blue-50/70 dark:border-blue-700 dark:bg-blue-950/30'
                      : 'border-slate-200/80 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {item.repo.fullName}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${badgeColor}`}>
                        {item.overallScore}分 · {item.grade}
                      </span>
                      <span>
                        {new Date(item.repo.scannedAt).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    className="rounded-lg p-1.5 text-slate-400 opacity-70 hover:bg-rose-50 hover:text-rose-600 hover:opacity-100 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    title="删除记录"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

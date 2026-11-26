import React, { useRef, useState } from 'react';
import {
  FolderOpen,
  FileArchive,
  Github,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { OFFLINE_PRESETS } from '../data/presets';
import type { PresetRepoMeta, ScanProgress } from '../types/audit';

type TabMode = 'github' | 'offline' | 'presets';

interface InputPanelProps {
  scanning: boolean;
  progress: ScanProgress;
  error: string | null;
  onScanGitHub: (url: string, options: { token?: string; maxFiles: number }) => void;
  onScanFolder: (files: FileList) => void;
  onScanZip: (file: File) => void;
  onSelectPreset: (preset: PresetRepoMeta) => void;
  onCancel: () => void;
}

export const InputPanel: React.FC<InputPanelProps> = ({
  scanning,
  progress,
  error,
  onScanGitHub,
  onScanFolder,
  onScanZip,
  onSelectPreset,
  onCancel,
}) => {
  const [tab, setTab] = useState<TabMode>('github');
  const [repoUrl, setRepoUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [githubToken, setGithubToken] = useState('');
  const [maxFiles, setMaxFiles] = useState(120);
  const [dragOver, setDragOver] = useState(false);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim() || scanning) return;
    onScanGitHub(repoUrl.trim(), { token: githubToken.trim() || undefined, maxFiles });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (scanning) return;
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
      onScanZip(files[0]);
    } else {
      onScanFolder(files);
    }
  };

  const progressPct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-white">
            Git 仓库接入体检
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            纯浏览器端本地分析，零后端依赖。一键识别工程完整度、Windows 脚本、硬编码路径与密钥泄露风险。
          </p>
        </div>

        {/* Mode switch tabs */}
        <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'github' as const, label: 'GitHub 链接', icon: Github },
            { id: 'offline' as const, label: '本地目录 / ZIP', icon: FolderOpen },
            { id: 'presets' as const, label: '离线示例', icon: Sparkles },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: GitHub URL */}
      {tab === 'github' && (
        <form onSubmit={handleSubmit} className="mt-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Github className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="输入 GitHub 公开仓库链接或 owner/repo，例如 https://github.com/expressjs/express"
                disabled={scanning}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:focus:bg-slate-900"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition ${
                  showAdvanced
                    ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
                title="配置可选 Token 与扫描上限"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                高级
              </button>

              {scanning ? (
                <button
                  type="button"
                  onClick={onCancel}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-rose-700"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  停止
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!repoUrl.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  开始体检
                </button>
              )}
            </div>
          </div>

          {showAdvanced && (
            <div className="mt-3 grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  GitHub Token（可选，突破匿名 60 次/小时限流）
                </label>
                <input
                  type="password"
                  value={githubToken}
                  onChange={(e) => setGithubToken(e.target.value)}
                  placeholder="ghp_...（仅保存在当前页面内存）"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  高优先级内容扫描上限：{maxFiles} 个文件
                </label>
                <input
                  type="range"
                  min={40}
                  max={240}
                  step={20}
                  value={maxFiles}
                  onChange={(e) => setMaxFiles(Number(e.target.value))}
                  className="mt-2.5 w-full accent-blue-600"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>40（极速）</span>
                  <span>120（推荐）</span>
                  <span>240（深度）</span>
                </div>
              </div>
            </div>
          )}

          {/* Quick offline presets strip right under input */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>无网或快速体验：</span>
            {OFFLINE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={scanning}
                onClick={() => onSelectPreset(preset)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    preset.badgeTone === 'emerald'
                      ? 'bg-emerald-500'
                      : preset.badgeTone === 'amber'
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                  }`}
                />
                {preset.title}
              </button>
            ))}
          </div>
        </form>
      )}

      {/* Tab 2: Local Folder / ZIP */}
      {tab === 'offline' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            dragOver
              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/30'
          }`}
        >
          <Upload className="h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-100">
            完全离线体检：选择本地仓库文件夹或拖拽 .zip 压缩包
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            所有文件均在当前浏览器内存解析，不会上传到任何服务器，自动跳过 node_modules 与 .git
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={scanning}
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
            >
              <FolderOpen className="h-4 w-4" />
              选择本地项目文件夹
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => zipInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileArchive className="h-4 w-4" />
              上传仓库 ZIP 包
            </button>
          </div>

          <input
            ref={folderInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onScanFolder(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onScanZip(file);
                e.target.value = '';
              }
            }}
          />
        </div>
      )}

      {/* Tab 3: Built-in Offline Presets */}
      {tab === 'presets' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {OFFLINE_PRESETS.map((preset) => {
            const badgeStyle =
              preset.badgeTone === 'emerald'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                : preset.badgeTone === 'amber'
                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
            return (
              <button
                key={preset.id}
                type="button"
                disabled={scanning}
                onClick={() => onSelectPreset(preset)}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-blue-400 hover:bg-white hover:shadow-xs dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-700 dark:hover:bg-slate-800"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {preset.title}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle}`}>
                      {preset.badge}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {preset.subtitle}
                  </p>
                </div>
                <div className="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400">
                  立即运行离线体检 →
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Progress Bar */}
      {scanning && (
        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900/60 dark:bg-blue-950/30">
          <div className="flex items-center justify-between text-xs font-medium text-blue-800 dark:text-blue-200">
            <span>{progress.message || '正在分析...'}</span>
            {progress.total > 0 && <span className="tabular-nums">{progressPct}%</span>}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-200"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}
    </section>
  );
};

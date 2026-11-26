import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Moon,
  Sun,
  Wifi,
  WifiOff,
  FolderGit2,
  Monitor,
  FolderTree,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';
import { runRepositoryAudit } from './core/auditEngine';
import { fetchGitHubRepository } from './services/githubIngestor';
import {
  ingestLocalFolder,
  ingestZipArchive,
  type LocalFileItem,
} from './services/localIngestor';
import type {
  AiReviewResult,
  AuditReport,
  PresetRepoMeta,
  RepoSnapshot,
  RiskCategory,
  ScanProgress,
  Severity,
} from './types/audit';
import { downloadJsonReport, downloadMarkdownReport } from './utils/exportReport';
import {
  clearHistory,
  deleteHistoryItem,
  loadHistory,
  loadTheme,
  saveReportToHistory,
  saveTheme,
} from './utils/storage';
import { InputPanel } from './components/InputPanel';
import { ScoreGauge } from './components/charts/ScoreGauge';
import { DimensionRadar } from './components/charts/DimensionRadar';
import { RiskDistribution } from './components/charts/RiskDistribution';
import { CompletenessMatrix } from './components/CompletenessMatrix';
import { RiskExplorer } from './components/RiskExplorer';
import { AiAdvisorPanel } from './components/AiAdvisorPanel';
import { HistoryDrawer } from './components/HistoryDrawer';

const IDLE_PROGRESS: ScanProgress = {
  stage: 'idle',
  message: '',
  current: 0,
  total: 0,
};

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<'light' | 'dark'>(loadTheme);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [history, setHistory] = useState<AuditReport[]>(loadHistory);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [report, setReport] = useState<AuditReport | null>(() => history[0] ?? null);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress>(IDLE_PROGRESS);
  const [error, setError] = useState<string | null>(null);

  const [severityFilter, setSeverityFilter] = useState<Severity | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<RiskCategory | 'all'>('all');

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const commitReport = (nextReport: AuditReport) => {
    setReport(nextReport);
    setSeverityFilter('all');
    setCategoryFilter('all');
    setHistory(saveReportToHistory(nextReport));
  };

  const runScan = async (
    ingest: (signal: AbortSignal) => Promise<RepoSnapshot>,
    fallbackMessage: string,
  ) => {
    setError(null);
    setScanning(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const snapshot = await ingest(controller.signal);
      if (controller.signal.aborted) return;

      setProgress({
        stage: 'analyzing',
        message: '正在执行四维体检与评分计算...',
        current: 1,
        total: 1,
      });
      await yieldToBrowser();
      if (controller.signal.aborted) return;

      const result = runRepositoryAudit(snapshot);
      commitReport(result);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : fallbackMessage);
      }
    } finally {
      setScanning(false);
      setProgress(IDLE_PROGRESS);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleScanGitHub = (url: string, options: { token?: string; maxFiles: number }) => {
    void runScan(
      (signal) =>
        fetchGitHubRepository(url, {
          token: options.token,
          maxContentFiles: options.maxFiles,
          signal,
          onProgress: setProgress,
        }),
      '扫描仓库失败',
    );
  };

  const handleScanFolder = (files: FileList | LocalFileItem[]) => {
    void runScan(
      (signal) =>
        ingestLocalFolder(files, {
          signal,
          onProgress: setProgress,
        }),
      '读取本地目录失败',
    );
  };

  const handleScanZip = (file: File) => {
    void runScan(
      (signal) =>
        ingestZipArchive(file, {
          signal,
          onProgress: setProgress,
        }),
      '解压或分析 ZIP 失败',
    );
  };

  const handleSelectPreset = (preset: PresetRepoMeta) => {
    setError(null);
    const freshSnapshot = {
      ...preset.snapshot,
      id: `${preset.id}-${Date.now()}`,
      scannedAt: new Date().toISOString(),
    };
    const result = runRepositoryAudit(freshSnapshot);
    commitReport(result);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleSaveAiReview = (review: AiReviewResult) => {
    if (!report) return;
    const updated: AuditReport = { ...report, aiReview: review };
    setReport(updated);
    setHistory(saveReportToHistory(updated));
  };

  const handleSelectFilterAndScroll = (filter: {
    severity?: Severity | 'all';
    category?: RiskCategory | 'all';
  }) => {
    if (filter.severity) setSeverityFilter(filter.severity);
    if (filter.category) setCategoryFilter(filter.category);
    document.getElementById('risk-explorer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                  RepoCheckup
                </span>
                <span className="hidden rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline dark:bg-slate-800 dark:text-slate-300">
                  无后端离线版
                </span>
              </div>
              <div className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                Git 仓库接入体检与安全风险评估台
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium md:inline-flex ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
              }`}
              title={isOnline ? '当前可在线直连 GitHub 或离线上传' : '当前离线，可使用本地目录 / ZIP 或内置示例'}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isOnline ? '在线 / 离线双模就绪' : '离线模式运行中'}
            </span>

            {report && (
              <>
                <button
                  type="button"
                  onClick={() => downloadMarkdownReport(report)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="导出 Markdown 报告"
                >
                  <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="hidden sm:inline">导出 MD</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadJsonReport(report)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="导出 JSON 报告"
                >
                  <FileJson className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span className="hidden sm:inline">JSON</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Clock className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">历史</span>
              {history.length > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {history.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              title="切换浅色/深色主题"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <InputPanel
          scanning={scanning}
          progress={progress}
          error={error}
          onScanGitHub={handleScanGitHub}
          onScanFolder={handleScanFolder}
          onScanZip={handleScanZip}
          onSelectPreset={handleSelectPreset}
          onCancel={handleCancel}
        />

        {report ? (
          <>
            {/* Active Repository Metadata Banner */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <FolderGit2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                      {report.repo.fullName}
                    </span>
                    {report.repo.branch && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {report.repo.branch}
                      </span>
                    )}
                    {report.repo.repoUrl && report.repo.sourceType === 'github' && (
                      <a
                        href={report.repo.repoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-xs text-blue-600 hover:underline dark:text-blue-400"
                      >
                        GitHub
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      目录树共 <strong className="text-slate-700 dark:text-slate-200">{report.repo.totalFiles}</strong> 个文件
                    </span>
                    <span>
                      深度扫描 <strong className="text-slate-700 dark:text-slate-200">{report.repo.scannedContentFiles}</strong> 个核心文本文件
                    </span>
                    {report.repo.treeTruncated && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-3 w-3" />
                        超大仓库目录树已截断
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectFilterAndScroll({ category: 'secrets', severity: 'all' })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    report.stats.secretFiles.length > 0
                      ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  敏感风险文件 {report.stats.secretFiles.length}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFilterAndScroll({ category: 'windows', severity: 'all' })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    report.stats.windowsScripts.length > 0
                      ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  Win 脚本 {report.stats.windowsScripts.length}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFilterAndScroll({ category: 'paths', severity: 'all' })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    report.stats.hardcodedPathFiles.length > 0
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300'
                  }`}
                >
                  <FolderTree className="h-3.5 w-3.5" />
                  硬编码路径文件 {report.stats.hardcodedPathFiles.length}
                </button>
              </div>
            </section>

            {/* Charts Row */}
            <section className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-3">
                <ScoreGauge report={report} />
              </div>
              <div className="lg:col-span-5">
                <DimensionRadar dimensions={report.dimensions} />
              </div>
              <div className="lg:col-span-4">
                <RiskDistribution report={report} onSelectFilter={handleSelectFilterAndScroll} />
              </div>
            </section>

            {/* Completeness Matrix */}
            <CompletenessMatrix report={report} />

            {/* Risk Explorer */}
            <RiskExplorer
              key={report.id}
              findings={report.findings}
              severityFilter={severityFilter}
              categoryFilter={categoryFilter}
              onChangeSeverity={setSeverityFilter}
              onChangeCategory={setCategoryFilter}
            />

            {/* Offline & AI Advisor */}
            <AiAdvisorPanel report={report} onSaveAiReview={handleSaveAiReview} />
          </>
        ) : (
          <section className="rounded-2xl border border-dashed border-slate-300/90 bg-white/60 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Download className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
              输入 GitHub 链接，或直接点击上方离线示例开始体检
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              支持浏览器直连 GitHub 公开仓库、上传本地项目文件夹或 ZIP 压缩包离线分析。所有敏感凭据扫描均在本地完成并自动脱敏展示。
            </p>
          </section>
        )}
      </main>

      <HistoryDrawer
        open={historyOpen}
        history={history}
        activeReportId={report?.id}
        onClose={() => setHistoryOpen(false)}
        onSelect={(item) => {
          setReport(item);
          setSeverityFilter('all');
          setCategoryFilter('all');
        }}
        onDelete={(id) => setHistory(deleteHistoryItem(id))}
        onClear={() => setHistory(clearHistory())}
      />
    </div>
  );
};

export default App;

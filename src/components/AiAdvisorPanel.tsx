import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
  Square,
  AlertOctagon,
  Sliders,
} from 'lucide-react';
import { AI_PROVIDER_PRESETS, streamAiReview } from '../services/aiAdvisor';
import type { ActionStep, AiProviderConfig, AiReviewResult, AuditReport } from '../types/audit';
import { loadAiSettings, saveAiSettings } from '../utils/storage';

interface AiAdvisorPanelProps {
  report: AuditReport;
  onSaveAiReview: (review: AiReviewResult) => void;
}

const PRIO_TONE: Record<ActionStep['priority'], string> = {
  P0: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  P1: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  P2: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

/** Lightweight safe Markdown block renderer (no raw HTML injection). */
const SimpleMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  const renderInline = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold text-slate-900 dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={i}
            className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        inCode = false;
        blocks.push(
          <pre
            key={`code-${idx}`}
            className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100 dark:bg-slate-950"
          >
            {codeLines.join('\n')}
          </pre>,
        );
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    const trimmed = line.trim();
    if (!trimmed) return;

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4 key={idx} className="mt-3 text-xs font-bold text-slate-900 dark:text-white">
          {renderInline(trimmed.slice(4))}
        </h4>,
      );
    } else if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3 key={idx} className="mt-3.5 text-sm font-bold text-slate-900 dark:text-white">
          {renderInline(trimmed.slice(3))}
        </h3>,
      );
    } else if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2 key={idx} className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
          {renderInline(trimmed.slice(2))}
        </h2>,
      );
    } else if (/^[-*]\s+/.test(trimmed)) {
      blocks.push(
        <div
          key={idx}
          className="mt-1 flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
        >
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
          <span>{renderInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
        </div>,
      );
    } else {
      blocks.push(
        <p key={idx} className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          {renderInline(trimmed)}
        </p>,
      );
    }
  });

  if (inCode && codeLines.length > 0) {
    blocks.push(
      <pre
        key="code-tail"
        className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100"
      >
        {codeLines.join('\n')}
      </pre>,
    );
  }

  return <div>{blocks}</div>;
};

export const AiAdvisorPanel: React.FC<AiAdvisorPanelProps> = ({ report, onSaveAiReview }) => {
  const [initialSettings] = useState(loadAiSettings);
  const [config, setConfig] = useState<AiProviderConfig>({
    baseUrl: initialSettings.baseUrl,
    model: initialSettings.model,
    apiKey: initialSettings.apiKey ?? '',
  });
  const [rememberKey, setRememberKey] = useState(initialSettings.rememberKey);
  const [showConfig, setShowConfig] = useState(!report.aiReview);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeReportIdRef = useRef(report.id);

  useEffect(() => {
    activeReportIdRef.current = report.id;
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamText('');
    setError(null);
    setShowConfig(!report.aiReview);
  }, [report.id]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const matchedPreset = AI_PROVIDER_PRESETS.find((p) => p.baseUrl === config.baseUrl);
  const requiresKey = matchedPreset ? matchedPreset.requiresKey : false;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGenerate = async () => {
    setError(null);
    if (requiresKey && !config.apiKey.trim()) {
      setError(`当前服务商（${matchedPreset?.label ?? '云端模型'}）需要填写 API Key 才能调用。`);
      return;
    }

    saveAiSettings(config, rememberKey);

    const requestReportId = report.id;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamText('');

    let latestChunk = '';
    try {
      const full = await streamAiReview(
        report,
        config,
        (acc) => {
          latestChunk = acc;
          if (activeReportIdRef.current === requestReportId) {
            setStreamText(acc);
          }
        },
        controller.signal,
      );
      if (full.trim() && !controller.signal.aborted && activeReportIdRef.current === requestReportId) {
        onSaveAiReview({
          model: config.model,
          generatedAt: new Date().toISOString(),
          content: full,
        });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (latestChunk.trim() && activeReportIdRef.current === requestReportId) {
          onSaveAiReview({
            model: config.model,
            generatedAt: new Date().toISOString(),
            content: `${latestChunk}\n\n（已手动停止生成）`,
          });
        }
      } else if (activeReportIdRef.current === requestReportId) {
        setError(err instanceof Error ? err.message : 'AI 生成失败');
      }
    } finally {
      if (activeReportIdRef.current === requestReportId) {
        setStreaming(false);
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const displayedAiContent = streaming ? streamText : report.aiReview?.content ?? '';

  return (
    <section className="grid gap-4 lg:grid-cols-12">
      {/* Left: Always-available Offline Heuristic Advice */}
      <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              离线启发式接入建议
            </h2>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            零网络可用
          </span>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {report.offlineAdvice.summary}
        </p>

        {report.offlineAdvice.blockers.length > 0 && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/80 p-3 dark:border-rose-900/60 dark:bg-rose-950/40">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
              <AlertOctagon className="h-3.5 w-3.5" />
              接入阻塞项
            </div>
            <div className="mt-1.5 space-y-1 text-xs leading-relaxed text-rose-700 dark:text-rose-300/90">
              {report.offlineAdvice.blockers.map((b, i) => (
                <p key={i}>• {b}</p>
              ))}
            </div>
          </div>
        )}

        <div className="mt-3.5 space-y-2.5">
          {report.offlineAdvice.actionPlan.map((step, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${PRIO_TONE[step.priority]}`}
                >
                  {step.priority}
                </span>
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {step.title}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {step.detail}
              </p>
              {step.command && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 dark:bg-slate-950">
                  <code className="truncate">{step.command}</code>
                  <button
                    type="button"
                    onClick={() => copyText(`cmd-${idx}`, step.command!)}
                    className="shrink-0 text-slate-400 hover:text-white"
                    title="复制命令"
                  >
                    {copiedId === `cmd-${idx}` ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {report.offlineAdvice.suggestedEnvExample && (
          <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-900 p-3 text-slate-100 dark:border-slate-700 dark:bg-slate-950">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>建议自动生成的 .env.example</span>
              <button
                type="button"
                onClick={() => copyText('env-ex', report.offlineAdvice.suggestedEnvExample!)}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                {copiedId === 'env-ex' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    复制模板
                  </>
                )}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] leading-relaxed text-emerald-300">
              {report.offlineAdvice.suggestedEnvExample}
            </pre>
          </div>
        )}
      </div>

      {/* Right: Optional BYOK / Local Ollama AI Deep Review */}
      <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              AI 深度接入评审（可选加分项）
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {streaming && (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Square className="h-3 w-3 fill-current" />
                停止生成
              </button>
            )}
            <button
              type="button"
              disabled={streaming}
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Sliders className="h-3 w-3" />
              {showConfig ? '收起配置' : '接口配置'}
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>仅发送脱敏后的风险摘要与 README 节选，检出的密钥绝不传给模型；支持本地 Ollama 离线推理。</span>
        </div>

        {showConfig && (
          <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex flex-wrap gap-1.5">
              {AI_PROVIDER_PRESETS.map((preset) => {
                const active = config.baseUrl === preset.baseUrl;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const nextConfig: AiProviderConfig = {
                        baseUrl: preset.baseUrl,
                        model: preset.defaultModel,
                        apiKey: config.baseUrl === preset.baseUrl ? config.apiKey : '',
                      };
                      setConfig(nextConfig);
                      saveAiSettings(nextConfig, rememberKey);
                      setError(null);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
                    }`}
                    title={preset.hint}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  OpenAI 兼容 Base URL
                </label>
                <input
                  type="text"
                  value={config.baseUrl}
                  onChange={(e) => setConfig((p) => ({ ...p, baseUrl: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  模型名称
                </label>
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => setConfig((p) => ({ ...p, model: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-2.5">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                API Key{requiresKey ? '（必填）' : '（当前预设可留空）'}
              </label>
              <input
                type="password"
                value={config.apiKey}
                onChange={(e) => setConfig((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder={
                  requiresKey
                    ? 'sk-...（直连目标接口，不经过任何中转后端）'
                    : '本地 Ollama 无需填写 Key'
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={rememberKey}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRememberKey(next);
                    saveAiSettings(config, next);
                  }}
                  className="rounded border-slate-300 accent-indigo-600"
                />
                持久记住 Key（否则仅在当前标签页会话有效）
              </label>

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  <Square className="h-3 w-3 fill-current" />
                  停止生成
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  生成 AI 深度点评
                </button>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-3.5 flex-1 rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          {displayedAiContent ? (
            <div>
              <div className="mb-2 flex items-center justify-between border-b border-slate-200/70 pb-2 text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <span>
                  模型：{streaming ? config.model : report.aiReview?.model || config.model}
                  {streaming ? '（流式生成中...）' : ''}
                </span>
                {!streaming && (
                  <button
                    type="button"
                    onClick={() => copyText('ai-md', displayedAiContent)}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-indigo-600 dark:text-slate-300"
                  >
                    {copiedId === 'ai-md' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制内容
                      </>
                    )}
                  </button>
                )}
              </div>
              <SimpleMarkdown text={displayedAiContent} />
            </div>
          ) : (
            <div className="flex h-full min-h-36 flex-col items-center justify-center text-center">
              <Bot className="h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                尚未生成 AI 深度评审
              </p>
              <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-slate-400">
                左侧离线建议已可直接用于落地整改；如需结合大模型评估改造工时与架构建议，可配置 DeepSeek、OpenAI 或本地 Ollama 一键生成。
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

import { redactSecretsInText } from '../core/rules/secrets';
import type { AiProviderConfig, AuditReport } from '../types/audit';

export interface AiPresetOption {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiPresetOption[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    hint: '兼容 OpenAI 协议，性价比高',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    hint: '标准 OpenAI Chat Completions 接口',
  },
  {
    id: 'ollama',
    label: '本地 Ollama（完全离线）',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5-coder:7b',
    requiresKey: false,
    hint: '无需联网与 API Key，需本机运行 Ollama 并允许跨域（OLLAMA_ORIGINS=*）',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    requiresKey: true,
    hint: '统一路由多款云端模型',
  },
];

export function buildDesensitizedPrompt(report: AuditReport): string {
  const dimLines = report.dimensions
    .map((d) => `- ${d.label}（权重 ${Math.round(d.weight * 100)}%）：${d.score}/100，${d.summary}`)
    .join('\n');

  const topFindings = report.findings
    .slice(0, 18)
    .map(
      (f, idx) =>
        `${idx + 1}. [${f.severity.toUpperCase()}][${f.category}] ${f.title}${f.filePath ? ` (${f.filePath}${f.lineNumber ? `:${f.lineNumber}` : ''})` : ''} — ${redactSecretsInText(f.description)}`,
    )
    .join('\n');

  // Redact BEFORE truncating so multi-line secrets or PEM blocks are never cut in half unredacted
  const readmePart = report.stats.readmeExcerpt
    ? redactSecretsInText(report.stats.readmeExcerpt).slice(0, 800)
    : '（无 README）';

  return `你是一名资深研发效能与安全架构师。以下是一份已完成脱敏处理的 Git 仓库“接入体检”扫描摘要，请基于事实给出务实、可直接执行的接入评审结论。

## 仓库概况
- 仓库：${report.repo.fullName}
- 技术栈：${report.stats.detectedStacks.join('、') || '未识别'}
- 文件规模：目录树共 ${report.repo.totalFiles} 个文件，已深度扫描 ${report.repo.scannedContentFiles} 个核心文本文件
- 接入就绪度总分：${report.overallScore}/100（等级 ${report.grade}，结论：${report.readinessLabel}）${report.cappedByCritical ? `\n- 熔断原因：${report.capReason}` : ''}

## 四维评分
${dimLines}

## 主要检出项（已脱敏，最多前 18 条）
${topFindings || '无显著风险项'}

## README 节选（已脱敏）
${readmePart}

请用简洁清晰的中文 Markdown 输出以下四个部分（不要编造未检出的文件名）：
1. **接入结论与综合点评**（2-3 句话给出是否建议直接接入以及核心短板）
2. **接入工时与改造阻力预估**（区分阻塞项与可延后项）
3. **分步落地改造建议**（按 P0/P1/P2 列出具体可执行的动作与示例命令）
4. **后续 CI 门禁建议**（1-2 条防止同类问题复发的实践）`;
}

function extractSseChunk(rawLine: string): string {
  const line = rawLine.trim();
  if (!line.startsWith('data:')) return '';
  const payload = line.slice(5).trim();
  if (!payload || payload === '[DONE]') return '';
  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
    };
    return parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? '';
  } catch {
    return '';
  }
}

export async function streamAiReview(
  report: AuditReport,
  config: AiProviderConfig,
  onDelta: (accumulated: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const model = config.model.trim();
  if (!baseUrl || !model) {
    throw new Error('请填写有效的 Base URL 与模型名称。');
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const prompt = buildDesensitizedPrompt(report);

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model,
        temperature: 0.3,
        stream: true,
        messages: [
          {
            role: 'system',
            content: '你是严谨的工程效能与安全审计专家，所有建议必须紧扣已提供的扫描事实，简洁实用。',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('已取消 AI 生成。');
    }
    throw new Error('无法连接到模型接口，请检查网络、Base URL 或本地 Ollama 的 CORS 配置。');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`模型接口返回错误（HTTP ${res.status}）${errText ? `：${errText.slice(0, 160)}` : ''}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    let json: { choices?: Array<{ message?: { content?: string } }> };
    try {
      json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    } catch {
      throw new Error('模型接口返回了非 JSON 响应，请确认 Base URL 指向 OpenAI 兼容的 /chat/completions 接口。');
    }
    const text = json.choices?.[0]?.message?.content ?? '';
    onDelta(text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const chunk = extractSseChunk(rawLine);
        if (chunk) {
          fullText += chunk;
          onDelta(fullText);
        }
      }
    }

    // Flush decoder and any final SSE frame not terminated by a newline
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const rawLine of buffer.split('\n')) {
        const chunk = extractSseChunk(rawLine);
        if (chunk) {
          fullText += chunk;
          onDelta(fullText);
        }
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('已取消 AI 生成。');
    }
    throw err;
  } finally {
    reader.releaseLock();
  }

  return fullText;
}

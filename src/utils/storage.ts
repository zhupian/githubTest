import { redactSecretsInText } from '../core/rules/secrets';
import type { AiProviderConfig, AuditReport } from '../types/audit';

const HISTORY_KEY = 'repocheckup.history.v1';
const AI_CONFIG_KEY = 'repocheckup.aiconfig.v1';
const AI_SESSION_KEY = 'repocheckup.aisession.key.v1';
const THEME_KEY = 'repocheckup.theme.v1';
const MAX_HISTORY = 12;

function isValidAuditReport(item: unknown): item is AuditReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Partial<AuditReport>;
  return (
    typeof r.id === 'string' &&
    typeof r.overallScore === 'number' &&
    Boolean(r.repo && typeof r.repo.fullName === 'string') &&
    Array.isArray(r.dimensions) &&
    Array.isArray(r.findings) &&
    Array.isArray(r.completenessItems) &&
    Boolean(r.stats && Array.isArray(r.stats.secretFiles)) &&
    Boolean(r.offlineAdvice && Array.isArray(r.offlineAdvice.actionPlan))
  );
}

export function loadHistory(): AuditReport[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidAuditReport);
  } catch {
    return [];
  }
}

export function saveReportToHistory(report: AuditReport): AuditReport[] {
  const safeReport: AuditReport = {
    ...report,
    stats: {
      ...report.stats,
      readmeExcerpt: redactSecretsInText(report.stats.readmeExcerpt),
    },
  };
  const prev = loadHistory();
  const filtered = prev.filter((item) => item.id !== safeReport.id);
  const next = [safeReport, ...filtered].slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota or file:// restrictions
  }
  return next;
}

export function deleteHistoryItem(id: string): AuditReport[] {
  const next = loadHistory().filter((item) => item.id !== id);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearHistory(): AuditReport[] {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
  return [];
}

export interface StoredAiSettings {
  baseUrl: string;
  model: string;
  rememberKey: boolean;
  apiKey?: string;
}

export function loadAiSettings(): StoredAiSettings {
  const fallback: StoredAiSettings = {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    rememberKey: false,
    apiKey: '',
  };

  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    const sessionKey = sessionStorage.getItem(AI_SESSION_KEY) ?? '';
    if (!raw) {
      return { ...fallback, apiKey: sessionKey };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAiSettings>;
    const rememberKey = Boolean(parsed.rememberKey);
    return {
      baseUrl: parsed.baseUrl || fallback.baseUrl,
      model: parsed.model || fallback.model,
      rememberKey,
      apiKey: rememberKey ? parsed.apiKey || sessionKey : sessionKey,
    };
  } catch {
    return fallback;
  }
}

export function saveAiSettings(config: AiProviderConfig, rememberKey: boolean) {
  try {
    const payload: StoredAiSettings = {
      baseUrl: config.baseUrl,
      model: config.model,
      rememberKey,
      ...(rememberKey ? { apiKey: config.apiKey } : {}),
    };
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(payload));

    if (config.apiKey.trim()) {
      sessionStorage.setItem(AI_SESSION_KEY, config.apiKey);
    } else {
      sessionStorage.removeItem(AI_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'dark' || v === 'light') return v;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark') {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

import type { AiProviderConfig, AuditReport } from '../types/audit';

const HISTORY_KEY = 'repocheckup.history.v1';
const AI_CONFIG_KEY = 'repocheckup.aiconfig.v1';
const THEME_KEY = 'repocheckup.theme.v1';
const MAX_HISTORY = 12;

export function loadHistory(): AuditReport[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuditReport[]) : [];
  } catch {
    return [];
  }
}

export function saveReportToHistory(report: AuditReport): AuditReport[] {
  const prev = loadHistory();
  const filtered = prev.filter((item) => item.id !== report.id);
  const next = [report, ...filtered].slice(0, MAX_HISTORY);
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
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) {
      return {
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        rememberKey: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAiSettings>;
    return {
      baseUrl: parsed.baseUrl || 'https://api.deepseek.com/v1',
      model: parsed.model || 'deepseek-chat',
      rememberKey: Boolean(parsed.rememberKey),
      apiKey: parsed.rememberKey ? parsed.apiKey || '' : '',
    };
  } catch {
    return {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      rememberKey: false,
    };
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

import type { RiskCategory, Severity } from '../types/audit';

export const SEVERITY_META: Record<
  Severity,
  { label: string; bar: string; chip: string; badge: string }
> = {
  critical: {
    label: '高危阻断',
    bar: 'bg-rose-600',
    chip: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    badge: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800',
  },
  high: {
    label: '高风险',
    bar: 'bg-orange-500',
    chip: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
    badge: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800',
  },
  medium: {
    label: '中风险',
    bar: 'bg-amber-400',
    chip: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    badge: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800',
  },
  low: {
    label: '低风险',
    bar: 'bg-slate-400',
    chip: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

export const CATEGORY_META: Record<
  RiskCategory,
  { label: string; shortLabel: string; bar: string }
> = {
  secrets: { label: '密钥与敏感信息', shortLabel: '密钥安全', bar: 'bg-rose-500' },
  windows: { label: 'Windows 专用脚本', shortLabel: 'Windows 脚本', bar: 'bg-amber-500' },
  paths: { label: '硬编码路径', shortLabel: '硬编码路径', bar: 'bg-indigo-500' },
  completeness: { label: '工程完整度', shortLabel: '工程完整度', bar: 'bg-sky-500' },
};

export const SEVERITY_ORDER_LIST: Severity[] = ['critical', 'high', 'medium', 'low'];
export const CATEGORY_ORDER_LIST: RiskCategory[] = ['secrets', 'windows', 'paths', 'completeness'];

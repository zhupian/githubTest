export type SourceType = 'github' | 'local-folder' | 'zip' | 'preset';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type RiskCategory = 'completeness' | 'windows' | 'paths' | 'secrets';

export interface RepoFileEntry {
  path: string;
  size: number;
  type: 'blob' | 'tree';
  content?: string;
  priority?: number;
  fetchError?: string;
}

export interface RepoMeta {
  id: string;
  name: string;
  fullName: string;
  sourceType: SourceType;
  repoUrl?: string;
  branch?: string;
  description?: string;
  stars?: number;
  language?: string;
  treeTruncated: boolean;
  totalFiles: number;
  scannedContentFiles: number;
  skippedFiles: number;
  scannedAt: string;
}

export interface RepoSnapshot extends RepoMeta {
  files: RepoFileEntry[];
}

export interface Finding {
  id: string;
  category: RiskCategory;
  severity: Severity;
  ruleId: string;
  title: string;
  description: string;
  filePath?: string;
  lineNumber?: number;
  snippet?: string;
  matchedPreview?: string;
  suggestion: string;
  isDocOrTest?: boolean;
}

export interface CompletenessCheckItem {
  key: string;
  label: string;
  group: 'readme' | 'dependencies' | 'startup';
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  matchedFiles: string[];
}

export interface DeductionItem {
  reason: string;
  points: number;
}

export interface DimensionScore {
  key: RiskCategory;
  label: string;
  weight: number;
  score: number;
  weightedScore: number;
  deductions: DeductionItem[];
  summary: string;
}

export interface ActionStep {
  priority: 'P0' | 'P1' | 'P2';
  title: string;
  detail: string;
  command?: string;
}

export interface OfflineAdvice {
  summary: string;
  blockers: string[];
  actionPlan: ActionStep[];
  suggestedEnvExample?: string;
}

export interface AiProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiReviewResult {
  model: string;
  generatedAt: string;
  content: string;
}

export interface AuditStats {
  critical: number;
  high: number;
  medium: number;
  low: number;
  windowsScripts: string[];
  hardcodedPathFiles: string[];
  secretFiles: string[];
  detectedStacks: string[];
  lockfiles: string[];
  startupAssets: string[];
  readmeExcerpt: string;
  detectedEnvKeys: string[];
}

export interface AuditReport {
  id: string;
  repo: RepoMeta;
  overallScore: number;
  rawWeightedScore: number;
  cappedByCritical: boolean;
  capReason?: string;
  grade: 'A' | 'B' | 'C' | 'D';
  readinessLabel: '可直接接入' | '需少量改造' | '存在明显阻力' | '高危阻断';
  dimensions: DimensionScore[];
  completenessItems: CompletenessCheckItem[];
  findings: Finding[];
  stats: AuditStats;
  offlineAdvice: OfflineAdvice;
  aiReview?: AiReviewResult;
}

export interface ScanProgress {
  stage: 'idle' | 'fetching-meta' | 'fetching-tree' | 'fetching-files' | 'analyzing' | 'done' | 'error';
  message: string;
  current: number;
  total: number;
}

export interface PresetRepoMeta {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeTone: 'emerald' | 'amber' | 'rose';
  snapshot: RepoSnapshot;
}

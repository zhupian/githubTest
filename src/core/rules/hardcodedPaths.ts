import { getFileName, isDocOrTestPath, isIgnoredDirectoryPath } from '../fileFilter';
import { applyTieredDeductions } from '../scoring';
import type { Finding, RepoFileEntry, Severity } from '../../types/audit';

export interface HardcodedPathResult {
  findings: Finding[];
  hardcodedPathFiles: string[];
  score: number;
  deductions: { reason: string; points: number }[];
}

interface PathPattern {
  ruleId: string;
  label: string;
  rx: RegExp;
  baseSeverity: Severity;
  skipInContainerFiles?: boolean;
}

const PATH_PATTERNS: PathPattern[] = [
  {
    ruleId: 'PATH_WIN_DRIVE',
    label: 'Windows 盘符绝对路径',
    rx: /(?<![A-Za-z0-9_])([A-Za-z]:(?:\\{1,2}|\/)[^\s"'`<>|;,){\]]{2,})/,
    baseSeverity: 'high',
  },
  {
    ruleId: 'PATH_WIN_ENV_OR_UNC',
    label: 'Windows 用户环境变量或 UNC 共享路径',
    rx: /(%USERPROFILE%|%APPDATA%|%LOCALAPPDATA%|%PROGRAMFILES%|\\\\[A-Za-z0-9_.-]+\\[A-Za-z0-9_.$ -]+)/i,
    baseSeverity: 'high',
  },
  {
    ruleId: 'PATH_MACOS_USERS',
    label: 'macOS 本机用户目录绝对路径',
    rx: /(?<![A-Za-z0-9_.:])(\/Users\/[A-Za-z0-9_.-]+(?:\/[^\s"'`<>|;,){\]]*)?)(?![A-Za-z0-9_.-])/,
    baseSeverity: 'high',
  },
  {
    ruleId: 'PATH_LINUX_HOME',
    label: 'Linux 本机家目录绝对路径',
    rx: /(?<![A-Za-z0-9_.:])(\/(?:home\/[A-Za-z0-9_.-]+|root(?=\/|[^A-Za-z0-9_.-]|$)|mnt\/[a-z](?=\/|[^A-Za-z0-9_.-]|$)|Volumes\/[A-Za-z0-9_.-]+)(?:\/[^\s"'`<>|;,){\]]*)?)(?![A-Za-z0-9_.-])/,
    baseSeverity: 'high',
  },
  {
    ruleId: 'PATH_UNIX_SYSTEM_ABS',
    label: '宿主机系统绝对路径',
    rx: /['"`](\/(?:opt|var\/log|var\/data|etc\/[a-z0-9_.-]+|srv)\/[^\s"'`<>|;,){\]]+)['"`]/,
    baseSeverity: 'medium',
    skipInContainerFiles: true,
  },
];

const MAX_FINDINGS_PER_FILE = 8;

function isContainerOrCiFile(path: string): boolean {
  const lower = path.toLowerCase();
  const name = getFileName(lower);
  return (
    name === 'dockerfile' ||
    name.startsWith('dockerfile.') ||
    name.startsWith('docker-compose') ||
    name === 'compose.yml' ||
    name === 'compose.yaml' ||
    lower.startsWith('.github/workflows/') ||
    lower.startsWith('.gitlab-ci')
  );
}

function isIgnorableLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('#!')) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
}

export function analyzeHardcodedPaths(files: RepoFileEntry[]): HardcodedPathResult {
  const findings: Finding[] = [];
  const hitFiles = new Set<string>();

  const blobs = files.filter((f) => f.type === 'blob' && f.content && !isIgnoredDirectoryPath(f.path));

  for (const file of blobs) {
    const lines = file.content!.split(/\r?\n/);
    const docOrTest = isDocOrTestPath(file.path);
    const containerOrCi = isContainerOrCiFile(file.path);
    let fileFindingsCount = 0;

    for (let i = 0; i < lines.length; i++) {
      if (fileFindingsCount >= MAX_FINDINGS_PER_FILE) break;
      const line = lines[i];
      if (line.length > 600 || isIgnorableLine(line)) continue;

      for (const pattern of PATH_PATTERNS) {
        if (pattern.skipInContainerFiles && containerOrCi) continue;

        const match = line.match(pattern.rx);
        if (!match) continue;

        const matchedPath = match[1] ?? match[0];

        if (/^https?:/i.test(matchedPath) || /^file:\/\//i.test(matchedPath)) continue;
        if (pattern.ruleId === 'PATH_WIN_DRIVE' && /^[a-z]:\/[a-z]/i.test(matchedPath)) {
          if (!/^[C-Zc-z]:(\\|\/)/.test(matchedPath)) continue;
          if (/^[C-Zc-z]:\/[^/]+\/[gimsuy]*$/.test(matchedPath)) continue;
        }

        const severity: Severity = docOrTest ? 'low' : pattern.baseSeverity;
        fileFindingsCount++;
        hitFiles.add(file.path);

        findings.push({
          id: `path-${file.path}-${i + 1}-${pattern.ruleId}`,
          category: 'paths',
          severity,
          ruleId: pattern.ruleId,
          title: `${pattern.label}：${matchedPath.slice(0, 48)}${matchedPath.length > 48 ? '...' : ''}`,
          description: docOrTest
            ? `在文档/测试文件 ${file.path} 第 ${i + 1} 行发现绝对路径示例，已按非核心代码降权处理。`
            : `在 ${file.path} 第 ${i + 1} 行检测到硬编码本机路径，切换到其他开发者机器或容器环境时极易导致文件找不到。`,
          filePath: file.path,
          lineNumber: i + 1,
          snippet: line.trim().slice(0, 180),
          matchedPreview: matchedPath.slice(0, 80),
          suggestion:
            '改为相对路径、path.resolve(process.cwd(), ...) 或通过环境变量（如 DATA_DIR / CONFIG_PATH）注入。',
          isDocOrTest: docOrTest,
        });

        break;
      }
    }
  }

  const prodHighCount = findings.filter((f) => !f.isDocOrTest && f.severity === 'high').length;
  const prodMediumCount = findings.filter((f) => !f.isDocOrTest && f.severity === 'medium').length;
  const docLowCount = findings.filter((f) => f.isDocOrTest).length;

  const { score, deductions } = applyTieredDeductions(100, [
    {
      count: prodHighCount,
      base: 22,
      perExtra: 12,
      cap: 68,
      reason: (c) => `源码/配置中存在 ${c} 处高危本机绝对路径（C:\\、/Users/ 等）`,
    },
    {
      count: prodMediumCount,
      base: 8,
      cap: 24,
      reason: (c) => `源码/配置中存在 ${c} 处宿主机系统绝对路径`,
    },
    {
      count: prodHighCount === 0 ? docLowCount : 0,
      base: 2,
      cap: 8,
      reason: (c) => `文档或测试文件中包含 ${c} 处绝对路径示例（已降权）`,
    },
  ]);

  return {
    findings,
    hardcodedPathFiles: Array.from(hitFiles),
    score,
    deductions,
  };
}

import { getFileName, isDocOrTestPath, isIgnoredDirectoryPath } from '../fileFilter';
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
    rx: /(?<![A-Za-z0-9_.:])(\/Users\/[A-Za-z0-9_.-]+(?:\/[^\s"'`<>|;,){\]]*)?)/,
    baseSeverity: 'high',
  },
  {
    ruleId: 'PATH_LINUX_HOME',
    label: 'Linux 本机家目录绝对路径',
    rx: /(?<![A-Za-z0-9_.:])(\/(?:home\/[A-Za-z0-9_.-]+|root|mnt\/[a-z]|Volumes\/[A-Za-z0-9_.-]+)(?:\/[^\s"'`<>|;,){\]]*)?)/,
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
  if (trimmed.startsWith('#!')) return true; // shebang
  // Pure URL line without local file paths
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
}

export function analyzeHardcodedPaths(files: RepoFileEntry[]): HardcodedPathResult {
  const findings: Finding[] = [];
  const hitFiles = new Set<string>();
  const deductions: { reason: string; points: number }[] = [];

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

        // Filter common false positives like http:// or regex character classes like [A-Z]:/
        if (/^https?:/i.test(matchedPath) || /^file:\/\//i.test(matchedPath)) continue;
        // Ignore single-letter JS/TS type annotations or ternary like `a:/foo`
        if (pattern.ruleId === 'PATH_WIN_DRIVE' && /^[a-z]:\/[a-z]/i.test(matchedPath)) {
          // Ensure drive letter is realistic (C-Z) or backslash, avoid regex literals like `x:/abc/`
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

        // One path finding per line is sufficient
        break;
      }
    }
  }

  // Score calculation
  let score = 100;
  const prodHigh = findings.filter((f) => !f.isDocOrTest && f.severity === 'high');
  const prodMedium = findings.filter((f) => !f.isDocOrTest && f.severity === 'medium');
  const docLow = findings.filter((f) => f.isDocOrTest);

  if (prodHigh.length > 0) {
    const drop = Math.min(68, 22 + (prodHigh.length - 1) * 12);
    score -= drop;
    deductions.push({
      reason: `源码/配置中存在 ${prodHigh.length} 处高危本机绝对路径（C:\\、/Users/ 等）`,
      points: drop,
    });
  }

  if (prodMedium.length > 0) {
    const drop = Math.min(24, prodMedium.length * 8);
    score -= drop;
    deductions.push({
      reason: `源码/配置中存在 ${prodMedium.length} 处宿主机系统绝对路径`,
      points: drop,
    });
  }

  if (docLow.length > 0 && prodHigh.length === 0) {
    const drop = Math.min(8, docLow.length * 2);
    score -= drop;
    deductions.push({
      reason: `文档或测试文件中包含 ${docLow.length} 处绝对路径示例（已降权）`,
      points: drop,
    });
  }

  return {
    findings,
    hardcodedPathFiles: Array.from(hitFiles),
    score: Math.max(0, Math.min(100, score)),
    deductions,
  };
}

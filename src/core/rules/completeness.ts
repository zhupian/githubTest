import { getFileName, isIgnoredDirectoryPath, isLockfile, normalizeRepoPath } from '../fileFilter';
import { clampScore } from '../scoring';
import { redactSecretsInText } from './secrets';
import type { CompletenessCheckItem, Finding, RepoFileEntry } from '../../types/audit';

export interface CompletenessResult {
  items: CompletenessCheckItem[];
  findings: Finding[];
  detectedStacks: string[];
  lockfiles: string[];
  startupAssets: string[];
  hasCrossPlatformStartup: boolean;
  hasEnvExample: boolean;
  readmeExcerpt: string;
  detectedEnvKeys: string[];
  score: number;
  deductions: { reason: string; points: number }[];
}

const MANIFEST_STACKS: Array<{ pattern: RegExp; stack: string }> = [
  { pattern: /^package\.json$/i, stack: 'Node.js / JS / TS' },
  { pattern: /^(requirements.*\.txt|pyproject\.toml|pipfile|setup\.py|setup\.cfg|environment\.ya?ml)$/i, stack: 'Python' },
  { pattern: /^go\.mod$/i, stack: 'Go' },
  { pattern: /^cargo\.toml$/i, stack: 'Rust' },
  { pattern: /^(pom\.xml|build\.gradle(\.kts)?)$/i, stack: 'Java / JVM' },
  { pattern: /^composer\.json$/i, stack: 'PHP' },
  { pattern: /^gemfile$/i, stack: 'Ruby' },
  { pattern: /\.(csproj|fsproj|sln)$/i, stack: '.NET' },
  { pattern: /^pubspec\.yaml$/i, stack: 'Dart / Flutter' },
  { pattern: /^cmakelists\.txt$/i, stack: 'C / C++' },
];

const STARTUP_FILE_PATTERNS = [
  /^dockerfile(\.[a-z0-9_-]+)?$/i,
  /^(docker-)?compose\.ya?ml$/i,
  /^makefile$/i,
  /^justfile$/i,
  /^procfile$/i,
  /^(start|run|dev|serve|boot|entrypoint|launch|setup)\.(sh|bash|zsh)$/i,
];

const ENTRYPOINT_PATTERNS = [
  /^(src\/)?(main|app|index|server|cli|manage|wsgi|asgi)\.(ts|tsx|js|jsx|mjs|py|go|rs)$/i,
];

function extractEnvKeysFromFiles(files: RepoFileEntry[]): string[] {
  const keys = new Set<string>();
  const envUsageRegexes = [
    /process\.env\.([A-Z][A-Z0-9_]{2,})/g,
    /process\.env\[['"]([A-Z][A-Z0-9_]{2,})['"]\]/g,
    /import\.meta\.env\.([A-Z][A-Z0-9_]{2,})/g,
    /os\.getenv\(\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g,
    /os\.environ(?:\.get)?[\[(]\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g,
    /os\.Getenv\(\s*"([A-Z][A-Z0-9_]{2,})"/g,
  ];

  for (const file of files) {
    if (!file.content) continue;
    const name = getFileName(file.path).toLowerCase();
    if (name.startsWith('.env')) {
      for (const line of file.content.split(/\r?\n/)) {
        const m = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=/);
        if (m) keys.add(m[1]);
      }
      continue;
    }

    for (const rx of envUsageRegexes) {
      rx.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rx.exec(file.content)) !== null) {
        const key = match[1];
        if (!['NODE_ENV', 'PATH', 'HOME', 'USER', 'PWD', 'CI'].includes(key)) {
          keys.add(key);
        }
      }
    }
  }

  return Array.from(keys).slice(0, 20);
}

export function analyzeCompleteness(files: RepoFileEntry[]): CompletenessResult {
  const findings: Finding[] = [];
  const items: CompletenessCheckItem[] = [];
  const deductions: { reason: string; points: number }[] = [];

  const blobs = files.filter((f) => f.type === 'blob' && !isIgnoredDirectoryPath(f.path));

  // 1. README checks
  const readmeFiles = blobs
    .filter((f) => /^readme(\.[a-z0-9]+)?$/i.test(getFileName(f.path)))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length);

  const rootReadme = readmeFiles.find((f) => !normalizeRepoPath(f.path).includes('/')) ?? readmeFiles[0];
  const readmeContentFetched = rootReadme?.content !== undefined;
  const readmeContent = rootReadme?.content ?? '';
  // Redact secrets BEFORE truncating so partial PEM blocks or keys never leak into report/storage/AI
  const readmeExcerpt = redactSecretsInText(readmeContent).trim().slice(0, 1200);

  let readmeScore = 35;
  if (!rootReadme) {
    readmeScore = 0;
    deductions.push({ reason: '缺少 README 说明文档', points: 35 });
    items.push({
      key: 'readme-exists',
      label: 'README 文档存在性',
      group: 'readme',
      status: 'fail',
      detail: '仓库根目录及子目录均未发现 README 文件',
      matchedFiles: [],
    });
    findings.push({
      id: 'comp-no-readme',
      category: 'completeness',
      severity: 'high',
      ruleId: 'COMP_NO_README',
      title: '缺少 README 说明文档',
      description: '仓库中未检测到 README.md，新成员或平台接入时无法获知项目用途、运行前置条件与启动方式。',
      suggestion: '在仓库根目录新增 README.md，至少包含项目简介、运行环境要求、依赖安装命令、环境变量说明与启动步骤。',
    });
  } else if (!readmeContentFetched) {
    readmeScore -= 6;
    deductions.push({ reason: 'README 内容未拉取，无法校验接入说明完整度', points: 6 });
    items.push({
      key: 'readme-exists',
      label: 'README 文档存在性',
      group: 'readme',
      status: 'warn',
      detail: `已找到 ${rootReadme.path}，但未读取到正文内容（${rootReadme.size} 字节），无法校验接入要素`,
      matchedFiles: [rootReadme.path],
    });
  } else {
    const trimmedLen = readmeContent.trim().length;
    const hasInstall =
      /(npm\s+i|npm\s+install|pnpm\s+(i|install)|yarn(\s+install)?|pip\s+install|poetry\s+install|uv\s+sync|go\s+mod|cargo\s+build|安装|依赖|install|setup|prerequisites|环境要求)/i.test(
        readmeContent,
      );
    const hasUsage =
      /(npm\s+run|pnpm\s+(dev|start|run)|yarn\s+(dev|start)|python\s+|node\s+|docker(\s+compose)?\s+up|make\s+|快速开始|启动|运行|usage|quick\s*start|getting\s*started)/i.test(
        readmeContent,
      );
    const hasEnvOrConfig =
      /(\.env|环境变量|environment\s+var|config|配置|token|api_key|port)/i.test(readmeContent);

    if (trimmedLen < 120) {
      readmeScore -= 14;
      deductions.push({ reason: 'README 内容过于简略（不足 120 字）', points: 14 });
      items.push({
        key: 'readme-exists',
        label: 'README 文档存在性',
        group: 'readme',
        status: 'warn',
        detail: `${rootReadme.path} 已存在，但内容偏短（${trimmedLen} 字符）`,
        matchedFiles: [rootReadme.path],
      });
      findings.push({
        id: 'comp-readme-short',
        category: 'completeness',
        severity: 'medium',
        ruleId: 'COMP_README_SHORT',
        title: 'README 文档内容过于简略',
        description: `${rootReadme.path} 仅有 ${trimmedLen} 个字符，难以覆盖环境准备与接入流程。`,
        filePath: rootReadme.path,
        suggestion: '补充项目架构概述、依赖安装、配置项说明与本地启动验证命令。',
      });
    } else {
      items.push({
        key: 'readme-exists',
        label: 'README 文档存在性',
        group: 'readme',
        status: 'pass',
        detail: `已找到 ${rootReadme.path}（${trimmedLen} 字符）`,
        matchedFiles: [rootReadme.path],
      });
    }

    const missingParts: string[] = [];
    if (!hasInstall) {
      readmeScore -= 8;
      missingParts.push('依赖安装/环境要求');
      deductions.push({ reason: 'README 缺少依赖安装或环境要求说明', points: 8 });
    }
    if (!hasUsage) {
      readmeScore -= 8;
      missingParts.push('启动/使用命令');
      deductions.push({ reason: 'README 缺少明确的启动或运行命令', points: 8 });
    }
    if (!hasEnvOrConfig) {
      readmeScore -= 5;
      missingParts.push('配置/环境变量说明');
      deductions.push({ reason: 'README 缺少配置项或环境变量说明', points: 5 });
    }

    const sectionStatus: CompletenessCheckItem['status'] =
      missingParts.length === 0 ? 'pass' : missingParts.length === 1 ? 'warn' : 'fail';

    items.push({
      key: 'readme-sections',
      label: 'README 接入要素覆盖',
      group: 'readme',
      status: sectionStatus,
      detail:
        missingParts.length === 0
          ? '已覆盖安装依赖、启动命令与配置说明'
          : `缺少：${missingParts.join('、')}`,
      matchedFiles: [rootReadme.path],
    });

    if (missingParts.length > 0) {
      findings.push({
        id: 'comp-readme-sections',
        category: 'completeness',
        severity: missingParts.length >= 2 ? 'medium' : 'low',
        ruleId: 'COMP_README_INCOMPLETE',
        title: `README 缺少关键接入章节（${missingParts.join('、')}）`,
        description: `分析 ${rootReadme.path} 文本后，未发现清晰的${missingParts.join('、')}指引。`,
        filePath: rootReadme.path,
        suggestion: `在 ${rootReadme.path} 中补充带代码块的${missingParts.join('、')}段落，确保开箱可复现。`,
      });
    }
  }

  // 2. Dependency manifest & lockfile checks
  const manifestFiles: RepoFileEntry[] = [];
  const stackSet = new Set<string>();
  const lockfiles: string[] = [];

  for (const file of blobs) {
    const name = getFileName(file.path);
    if (isLockfile(file.path)) {
      lockfiles.push(file.path);
    }
    for (const item of MANIFEST_STACKS) {
      if (item.pattern.test(name)) {
        manifestFiles.push(file);
        stackSet.add(item.stack);
      }
    }
  }

  const detectedStacks = Array.from(stackSet);
  let depScore = 35;

  if (manifestFiles.length === 0) {
    depScore = 0;
    deductions.push({ reason: '未检测到任何语言的依赖清单文件', points: 35 });
    items.push({
      key: 'dep-manifest',
      label: '依赖清单（Manifest）',
      group: 'dependencies',
      status: 'fail',
      detail: '未发现 package.json、requirements.txt、pyproject.toml、go.mod 等清单',
      matchedFiles: [],
    });
    findings.push({
      id: 'comp-no-manifest',
      category: 'completeness',
      severity: 'high',
      ruleId: 'COMP_NO_MANIFEST',
      title: '缺少依赖清单文件',
      description: '未在仓库中识别到标准依赖声明文件，CI 构建与环境复现将无法自动安装依赖。',
      suggestion: '根据项目语言补充标准依赖清单（如 package.json、pyproject.toml / requirements.txt、go.mod 等）。',
    });
  } else {
    items.push({
      key: 'dep-manifest',
      label: '依赖清单（Manifest）',
      group: 'dependencies',
      status: 'pass',
      detail: `已识别技术栈：${detectedStacks.join('、')}（共 ${manifestFiles.length} 个清单）`,
      matchedFiles: manifestFiles.map((f) => f.path).slice(0, 6),
    });

    if (lockfiles.length === 0) {
      depScore -= 7;
      deductions.push({ reason: '缺少依赖版本锁文件（Lockfile）', points: 7 });
      items.push({
        key: 'dep-lockfile',
        label: '依赖版本锁定（Lockfile）',
        group: 'dependencies',
        status: 'warn',
        detail: '未检测到 lockfile，跨环境安装可能因依赖漂移导致构建失败',
        matchedFiles: [],
      });
      findings.push({
        id: 'comp-no-lockfile',
        category: 'completeness',
        severity: 'low',
        ruleId: 'COMP_NO_LOCKFILE',
        title: '缺少依赖版本锁文件',
        description: '存在依赖清单但未提交锁文件（如 pnpm-lock.yaml、package-lock.json、uv.lock、go.sum），不同时间安装的依赖版本可能不一致。',
        suggestion: '提交对应的包管理器 lockfile 以锁定精确依赖树。',
      });
    } else {
      items.push({
        key: 'dep-lockfile',
        label: '依赖版本锁定（Lockfile）',
        group: 'dependencies',
        status: 'pass',
        detail: `已包含锁文件：${lockfiles.slice(0, 3).join('、')}`,
        matchedFiles: lockfiles.slice(0, 4),
      });
    }
  }

  // 3. Startup scripts, containerization & env template
  const startupAssets: string[] = [];
  let hasPkgScripts = false;
  let pkgScriptNames: string[] = [];
  let hasCrossPlatformStartup = false;
  let hasEnvExample = false;

  for (const file of blobs) {
    const name = getFileName(file.path);
    const lowerName = name.toLowerCase();

    if (/^\.env\.(example|sample|template|dist)$/i.test(lowerName)) {
      hasEnvExample = true;
    }

    if (STARTUP_FILE_PATTERNS.some((rx) => rx.test(name))) {
      startupAssets.push(file.path);
      hasCrossPlatformStartup = true;
    }

    if (lowerName === 'package.json' && file.content) {
      try {
        const parsed = JSON.parse(file.content) as { scripts?: Record<string, string> };
        if (parsed.scripts && typeof parsed.scripts === 'object') {
          const keys = Object.keys(parsed.scripts);
          const runnable = keys.filter((k) =>
            /^(dev|start|serve|build|preview|run|app|server|worker)$/i.test(k),
          );
          if (runnable.length > 0) {
            hasPkgScripts = true;
            pkgScriptNames = runnable;
            startupAssets.push(`${file.path} (scripts: ${runnable.join(', ')})`);
            const allWinOnly = runnable.every((k) =>
              /\b(set\s+[A-Z0-9_]+=|xcopy\s+|cmd\s+\/c|powershell\b|\.bat\b|\.ps1\b)/i.test(
                parsed.scripts![k] ?? '',
              ),
            );
            if (!allWinOnly) {
              hasCrossPlatformStartup = true;
            }
          }
        }
      } catch {
        // Malformed JSON handled gently
      }
    }
  }

  const entrypointFiles = blobs
    .filter((f) => ENTRYPOINT_PATTERNS.some((rx) => rx.test(normalizeRepoPath(f.path))))
    .map((f) => f.path);

  const detectedEnvKeys = extractEnvKeysFromFiles(blobs);

  let startupScore = 30;
  if (startupAssets.length === 0) {
    if (entrypointFiles.length > 0) {
      startupScore -= 16;
      deductions.push({ reason: '缺少标准化启动脚本或容器编排（仅有代码入口文件）', points: 16 });
      items.push({
        key: 'startup-scripts',
        label: '启动脚本与容器配置',
        group: 'startup',
        status: 'warn',
        detail: `仅发现源码入口（${entrypointFiles.slice(0, 3).join('、')}），缺少 Makefile / Dockerfile / scripts`,
        matchedFiles: entrypointFiles.slice(0, 4),
      });
      findings.push({
        id: 'comp-no-startup-script',
        category: 'completeness',
        severity: 'medium',
        ruleId: 'COMP_NO_STARTUP_SCRIPT',
        title: '缺少标准化启动脚本或容器编排',
        description: `仓库仅包含源码入口（${entrypointFiles.slice(0, 3).join('、')}），未提供 package.json scripts、Makefile、Dockerfile 或跨平台启动脚本。`,
        suggestion: '补充跨平台启动命令（如 Makefile、package.json scripts 或 Dockerfile），降低接入与 CI 自动化门槛。',
      });
    } else {
      startupScore = 0;
      deductions.push({ reason: '未识别到任何启动脚本、容器配置或明确程序入口', points: 30 });
      items.push({
        key: 'startup-scripts',
        label: '启动脚本与容器配置',
        group: 'startup',
        status: 'fail',
        detail: '未检测到 scripts、Dockerfile、Makefile、启动脚本或常见入口文件',
        matchedFiles: [],
      });
      findings.push({
        id: 'comp-no-entrypoint',
        category: 'completeness',
        severity: 'high',
        ruleId: 'COMP_NO_ENTRYPOINT',
        title: '未识别到启动脚本与明确入口',
        description: '无法从仓库结构中定位运行入口或启动脚本，接入方难以直接拉起服务。',
        suggestion: '提供清晰的启动脚本（如 npm scripts / Makefile / Dockerfile）并在 README 标明启动方式。',
      });
    }
  } else {
    items.push({
      key: 'startup-scripts',
      label: '启动脚本与容器配置',
      group: 'startup',
      status: 'pass',
      detail: hasPkgScripts
        ? `已识别启动资产（含 package.json scripts: ${pkgScriptNames.slice(0, 4).join(', ')}）`
        : `已识别启动资产：${startupAssets.slice(0, 3).join('、')}`,
      matchedFiles: startupAssets.slice(0, 5),
    });
  }

  if (detectedEnvKeys.length > 0 && !hasEnvExample) {
    startupScore = Math.max(0, startupScore - 6);
    deductions.push({ reason: '代码读取了环境变量但缺少 .env.example 模板', points: 6 });
    items.push({
      key: 'env-template',
      label: '环境变量模板（.env.example）',
      group: 'startup',
      status: 'warn',
      detail: `代码中引用了 ${detectedEnvKeys.length} 个环境变量，但未提供 .env.example 模板`,
      matchedFiles: [],
    });
    findings.push({
      id: 'comp-no-env-example',
      category: 'completeness',
      severity: 'low',
      ruleId: 'COMP_NO_ENV_EXAMPLE',
      title: '缺少 .env.example 环境变量模板',
      description: `检测到代码或配置引用了 ${detectedEnvKeys.slice(0, 5).join(', ')} 等环境变量，但仓库未提供脱敏模板文件。`,
      suggestion: '新增 .env.example 列出所有必填环境变量名及占位说明，并将真实 .env 加入 .gitignore。',
    });
  } else if (hasEnvExample) {
    items.push({
      key: 'env-template',
      label: '环境变量模板（.env.example）',
      group: 'startup',
      status: 'pass',
      detail: '已提供安全的环境变量模板文件',
      matchedFiles: blobs
        .filter((f) => /^\.env\.(example|sample|template|dist)$/i.test(getFileName(f.path)))
        .map((f) => f.path),
    });
  }

  return {
    items,
    findings,
    detectedStacks,
    lockfiles,
    startupAssets,
    hasCrossPlatformStartup,
    hasEnvExample,
    readmeExcerpt,
    detectedEnvKeys,
    score: clampScore(readmeScore + depScore + startupScore),
    deductions,
  };
}

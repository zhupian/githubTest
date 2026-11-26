import type {
  ActionStep,
  AuditReport,
  DimensionScore,
  Finding,
  OfflineAdvice,
  RepoSnapshot,
  Severity,
} from '../types/audit';
import { analyzeCompleteness } from './rules/completeness';
import { analyzeHardcodedPaths } from './rules/hardcodedPaths';
import { analyzeSecrets } from './rules/secrets';
import { analyzeWindowsScripts } from './rules/windowsScripts';

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function describeCompleteness(score: number): string {
  if (score >= 85) return 'README、依赖清单与启动配置齐备';
  if (score >= 60) return '基础骨架存在，但部分接入说明或脚手架不完整';
  return '关键文档、依赖清单或启动入口缺失严重';
}

function describeWindows(scriptCount: number, totalFindings: number): string {
  if (totalFindings === 0) return '未发现 Windows 专用脚本或命令依赖';
  const pkgSyntaxCount = Math.max(0, totalFindings - scriptCount);
  if (scriptCount > 0 && pkgSyntaxCount > 0) {
    return `检出 ${scriptCount} 个 Windows 专用脚本与 ${pkgSyntaxCount} 处 Windows 命令语法`;
  }
  if (scriptCount > 0) {
    return `检出 ${scriptCount} 个 Windows 专用脚本`;
  }
  return `检出 ${pkgSyntaxCount} 处 package.json Windows 专属命令语法`;
}

function buildOfflineAdvice(
  findings: Finding[],
  completeness: ReturnType<typeof analyzeCompleteness>,
  windows: ReturnType<typeof analyzeWindowsScripts>,
  paths: ReturnType<typeof analyzeHardcodedPaths>,
  secrets: ReturnType<typeof analyzeSecrets>,
  overallScore: number,
  cappedByCritical: boolean,
): OfflineAdvice {
  const blockers: string[] = [];
  const actionPlan: ActionStep[] = [];

  if (secrets.hasCriticalSecret) {
    blockers.push(
      `存在 ${secrets.criticalCount} 项高危敏感信息泄露（涉及 ${secrets.secretFiles.slice(0, 3).join('、')}），禁止在未轮换凭据前直接接入生产或公开托管。`,
    );
    actionPlan.push({
      priority: 'P0',
      title: '立即吊销并清理已入库的密钥与私钥',
      detail: `涉及文件：${secrets.secretFiles.slice(0, 4).join('、')}。先在对应云平台/服务商作废泄露密钥，再从 Git 跟踪中移除并清理历史。`,
      command: 'git rm --cached .env && echo ".env" >> .gitignore',
    });
  }

  if (windows.windowsScripts.length > 0 && !completeness.hasCrossPlatformStartup) {
    blockers.push(
      `项目启动强依赖 Windows 脚本（${windows.windowsScripts.slice(0, 3).join('、')}），缺少 Linux/macOS 跨平台启动入口。`,
    );
    actionPlan.push({
      priority: 'P0',
      title: '补充跨平台启动脚本或容器编排',
      detail: '保留现有 Windows 脚本的同时，新增跨平台 Makefile / npm scripts 或 Dockerfile，让 CI 与容器环境免改直接运行。',
      command: 'docker build -t app-checkup . && docker run --env-file .env app-checkup',
    });
  } else if (windows.windowsScripts.length > 0) {
    actionPlan.push({
      priority: 'P1',
      title: '审视并收敛 Windows 专用脚本',
      detail: `仓库包含 ${windows.windowsScripts.join('、')}，建议在 README 标明适用平台，并优先统一到跨平台脚本。`,
    });
  }

  const prodPathFindings = paths.findings.filter((f) => !f.isDocOrTest);
  if (prodPathFindings.length > 0) {
    actionPlan.push({
      priority: prodPathFindings.length >= 2 ? 'P0' : 'P1',
      title: '消除源码与配置中的本机硬编码路径',
      detail: `在 ${paths.hardcodedPathFiles.slice(0, 4).join('、')} 等文件发现 ${prodPathFindings.length} 处绝对路径，建议统一改为相对路径或环境变量注入（如 DATA_DIR / CONFIG_PATH）。`,
    });
  }

  const missingReadme = findings.some((f) => f.ruleId === 'COMP_NO_README');
  const missingManifest = findings.some((f) => f.ruleId === 'COMP_NO_MANIFEST');
  if (missingReadme || missingManifest) {
    actionPlan.push({
      priority: 'P1',
      title: '补齐基础工程文档与依赖清单',
      detail: [
        missingReadme ? '补充 README.md（含环境要求、安装、配置与启动步骤）' : '',
        missingManifest ? '补充标准依赖清单（如 package.json / requirements.txt / go.mod）' : '',
      ]
        .filter(Boolean)
        .join('；'),
    });
  }

  if (completeness.detectedEnvKeys.length > 0 && !completeness.hasEnvExample) {
    actionPlan.push({
      priority: 'P2',
      title: '新增脱敏版 .env.example 模板',
      detail: `检测到代码引用了 ${completeness.detectedEnvKeys.length} 个环境变量，补充模板可大幅缩短新成员首次拉起耗时。`,
    });
  }

  if (actionPlan.length === 0) {
    actionPlan.push({
      priority: 'P2',
      title: '保持当前工程规范并接入持续检查',
      detail: '当前仓库在文档、依赖、跨平台与凭据管理方面表现良好，可在 CI 中增加 secret scanning 与 lint 门禁防止回退。',
    });
  }

  const suggestedEnvExample =
    completeness.detectedEnvKeys.length > 0 && !completeness.hasEnvExample
      ? completeness.detectedEnvKeys.map((k) => `${k}=your_${k.toLowerCase()}_here`).join('\n')
      : undefined;

  let summary = '';
  if (cappedByCritical) {
    summary = `该仓库触发安全高危熔断（最终得分 ${overallScore} 分），核心阻塞点在于敏感密钥或私钥直接入库，必须先完成密钥轮换与历史清理后再接入。`;
  } else if (overallScore >= 85) {
    summary = `该仓库接入就绪度较高（${overallScore} 分），基础工程要素完整且未见高危跨平台或凭据风险，可直接进入接入流程。`;
  } else if (overallScore >= 70) {
    summary = `该仓库整体具备接入条件（${overallScore} 分），但存在少量工程完整度或跨平台细节缺口，按下方 P1 清单微调后即可顺畅落地。`;
  } else {
    summary = `该仓库当前存在明显接入阻力（${overallScore} 分），建议先解决 P0 级别的环境耦合、脚本兼容性或基础脚手架缺失问题。`;
  }

  return {
    summary,
    blockers,
    actionPlan,
    suggestedEnvExample,
  };
}

export function runRepositoryAudit(snapshot: RepoSnapshot): AuditReport {
  const completeness = analyzeCompleteness(snapshot.files);
  const windows = analyzeWindowsScripts(snapshot.files, completeness.hasCrossPlatformStartup);
  const paths = analyzeHardcodedPaths(snapshot.files);
  const secrets = analyzeSecrets(snapshot.files);

  const rawDimensions: Array<Omit<DimensionScore, 'weightedScore'>> = [
    {
      key: 'completeness',
      label: '工程完整度',
      weight: 0.35,
      score: completeness.score,
      deductions: completeness.deductions,
      summary: describeCompleteness(completeness.score),
    },
    {
      key: 'windows',
      label: '跨平台兼容',
      weight: 0.2,
      score: windows.score,
      deductions: windows.deductions,
      summary: describeWindows(windows.windowsScripts.length, windows.findings.length),
    },
    {
      key: 'paths',
      label: '路径可移植性',
      weight: 0.2,
      score: paths.score,
      deductions: paths.deductions,
      summary:
        paths.findings.length === 0
          ? '未检出硬编码本机绝对路径'
          : `涉及 ${paths.hardcodedPathFiles.length} 个文件共 ${paths.findings.length} 处绝对路径`,
    },
    {
      key: 'secrets',
      label: '密钥与安全合规',
      weight: 0.25,
      score: secrets.score,
      deductions: secrets.deductions,
      summary:
        secrets.findings.length === 0
          ? '未检出明文密钥、私钥或 .env 入库风险'
          : `涉及 ${secrets.secretFiles.length} 个文件共 ${secrets.findings.length} 项安全告警`,
    },
  ];

  const dimensions: DimensionScore[] = rawDimensions.map((dim) => ({
    ...dim,
    weightedScore: Number((dim.score * dim.weight).toFixed(1)),
  }));

  const rawWeightedScore = Math.round(
    dimensions.reduce((acc, dim) => acc + dim.score * dim.weight, 0),
  );

  let overallScore = rawWeightedScore;
  let cappedByCritical = false;
  let capReason: string | undefined;

  if (secrets.hasCriticalSecret) {
    const capLimit = secrets.criticalCount >= 2 ? 48 : 55;
    cappedByCritical = true;
    if (overallScore > capLimit) {
      overallScore = capLimit;
      capReason = `检出 ${secrets.criticalCount} 项高危密钥/私钥/.env 入库风险，触发安全熔断（封顶 ${capLimit} 分）`;
    } else {
      capReason = `检出 ${secrets.criticalCount} 项高危密钥/私钥/.env 入库风险（加权原分 ${overallScore} 分已低于熔断线 ${capLimit} 分，判定高危阻断）`;
    }
  }

  let grade: AuditReport['grade'];
  let readinessLabel: AuditReport['readinessLabel'];

  if (cappedByCritical || overallScore < 55) {
    grade = 'D';
    readinessLabel = '高危阻断';
  } else if (overallScore >= 85) {
    grade = 'A';
    readinessLabel = '可直接接入';
  } else if (overallScore >= 70) {
    grade = 'B';
    readinessLabel = '需少量改造';
  } else {
    grade = 'C';
    readinessLabel = '存在明显阻力';
  }

  const findings = [
    ...secrets.findings,
    ...windows.findings,
    ...paths.findings,
    ...completeness.findings,
  ].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const stats = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    high: findings.filter((f) => f.severity === 'high').length,
    medium: findings.filter((f) => f.severity === 'medium').length,
    low: findings.filter((f) => f.severity === 'low').length,
    windowsScripts: windows.windowsScripts,
    hardcodedPathFiles: paths.hardcodedPathFiles,
    secretFiles: secrets.secretFiles,
    detectedStacks: completeness.detectedStacks,
    lockfiles: completeness.lockfiles,
    startupAssets: completeness.startupAssets,
    readmeExcerpt: completeness.readmeExcerpt,
    detectedEnvKeys: completeness.detectedEnvKeys,
  };

  const offlineAdvice = buildOfflineAdvice(
    findings,
    completeness,
    windows,
    paths,
    secrets,
    overallScore,
    cappedByCritical,
  );

  const { files: _omittedFiles, ...repoMeta } = snapshot;

  return {
    id: `report-${snapshot.id}`,
    repo: repoMeta,
    overallScore,
    rawWeightedScore,
    cappedByCritical,
    capReason,
    grade,
    readinessLabel,
    dimensions,
    completenessItems: completeness.items,
    findings,
    stats,
    offlineAdvice,
  };
}

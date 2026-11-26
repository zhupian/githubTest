import { redactSecretsInText } from '../core/rules/secrets';
import { CATEGORY_META, SEVERITY_META } from '../data/riskMeta';
import type { AuditReport } from '../types/audit';

export function sanitizeReportForOutput(report: AuditReport): AuditReport {
  return {
    ...report,
    stats: {
      ...report.stats,
      readmeExcerpt: redactSecretsInText(report.stats.readmeExcerpt),
    },
  };
}

export function generateMarkdownReport(report: AuditReport): string {
  const lines: string[] = [];

  lines.push(`# Git 仓库接入体检报告：${report.repo.fullName}`);
  lines.push('');
  lines.push(`- **扫描时间**：${new Date(report.repo.scannedAt).toLocaleString('zh-CN')}`);
  lines.push(`- **来源方式**：${report.repo.sourceType}${report.repo.repoUrl ? ` (${report.repo.repoUrl})` : ''}`);
  lines.push(`- **扫描覆盖**：目录树 ${report.repo.totalFiles} 个文件，深度读取 ${report.repo.scannedContentFiles} 个文本文件`);
  lines.push(`- **接入就绪度总分**：**${report.overallScore} / 100**（等级 **${report.grade}** · ${report.readinessLabel}）`);
  if (report.cappedByCritical && report.capReason) {
    lines.push(`- **安全熔断提示**：${report.capReason}（熔断前加权分 ${report.rawWeightedScore}）`);
  }
  lines.push('');

  lines.push('## 一、四维评分明细');
  lines.push('');
  lines.push('| 评估维度 | 权重 | 得分 | 说明 |');
  lines.push('| --- | ---: | ---: | --- |');
  for (const dim of report.dimensions) {
    lines.push(`| ${dim.label} | ${Math.round(dim.weight * 100)}% | ${dim.score}/100 | ${dim.summary} |`);
  }
  lines.push('');

  lines.push('## 二、基础完整度检查');
  lines.push('');
  for (const item of report.completenessItems) {
    const icon = item.status === 'pass' ? '[通过]' : item.status === 'warn' ? '[警告]' : '[缺失]';
    lines.push(`- ${icon} **${item.label}**：${item.detail}`);
  }
  lines.push('');

  lines.push(`## 三、主要风险清单（共 ${report.findings.length} 项）`);
  lines.push('');
  if (report.findings.length === 0) {
    lines.push('未检出显著风险项。');
  } else {
    for (const f of report.findings) {
      const loc = f.filePath ? `\`${f.filePath}${f.lineNumber ? `:${f.lineNumber}` : ''}\`` : '全局';
      lines.push(`### [${SEVERITY_META[f.severity].label}] ${f.title}`);
      lines.push(`- **类别**：${CATEGORY_META[f.category].label} | **定位**：${loc}`);
      lines.push(`- **说明**：${f.description}`);
      if (f.snippet) {
        lines.push(`- **脱敏片段**：\`${f.snippet.replace(/`/g, '\\`')}\``);
      }
      lines.push(`- **整改建议**：${f.suggestion}`);
      lines.push('');
    }
  }

  lines.push('## 四、接入整改行动清单（离线建议）');
  lines.push('');
  lines.push(report.offlineAdvice.summary);
  lines.push('');

  if (report.offlineAdvice.blockers.length > 0) {
    lines.push('### 接入阻塞项');
    for (const blocker of report.offlineAdvice.blockers) {
      lines.push(`- ${blocker}`);
    }
    lines.push('');
  }

  for (const step of report.offlineAdvice.actionPlan) {
    lines.push(`- **[${step.priority}] ${step.title}**：${step.detail}`);
    if (step.command) {
      lines.push(`  - 参考命令：\`${step.command}\``);
    }
  }

  if (report.offlineAdvice.suggestedEnvExample) {
    lines.push('');
    lines.push('### 建议补充的 `.env.example`');
    lines.push('```env');
    lines.push(report.offlineAdvice.suggestedEnvExample);
    lines.push('```');
  }

  if (report.aiReview?.content) {
    lines.push('');
    lines.push(`## 五、AI 深度接入建议（模型：${report.aiReview.model}）`);
    lines.push('');
    lines.push(report.aiReview.content);
  }

  return lines.join('\n');
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMarkdownReport(report: AuditReport) {
  const safeName = report.repo.name.replace(/[^A-Za-z0-9_.-]+/g, '-');
  const md = generateMarkdownReport(report);
  triggerDownload(md, `repo-checkup-${safeName}.md`, 'text/markdown;charset=utf-8');
}

export function downloadJsonReport(report: AuditReport) {
  const safeName = report.repo.name.replace(/[^A-Za-z0-9_.-]+/g, '-');
  const safeReport = sanitizeReportForOutput(report);
  const json = JSON.stringify(safeReport, null, 2);
  triggerDownload(json, `repo-checkup-${safeName}.json`, 'application/json;charset=utf-8');
}

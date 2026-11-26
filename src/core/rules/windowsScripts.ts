import { getExtension, getFileName, isIgnoredDirectoryPath } from '../fileFilter';
import type { Finding, RepoFileEntry } from '../../types/audit';

export interface WindowsScriptResult {
  findings: Finding[];
  windowsScripts: string[];
  score: number;
  deductions: { reason: string; points: number }[];
}

const WINDOWS_SCRIPT_EXTS = new Set(['bat', 'cmd', 'ps1', 'vbs']);

const WINDOWS_CMD_PATTERNS: Array<{ rx: RegExp; label: string }> = [
  { rx: /(^|[;&|]\s*)set\s+[A-Z0-9_]+=/i, label: 'CMD 专属 set 环境变量语法' },
  { rx: /\bxcopy\s+/i, label: 'Windows 专属 xcopy 命令' },
  { rx: /\b(cmd\s+\/c|powershell(\.exe)?\s+)/i, label: '显式调用 cmd/powershell' },
  { rx: /\b(del\s+\/[fqas]|rmdir\s+\/[sq])\b/i, label: 'Windows 专属删除命令参数' },
];

export function analyzeWindowsScripts(
  files: RepoFileEntry[],
  hasCrossPlatformStartup: boolean,
): WindowsScriptResult {
  const findings: Finding[] = [];
  const windowsScripts: string[] = [];
  const deductions: { reason: string; points: number }[] = [];
  let score = 100;

  const blobs = files.filter((f) => f.type === 'blob' && !isIgnoredDirectoryPath(f.path));

  for (const file of blobs) {
    const ext = getExtension(file.path);
    if (!WINDOWS_SCRIPT_EXTS.has(ext)) continue;

    windowsScripts.push(file.path);
    const isVbs = ext === 'vbs';
    const severity = isVbs || !hasCrossPlatformStartup ? 'high' : 'medium';

    const firstLines = file.content
      ? file.content
          .split(/\r?\n/)
          .slice(0, 4)
          .join('\n')
          .trim()
      : undefined;

    const extDescMap: Record<string, string> = {
      bat: 'Windows Batch 批处理脚本',
      cmd: 'Windows CMD 命令脚本',
      ps1: 'Windows PowerShell 脚本',
      vbs: '遗留 Windows VBScript 脚本（高风险且难以跨平台）',
    };

    findings.push({
      id: `win-script-${file.path}`,
      category: 'windows',
      severity,
      ruleId: `WIN_SCRIPT_${ext.toUpperCase()}`,
      title: `检出 Windows 专用脚本：${getFileName(file.path)}`,
      description: hasCrossPlatformStartup
        ? `文件 ${file.path} 为${extDescMap[ext]}。虽然仓库存在其他跨平台启动方式，但该脚本在 Linux/macOS 容器环境无法直接执行。`
        : `文件 ${file.path} 为${extDescMap[ext]}，且仓库未提供 .sh / Makefile / Dockerfile 等跨平台替代脚本，会直接阻塞 Linux CI 或容器化接入。`,
      filePath: file.path,
      lineNumber: 1,
      snippet: firstLines,
      suggestion: isVbs
        ? '移除 .vbs 静默启动脚本，改用标准进程管理器、Node/Python 跨平台入口或容器后台运行。'
        : '提供等价的 POSIX Shell（.sh）/ Makefile / Node 或 Python 跨平台脚本，确保 Linux 容器可直接启动。',
    });
  }

  // Secondary check: Windows-only idioms inside package.json scripts
  for (const file of blobs) {
    if (getFileName(file.path).toLowerCase() !== 'package.json' || !file.content) continue;
    try {
      const parsed = JSON.parse(file.content) as { scripts?: Record<string, string> };
      if (!parsed.scripts) continue;
      for (const [scriptName, cmd] of Object.entries(parsed.scripts)) {
        if (typeof cmd !== 'string') continue;
        const hit = WINDOWS_CMD_PATTERNS.find((p) => p.rx.test(cmd));
        if (hit) {
          findings.push({
            id: `win-pkg-script-${file.path}-${scriptName}`,
            category: 'windows',
            severity: 'medium',
            ruleId: 'WIN_PKG_SCRIPT_SYNTAX',
            title: `package.json 脚本 "${scriptName}" 含 Windows 专属命令`,
            description: `检测到 ${hit.label}，在 macOS/Linux 终端或 CI 流水线中执行可能报错或变量失效。`,
            filePath: file.path,
            snippet: `"${scriptName}": "${cmd}"`,
            suggestion: '改用 cross-env 设置环境变量，或用 Node.js 跨平台脚本（如 fs.cpSync / rimraf）替代系统专属命令。',
          });
        }
      }
    } catch {
      // ignore invalid package.json
    }
  }

  // Score calculation
  if (windowsScripts.length > 0) {
    const vbsCount = windowsScripts.filter((p) => getExtension(p) === 'vbs').length;
    if (!hasCrossPlatformStartup) {
      const baseDrop = Math.min(60, 28 + (windowsScripts.length - 1) * 12);
      score -= baseDrop;
      deductions.push({
        reason: `存在 ${windowsScripts.length} 个 Windows 专用脚本且缺少跨平台替代方案`,
        points: baseDrop,
      });
    } else {
      const baseDrop = Math.min(35, 12 + (windowsScripts.length - 1) * 7);
      score -= baseDrop;
      deductions.push({
        reason: `包含 ${windowsScripts.length} 个 Windows 专用脚本（已有部分跨平台替代）`,
        points: baseDrop,
      });
    }

    if (vbsCount > 0) {
      const vbsDrop = Math.min(20, vbsCount * 12);
      score -= vbsDrop;
      deductions.push({
        reason: `包含 ${vbsCount} 个遗留 .vbs 脚本，跨平台与安全兼容性极差`,
        points: vbsDrop,
      });
    }
  }

  const pkgWinFindings = findings.filter((f) => f.ruleId === 'WIN_PKG_SCRIPT_SYNTAX');
  if (pkgWinFindings.length > 0) {
    const drop = Math.min(20, pkgWinFindings.length * 10);
    score -= drop;
    deductions.push({
      reason: `package.json 中有 ${pkgWinFindings.length} 条脚本依赖 Windows 命令语法`,
      points: drop,
    });
  }

  return {
    findings,
    windowsScripts,
    score: Math.max(0, Math.min(100, score)),
    deductions,
  };
}

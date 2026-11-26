import { getExtension, getFileName, isDocOrTestPath, isIgnoredDirectoryPath } from '../fileFilter';
import { applyTieredDeductions } from '../scoring';
import type { Finding, RepoFileEntry, Severity } from '../../types/audit';

export interface SecretScanResult {
  findings: Finding[];
  secretFiles: string[];
  hasCriticalSecret: boolean;
  criticalCount: number;
  score: number;
  deductions: { reason: string; points: number }[];
}

export function maskSecret(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= 8) {
    return '****';
  }
  const head = cleaned.slice(0, Math.min(6, Math.floor(cleaned.length / 4)));
  const tail = cleaned.slice(-4);
  return `${head}****${tail}`;
}

export function isLikelyPlaceholder(value: string): boolean {
  const v = value.trim().replace(/^['"`]|['"`]$/g, '');
  if (!v || v.length < 6) return true;
  if (/^\$\{.+\}$/.test(v) || /^\{\{.+\}\}$/.test(v) || /^<.+>$/.test(v)) return true;
  if (/^(process\.env|import\.meta\.env|os\.getenv|os\.environ)/i.test(v)) return true;
  if (/^(your[_-]|my[_-]|example|sample|test[_-]?key|dummy|fake|placeholder|changeme|replace[_-]?me|insert[_-]?here|todo|none|null|undefined|empty)/i.test(v)) {
    return true;
  }
  if (/^[x*._-]+$/i.test(v)) return true;
  if (/^(123456|abcdef|000000)/i.test(v) && v.length < 16) return true;
  return false;
}

function redactLineWithMatch(line: string, matchStr: string): string {
  const masked = maskSecret(matchStr);
  return line.replace(matchStr, masked).trim().slice(0, 180);
}

interface SecretRule {
  ruleId: string;
  title: string;
  rx: RegExp;
  severity: Severity;
  captureIndex?: number;
  suggestion: string;
  respectDocDowngrade?: boolean;
}

const SECRET_RULES: SecretRule[] = [
  {
    ruleId: 'SEC_PRIVATE_KEY_BLOCK',
    title: '检测到私钥 PEM 内容块',
    rx: /(-----BEGIN\s+(?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----)/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '立即吊销并轮换该私钥，使用 git filter-repo 清理提交历史，改为通过密钥管理服务或运行时挂载注入。',
  },
  {
    ruleId: 'SEC_OPENAI_OR_SK_KEY',
    title: '检测到疑似 sk- API 密钥',
    rx: /(?<![A-Za-z0-9_-])(sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{18,})/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '立即在对应平台作废该 API Key 并重新签发，代码内改为读取环境变量（如 OPENAI_API_KEY）。',
  },
  {
    ruleId: 'SEC_TENCENT_AKID',
    title: '检测到腾讯云 SecretId（AKID）',
    rx: /(?<![A-Za-z0-9])(AKID[A-Za-z0-9]{20,})/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '立即在腾讯云 CAM 控制台禁用该密钥并轮换，使用环境变量或临时凭证 STS 替代硬编码。',
  },
  {
    ruleId: 'SEC_AWS_AKIA',
    title: '检测到 AWS Access Key（AKIA）',
    rx: /(?<![A-Za-z0-9])(AKIA[0-9A-Z]{16})/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '立即在 AWS IAM 轮换该 Access Key，改用 IAM Role 或环境变量注入。',
  },
  {
    ruleId: 'SEC_GITHUB_PAT',
    title: '检测到 GitHub 访问令牌（PAT）',
    rx: /(?<![A-Za-z0-9_])((?:ghp_|gho_|ghu_|ghs_|github_pat_)[A-Za-z0-9_]{24,})/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '立即在 GitHub Settings 中撤销该 Token，并改为通过 GitHub Actions Secrets 或运行时变量传入。',
  },
  {
    ruleId: 'SEC_SLACK_TOKEN',
    title: '检测到 Slack 令牌',
    rx: /(?<![A-Za-z0-9-])(xox[baprs]-[A-Za-z0-9-]{14,})/,
    severity: 'critical',
    captureIndex: 1,
    suggestion: '撤销该 Slack App Token 并改由环境变量加载。',
  },
  {
    ruleId: 'SEC_GOOGLE_API_KEY',
    title: '检测到 Google API Key',
    rx: /(?<![A-Za-z0-9_-])(AIza[0-9A-Za-z_-]{35})/,
    severity: 'high',
    captureIndex: 1,
    suggestion: '限制该 Key 的调用域/IP 并在必要时轮换，切勿明文写入仓库。',
  },
  {
    ruleId: 'SEC_BEARER_TOKEN',
    title: '检测到硬编码 Bearer 鉴权令牌',
    rx: /\bBearer\s+([A-Za-z0-9._-]{20,})/,
    severity: 'critical',
    captureIndex: 1,
    respectDocDowngrade: true,
    suggestion: '将 Bearer Token 从源码中移除，改为运行时从环境变量或认证接口动态获取。',
  },
  {
    ruleId: 'SEC_DB_URI_PASSWORD',
    title: '检测到带明文密码的数据库连接串',
    rx: /\b((?:postgres|postgresql|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s'"`]+:([^@\s'"`]{4,})@[^\s'"`]+)/i,
    severity: 'critical',
    captureIndex: 2,
    respectDocDowngrade: true,
    suggestion: '重置数据库密码并将连接串迁出仓库，通过 DATABASE_URL 环境变量注入。',
  },
  {
    ruleId: 'SEC_GENERIC_ASSIGNMENT',
    title: '检测到疑似硬编码密钥或密码赋值',
    rx: /(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?token|client[_-]?secret|db[_-]?password|passwd|password)\s*[:=]\s*['"`]([^'"`\s]{10,})['"`]/i,
    severity: 'high',
    captureIndex: 1,
    respectDocDowngrade: true,
    suggestion: '移除明文凭据赋值，改为从环境变量或密钥保险箱读取，并在 .env.example 中保留占位名。',
  },
];

const SENSITIVE_KEY_EXTS = new Set(['pem', 'key', 'p12', 'pfx', 'jks', 'keystore']);

function isRealEnvFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (lower === '.env') return true;
  if (!lower.startsWith('.env.')) return false;
  if (/^\.env\.(example|sample|template|dist|defaults?)$/i.test(lower)) return false;
  return true;
}

/**
 * Redacts all secret patterns covered by SECRET_RULES (plus full/truncated PEM blocks and raw JWTs)
 * so exported reports, localStorage snapshots, and AI prompts never leak raw credentials.
 */
export function redactSecretsInText(input: string): string {
  if (!input) return input;

  // 1. Redact complete PEM private key blocks first
  let out = input.replace(
    /-----BEGIN\s+(?:[A-Z0-9 ]*\s+)?PRIVATE KEY-----[\s\S]*?-----END\s+(?:[A-Z0-9 ]*\s+)?PRIVATE KEY-----/g,
    '[REDACTED_PRIVATE_KEY]',
  );

  // 2. Redact truncated/unclosed PEM private key headers and any following key body lines
  out = out.replace(
    /-----BEGIN\s+(?:[A-Z0-9 ]*\s+)?PRIVATE KEY-----[\s\S]*/g,
    '[REDACTED_PRIVATE_KEY]',
  );

  // 3. Redact raw JWT tokens even outside Bearer headers
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    (m) => maskSecret(m),
  );

  // 4. Reuse every detection rule from SECRET_RULES line-by-line so redaction never lags behind detection
  const lines = out.split(/\r?\n/);
  const redactedLines = lines.map((line) => {
    let current = line;
    for (const rule of SECRET_RULES) {
      if (rule.ruleId === 'SEC_PRIVATE_KEY_BLOCK') continue;
      const flags = rule.rx.flags.includes('g') ? rule.rx.flags : `${rule.rx.flags}g`;
      const globalRx = new RegExp(rule.rx.source, flags);
      current = current.replace(globalRx, (...args) => {
        const fullMatch = args[0] as string;
        const captureIdx = rule.captureIndex ?? 0;
        const captured = (captureIdx > 0 ? (args[captureIdx] as string | undefined) : fullMatch) ?? fullMatch;
        if (!captured || isLikelyPlaceholder(captured)) {
          return fullMatch;
        }
        if (rule.ruleId === 'SEC_BEARER_TOKEN' && /[\${}<>]/.test(captured)) {
          return fullMatch;
        }
        return fullMatch.replace(captured, maskSecret(captured));
      });
    }
    return current;
  });

  return redactedLines.join('\n');
}

export function analyzeSecrets(files: RepoFileEntry[]): SecretScanResult {
  const findings: Finding[] = [];
  const secretFileSet = new Set<string>();

  const blobs = files.filter((f) => f.type === 'blob' && !isIgnoredDirectoryPath(f.path));

  // 1. File-level sensitive file detection (works on full repo tree)
  for (const file of blobs) {
    const name = getFileName(file.path);
    const lowerName = name.toLowerCase();
    const ext = getExtension(file.path);

    if (isRealEnvFile(name)) {
      let hasNonPlaceholderValue = true;
      if (file.content !== undefined) {
        const kvLines = file.content
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#') && l.includes('='));
        hasNonPlaceholderValue = kvLines.some((line) => {
          const val = line.slice(line.indexOf('=') + 1).trim();
          return !isLikelyPlaceholder(val);
        });
      }

      secretFileSet.add(file.path);
      findings.push({
        id: `sec-env-file-${file.path}`,
        category: 'secrets',
        severity: hasNonPlaceholderValue ? 'critical' : 'medium',
        ruleId: 'SEC_ENV_COMMITTED',
        title: `敏感环境文件直接入库：${file.path}`,
        description: hasNonPlaceholderValue
          ? `${file.path} 已直接提交到 Git 仓库且包含非占位配置值，极易导致生产密钥或数据库凭据泄露。`
          : `${file.path} 直接入库（虽然当前值疑似占位符，但仍不符合安全规范）。`,
        filePath: file.path,
        suggestion:
          '将 .env* 加入 .gitignore，从仓库中执行 git rm --cached .env 移除跟踪，仅保留脱敏后的 .env.example。',
      });
    } else if (
      SENSITIVE_KEY_EXTS.has(ext) ||
      lowerName === 'id_rsa' ||
      lowerName === 'id_ed25519' ||
      lowerName === 'credentials.json' ||
      /^service[-_]?account.*\.json$/i.test(lowerName)
    ) {
      secretFileSet.add(file.path);
      findings.push({
        id: `sec-key-file-${file.path}`,
        category: 'secrets',
        severity: 'critical',
        ruleId: 'SEC_KEY_FILE_COMMITTED',
        title: `私钥或凭据文件直接入库：${file.path}`,
        description: `仓库中包含敏感密钥/证书文件 ${file.path}，公开托管会导致密钥立即暴露。`,
        filePath: file.path,
        suggestion: '立即撤销并重新签发该证书/私钥，将其加入 .gitignore 并清理 Git 历史记录。',
      });
    }
  }

  // 2. Content-level line-by-line secret scanning
  for (const file of blobs) {
    if (!file.content) continue;
    const name = getFileName(file.path).toLowerCase();
    const isTemplateFile = /^\.env\.(example|sample|template|dist)$/i.test(name);
    const docOrTest = isDocOrTestPath(file.path);

    const lines = file.content.split(/\r?\n/);
    let perFileCount = 0;

    for (let i = 0; i < lines.length; i++) {
      if (perFileCount >= 12) break;
      const line = lines[i];
      if (!line.trim() || line.length > 2000) continue;

      for (const rule of SECRET_RULES) {
        if (isTemplateFile && rule.ruleId === 'SEC_GENERIC_ASSIGNMENT') continue;

        const match = line.match(rule.rx);
        if (!match) continue;

        const captured = match[rule.captureIndex ?? 0] ?? match[0];
        if (rule.ruleId !== 'SEC_PRIVATE_KEY_BLOCK' && isLikelyPlaceholder(captured)) {
          continue;
        }

        if (rule.ruleId === 'SEC_BEARER_TOKEN' && /[\${}<>]/.test(captured)) {
          continue;
        }

        let severity: Severity = rule.severity;
        if (docOrTest && rule.respectDocDowngrade) {
          severity = 'medium';
        }

        const masked =
          rule.ruleId === 'SEC_PRIVATE_KEY_BLOCK'
            ? '-----BEGIN *** PRIVATE KEY-----'
            : maskSecret(captured);

        const snippet =
          rule.ruleId === 'SEC_PRIVATE_KEY_BLOCK'
            ? '-----BEGIN *** PRIVATE KEY----- (内容已脱敏隐藏)'
            : redactLineWithMatch(line, captured);

        perFileCount++;
        secretFileSet.add(file.path);

        findings.push({
          id: `sec-line-${file.path}-${i + 1}-${rule.ruleId}`,
          category: 'secrets',
          severity,
          ruleId: rule.ruleId,
          title: rule.title,
          description: `在 ${file.path} 第 ${i + 1} 行检出敏感凭据模式（已自动脱敏为 ${masked}）。`,
          filePath: file.path,
          lineNumber: i + 1,
          snippet,
          matchedPreview: masked,
          suggestion: rule.suggestion,
          isDocOrTest: docOrTest,
        });

        break;
      }
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;

  const { score, deductions } = applyTieredDeductions(100, [
    {
      count: criticalCount,
      base: 50,
      perExtra: 15,
      cap: 90,
      reason: (c) => `检出 ${c} 项高危密钥/私钥/.env 泄露风险`,
    },
    {
      count: highCount,
      base: 15,
      cap: 35,
      reason: (c) => `检出 ${c} 项硬编码密钥或敏感赋值`,
    },
    {
      count: mediumCount,
      base: 6,
      cap: 18,
      reason: (c) => `检出 ${c} 项中危凭据或文档示例风险`,
    },
  ]);

  return {
    findings,
    secretFiles: Array.from(secretFileSet),
    hasCriticalSecret: criticalCount > 0,
    criticalCount,
    score,
    deductions,
  };
}

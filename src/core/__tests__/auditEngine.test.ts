import { describe, expect, it } from 'vitest';
import { runRepositoryAudit } from '../auditEngine';
import { maskSecret, redactSecretsInText } from '../rules/secrets';
import { OFFLINE_PRESETS, SAMPLE_TENCENT_AKID } from '../../data/presets';
import { parseGitHubUrl } from '../../services/githubIngestor';
import { buildDesensitizedPrompt } from '../../services/aiAdvisor';
import { generateMarkdownReport, sanitizeReportForOutput } from '../../utils/exportReport';
import type { RepoSnapshot } from '../../types/audit';

describe('parseGitHubUrl', () => {
  it('parses standard URLs, .git suffix, slash branches, and owner/repo shorthand', () => {
    expect(parseGitHubUrl('https://github.com/vercel/next.js')).toEqual({
      owner: 'vercel',
      repo: 'next.js',
      branch: undefined,
    });
    expect(parseGitHubUrl('https://github.com/foo/bar.git')).toEqual({
      owner: 'foo',
      repo: 'bar',
      branch: undefined,
    });
    expect(parseGitHubUrl('https://github.com/foo/bar/tree/feature/sub-branch')).toEqual({
      owner: 'foo',
      repo: 'bar',
      branch: 'feature/sub-branch',
    });
    expect(parseGitHubUrl('vitejs/vite')).toEqual({
      owner: 'vitejs',
      repo: 'vite',
    });
    expect(parseGitHubUrl('not a url')).toBeNull();
  });
});

describe('runRepositoryAudit on offline presets', () => {
  it('scores healthy preset as Grade A with zero high/critical risks', () => {
    const healthy = OFFLINE_PRESETS.find((p) => p.id === 'preset-healthy')!;
    const report = runRepositoryAudit(healthy.snapshot);

    expect(report.grade).toBe('A');
    expect(report.overallScore).toBeGreaterThanOrEqual(90);
    expect(report.cappedByCritical).toBe(false);
    expect(report.stats.critical).toBe(0);
    expect(report.stats.high).toBe(0);
    expect(report.stats.secretFiles).toHaveLength(0);
    expect(report.stats.windowsScripts).toHaveLength(0);
  });

  it('detects Windows scripts and hardcoded paths on mixed preset', () => {
    const mixed = OFFLINE_PRESETS.find((p) => p.id === 'preset-mixed')!;
    const report = runRepositoryAudit(mixed.snapshot);

    expect(report.cappedByCritical).toBe(false);
    expect(report.stats.windowsScripts).toEqual(
      expect.arrayContaining(['run_report.bat', 'deploy.ps1']),
    );
    expect(report.stats.hardcodedPathFiles).toEqual(
      expect.arrayContaining(['src/main.py', 'run_report.bat', 'deploy.ps1']),
    );
    expect(report.findings.some((f) => f.ruleId === 'PATH_MACOS_USERS')).toBe(true);
    expect(report.findings.some((f) => f.ruleId === 'PATH_WIN_DRIVE')).toBe(true);
    expect(report.overallScore).toBeLessThan(75);
  });

  it('triggers critical security cap, exports blockers, and redacts all secrets on critical preset', () => {
    const critical = OFFLINE_PRESETS.find((p) => p.id === 'preset-critical')!;
    const report = runRepositoryAudit(critical.snapshot);

    expect(report.cappedByCritical).toBe(true);
    expect(report.grade).toBe('D');
    expect(report.readinessLabel).toBe('高危阻断');
    expect(report.overallScore).toBeLessThanOrEqual(48);

    const ruleIds = new Set(report.findings.map((f) => f.ruleId));
    expect(ruleIds.has('SEC_ENV_COMMITTED')).toBe(true);
    expect(ruleIds.has('SEC_OPENAI_OR_SK_KEY')).toBe(true);
    expect(ruleIds.has('SEC_TENCENT_AKID')).toBe(true);
    expect(ruleIds.has('SEC_PRIVATE_KEY_BLOCK')).toBe(true);
    expect(ruleIds.has('SEC_BEARER_TOKEN')).toBe(true);
    expect(ruleIds.has('WIN_SCRIPT_VBS')).toBe(true);
    expect(ruleIds.has('WIN_PKG_SCRIPT_SYNTAX')).toBe(true);

    const rawSecrets = [
      'sk-proj-9kLmN2pQrStUvWxYz0123456789AbCdEfGhIjKlMnOpQr',
      SAMPLE_TENCENT_AKID,
      'ProdPass2026!',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.demoSignature999',
    ];

    const serialized = JSON.stringify(sanitizeReportForOutput(report));
    const md = generateMarkdownReport(report);
    const prompt = buildDesensitizedPrompt(report);

    expect(md).toContain('### 接入阻塞项');

    for (const secret of rawSecrets) {
      expect(serialized).not.toContain(secret);
      expect(md).not.toContain(secret);
      expect(prompt).not.toContain(secret);
    }
  });
});

describe('false-positive control, boundary precision, and README redaction', () => {
  it('avoids /router and /mnt/abc false positives while catching /root and /mnt/c paths', () => {
    const snapshot: RepoSnapshot = {
      id: 'path-boundary-test',
      name: 'path-boundary-test',
      fullName: 'test/path-boundary-test',
      sourceType: 'preset',
      treeTruncated: false,
      totalFiles: 1,
      scannedContentFiles: 1,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: [
        {
          path: 'src/routes.ts',
          size: 240,
          type: 'blob',
          content: [
            'const route1 = "/router/home";',
            'const route2 = "/rootDir/index";',
            'const mount1 = "/mnt/abc/data";',
            'const realRoot = "/root/.ssh/id_rsa";',
            'const realWsl = "/mnt/c/Users/dev/file.txt";',
          ].join('\n'),
        },
      ],
    };

    const report = runRepositoryAudit(snapshot);
    const pathFindings = report.findings.filter((f) => f.category === 'paths');
    expect(pathFindings).toHaveLength(2);
    expect(pathFindings.map((f) => f.lineNumber)).toEqual([4, 5]);
  });

  it('ignores manifests/READMEs inside dist/vendor and warns when root README content is unfetched', () => {
    const snapshot: RepoSnapshot = {
      id: 'ignored-dir-test',
      name: 'ignored-dir-test',
      fullName: 'test/ignored-dir-test',
      sourceType: 'preset',
      treeTruncated: false,
      totalFiles: 3,
      scannedContentFiles: 1,
      skippedFiles: 2,
      scannedAt: new Date().toISOString(),
      files: [
        { path: 'README.md', size: 250000, type: 'blob' },
        { path: 'dist/package.json', size: 120, type: 'blob', content: '{"name":"dist-copy"}' },
        {
          path: 'package.json',
          size: 140,
          type: 'blob',
          content: '{"name":"real-app","scripts":{"start":"set NODE_ENV=prod && node a.js"}}',
        },
      ],
    };

    const report = runRepositoryAudit(snapshot);
    const readmeItem = report.completenessItems.find((i) => i.key === 'readme-exists');
    expect(readmeItem?.status).toBe('warn');

    const manifestItem = report.completenessItems.find((i) => i.key === 'dep-manifest');
    expect(manifestItem?.matchedFiles).toEqual(['package.json']);

    const winDim = report.dimensions.find((d) => d.key === 'windows');
    expect(winDim?.summary).toContain('package.json');
  });

  it('redacts secrets in README before truncation including PEM blocks, Bearer JWT, and DB passwords', () => {
    const pemKey = 'MIIEowIBAAKCAQEAv1secretBodyMaterialThatMustNeverLeak999999';
    const bearerJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.secretSig12345';
    const dbPass = 'UltraSecretDbPass88!';
    const padding = 'A'.repeat(750);

    const snapshot: RepoSnapshot = {
      id: 'readme-secret-test',
      name: 'readme-secret-test',
      fullName: 'test/readme-secret-test',
      sourceType: 'preset',
      treeTruncated: false,
      totalFiles: 1,
      scannedContentFiles: 1,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: [
        {
          path: 'README.md',
          size: 1100,
          type: 'blob',
          content: `# Title\nAuth: Bearer ${bearerJwt}\nDB: postgres://admin:${dbPass}@db.internal:5432/app\n${padding}\n-----BEGIN RSA PRIVATE KEY-----\n${pemKey}\n-----END RSA PRIVATE KEY-----`,
        },
      ],
    };

    const report = runRepositoryAudit(snapshot);
    const prompt = buildDesensitizedPrompt(report);
    const jsonText = JSON.stringify(sanitizeReportForOutput(report));

    for (const secret of [pemKey, bearerJwt, dbPass]) {
      expect(report.stats.readmeExcerpt).not.toContain(secret);
      expect(prompt).not.toContain(secret);
      expect(jsonText).not.toContain(secret);
    }

    expect(redactSecretsInText('-----BEGIN RSA PRIVATE KEY-----\nUNCLOSED_BODY_DATA')).toBe(
      '[REDACTED_PRIVATE_KEY]',
    );
  });

  it('downgrades doc paths, ignores shebangs & Dockerfile /opt, and masks secrets cleanly', () => {
    const snapshot: RepoSnapshot = {
      id: 'fp-test',
      name: 'fp-test',
      fullName: 'test/fp-test',
      sourceType: 'preset',
      treeTruncated: false,
      totalFiles: 4,
      scannedContentFiles: 4,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: [
        {
          path: 'README.md',
          size: 300,
          type: 'blob',
          content: `# Demo\n## 安装\nnpm install\n## 启动\nnpm run dev\n## 配置\n参考 .env.example，本机路径示例 C:\\Users\\demo\\project`,
        },
        {
          path: '.env.example',
          size: 100,
          type: 'blob',
          content: 'OPENAI_API_KEY=your_openai_key_here\nDB_PASSWORD=changeme_placeholder\n',
        },
        {
          path: 'Dockerfile',
          size: 120,
          type: 'blob',
          content: 'FROM node:22\nWORKDIR /app\nRUN ls "/opt/tools/bin"\n',
        },
        {
          path: 'scripts/run.sh',
          size: 80,
          type: 'blob',
          content: '#!/usr/bin/env bash\necho "ok"\n',
        },
      ],
    };

    const report = runRepositoryAudit(snapshot);
    expect(report.stats.secretFiles).toHaveLength(0);

    const pathFindings = report.findings.filter((f) => f.category === 'paths');
    expect(pathFindings).toHaveLength(1);
    expect(pathFindings[0].filePath).toBe('README.md');
    expect(pathFindings[0].severity).toBe('low');
    expect(pathFindings[0].isDocOrTest).toBe(true);

    expect(maskSecret('short')).toBe('****');
    const masked = maskSecret('sk-proj-1234567890abcdef');
    expect(masked).toContain('****');
    expect(masked).not.toContain('1234567890');
  });
});

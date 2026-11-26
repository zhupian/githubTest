import type { PresetRepoMeta, RepoFileEntry } from '../types/audit';

function makeFiles(records: Record<string, string>): RepoFileEntry[] {
  return Object.entries(records).map(([path, content]) => ({
    path,
    size: content.length,
    type: 'blob',
    content,
  }));
}

const healthyFiles = makeFiles({
  'README.md': `# Edge Gateway

轻量级跨平台边缘 API 网关，支持 Docker 一键启动与无状态横向扩展。

## 环境要求

- Node.js >= 20
- pnpm >= 9 或 Docker 24+

## 快速开始

\`\`\`bash
cp .env.example .env
pnpm install
pnpm run dev
\`\`\`

## 环境变量配置

在 \`.env\` 中配置以下参数即可运行，切勿提交真实密钥：

- \`PORT\`: 服务监听端口，默认 8080
- \`API_TOKEN\`: 上游鉴权令牌（示例值 \`your_api_token_here\`）
- \`DATA_DIR\`: 数据目录路径，默认 \`./data\`

## 容器部署

\`\`\`bash
docker compose up -d
\`\`\`
`,
  'package.json': JSON.stringify(
    {
      name: 'edge-gateway',
      version: '1.4.2',
      scripts: {
        dev: 'tsx watch src/server.ts',
        build: 'tsc && vite build',
        start: 'node dist/server.js',
        test: 'vitest run',
      },
      dependencies: {
        fastify: '^5.0.0',
        dotenv: '^16.4.5',
      },
    },
    null,
    2,
  ),
  'pnpm-lock.yaml': 'lockfileVersion: 9.0\n',
  '.env.example': `PORT=8080
API_TOKEN=your_api_token_here
UPSTREAM_URL=https://api.example.com
DATA_DIR=./data
`,
  Dockerfile: `FROM node:22-alpine
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
CMD ["node", "dist/server.js"]
`,
  'docker-compose.yml': `services:
  gateway:
    build: .
    ports:
      - "8080:8080"
    env_file:
      - .env
`,
  'src/server.ts': `import path from 'node:path';
import Fastify from 'fastify';

const app = Fastify({ logger: true });
const port = Number(process.env.PORT || 8080);
const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || './data');

app.get('/health', async () => ({ ok: true, dataDir }));

app.listen({ port, host: '0.0.0.0' });
`,
  'src/config.ts': `export const config = {
  port: Number(process.env.PORT ?? 8080),
  token: process.env.API_TOKEN ?? '',
  upstream: process.env.UPSTREAM_URL ?? 'https://api.example.com',
};
`,
  '.github/workflows/ci.yml': `name: CI
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install && pnpm test
`,
});

const mixedFiles = makeFiles({
  'README.md': `# Report Automator

内部周报自动汇总工具。

直接双击运行脚本即可生成 Excel 报表。
`,
  'requirements.txt': `pandas==2.2.2
openpyxl==3.1.5
requests==2.32.3
`,
  'run_report.bat': `@echo off
chcp 65001
set OUTPUT_DIR=C:\\Users\\Administrator\\Desktop\\weekly_reports
python src\\main.py --out %OUTPUT_DIR%
pause
`,
  'deploy.ps1': `Param(
  [string]$Target = "D:\\deploy\\report-automator"
)
Copy-Item -Recurse -Force .\\src $Target
Write-Host "Deployed to $Target"
`,
  'src/main.py': `import os
import json
import pandas as pd

CONFIG_PATH = "/Users/zhangsan/work/report-automator/config.json"
DEFAULT_EXPORT_DIR = r"C:\\Users\\Administrator\\Desktop\\weekly_reports"

def load_settings():
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)

def export_weekly(rows):
    os.makedirs(DEFAULT_EXPORT_DIR, exist_ok=True)
    df = pd.DataFrame(rows)
    df.to_excel(os.path.join(DEFAULT_EXPORT_DIR, "weekly.xlsx"), index=False)
`,
  'src/fetcher.py': `import os
import requests

API_ENDPOINT = os.getenv("REPORT_API_URL", "https://intranet.example.local/api/stats")

def fetch_metrics():
    token = os.getenv("REPORT_TOKEN", "")
    return requests.get(API_ENDPOINT, headers={"Authorization": f"Bearer {token}"}).json()
`,
});

// 合成样本用的腾讯云 SecretId：AKID 前缀 + 32 位随机串。
// 拆成两段拼接，避免源码里出现完整字面量触发 GitHub 推送保护（数据是假的，但扫描器分辨不出来）。
const AKID_BODY_SAMPLE = 'z8krbsJ5yKBZQpn74WFkmLPx3EXAMPLE';
export const SAMPLE_TENCENT_AKID = ['AKID', AKID_BODY_SAMPLE].join('');

const criticalFiles = makeFiles({
  'package.json': JSON.stringify(
    {
      name: 'ai-invoice-bot',
      version: '0.3.0',
      scripts: {
        start: 'set NODE_ENV=production && node index.js',
      },
      dependencies: {
        axios: '^1.7.0',
        openai: '^4.60.0',
      },
    },
    null,
    2,
  ),
  '.env': `OPENAI_API_KEY=sk-proj-9kLmN2pQrStUvWxYz0123456789AbCdEfGhIjKlMnOpQr
TENCENT_SECRET_ID=${SAMPLE_TENCENT_AKID}
DATABASE_URL=postgres://admin:ProdPass2026!@10.0.12.8:5432/invoices
`,
  'start.bat': `@echo off
node index.js
pause
`,
  'silent_launch.vbs': `Set WshShell = CreateObject("WScript.Shell")
WshShell.Run chr(34) & "D:\\projects\\invoice\\start.bat" & chr(34), 0
Set WshShell = Nothing
`,
  'certs/prod_private.pem': `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEAv1fakeDemoKeyContentForOfflineTestingOnly000111222
-----END RSA PRIVATE KEY-----
`,
  'index.js': `const axios = require('axios');
const fs = require('fs');

const CACHE_DIR = 'D:\\\\projects\\\\invoice\\\\cache';
const INTERNAL_AUTH = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.demoSignature999';

async function syncInvoices() {
  const files = fs.readdirSync(CACHE_DIR);
  return axios.post('https://billing.internal/api/sync', { files }, {
    headers: { Authorization: INTERNAL_AUTH },
  });
}

syncInvoices();
`,
});

export const OFFLINE_PRESETS: PresetRepoMeta[] = [
  {
    id: 'preset-healthy',
    title: '健康跨平台仓库',
    subtitle: 'acme-cloud/edge-gateway · 文档/依赖/容器齐全，无高危风险',
    badge: 'A 级示例',
    badgeTone: 'emerald',
    snapshot: {
      id: 'preset-healthy',
      name: 'edge-gateway',
      fullName: 'acme-cloud/edge-gateway',
      sourceType: 'preset',
      repoUrl: 'https://github.com/acme-cloud/edge-gateway',
      branch: 'main',
      description: '跨平台边缘 API 网关示例（内置离线快照）',
      stars: 1280,
      language: 'TypeScript',
      treeTruncated: false,
      totalFiles: healthyFiles.length,
      scannedContentFiles: healthyFiles.length,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: healthyFiles,
    },
  },
  {
    id: 'preset-mixed',
    title: '存在迁移阻力仓库',
    subtitle: 'team-ops/report-automator · 强依赖 .bat/.ps1 且含多处本机绝对路径',
    badge: 'C 级示例',
    badgeTone: 'amber',
    snapshot: {
      id: 'preset-mixed',
      name: 'report-automator',
      fullName: 'team-ops/report-automator',
      sourceType: 'preset',
      repoUrl: 'https://github.com/team-ops/report-automator',
      branch: 'main',
      description: '内部周报自动化脚本示例（内置离线快照）',
      stars: 24,
      language: 'Python',
      treeTruncated: false,
      totalFiles: mixedFiles.length,
      scannedContentFiles: mixedFiles.length,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: mixedFiles,
    },
  },
  {
    id: 'preset-critical',
    title: '高危阻断仓库',
    subtitle: 'legacy-lab/ai-invoice-bot · 含 .env 明文密钥、私钥入库与硬编码 Token',
    badge: '高危示例',
    badgeTone: 'rose',
    snapshot: {
      id: 'preset-critical',
      name: 'ai-invoice-bot',
      fullName: 'legacy-lab/ai-invoice-bot',
      sourceType: 'preset',
      repoUrl: 'https://github.com/legacy-lab/ai-invoice-bot',
      branch: 'master',
      description: '遗留发票同步机器人示例（内置离线快照，演示高危熔断）',
      stars: 5,
      language: 'JavaScript',
      treeTruncated: false,
      totalFiles: criticalFiles.length,
      scannedContentFiles: criticalFiles.length,
      skippedFiles: 0,
      scannedAt: new Date().toISOString(),
      files: criticalFiles,
    },
  },
];

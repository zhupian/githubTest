# RepoCheckup · Git 仓库接入体检台

纯前端、零后端、支持离线运行的 Git 仓库接入体检工具。只需输入公开 GitHub 仓库链接，或直接上传本地项目目录 / ZIP 压缩包，即可在浏览器内完成工程完整度、跨平台兼容性、路径可移植性与敏感密钥风险扫描，输出可视化体检看板与接入就绪度评分。

## 核心能力

- **三种输入方式（在线 / 离线双模）**：
  - **GitHub 直连**：支持完整仓库 URL、`owner/repo` 简写与指定分支，基于 GitHub REST API + `raw.githubusercontent.com` 分层并发拉取核心文本文件；可选填 GitHub Token 突破匿名 60 次/小时限流。
  - **本地目录 / ZIP 离线扫描**：浏览器本地读取文件夹或解压 `.zip`，零网络依赖、零数据上传。
  - **内置离线示例**：内置 A 级健康仓库、C 级迁移阻力仓库、D 级高危阻断仓库三份快照，断网即可完整演示全部指标。
- **四维体检引擎与误报控制**：
  - **工程完整度（35%）**：检测 README 存在性与安装/启动/配置要素、多语言依赖清单、Lockfile、启动脚本/容器编排及 `.env.example` 模板。
  - **跨平台兼容（20%）**：识别 `.bat` / `.cmd` / `.ps1` / `.vbs` Windows 专用脚本及 `package.json` 中的 Windows 专属命令语法，并结合是否具备跨平台替代方案分级定责。
  - **路径可移植性（20%）**：识别 `C:\`、`D:\`、`%USERPROFILE%`、UNC 路径、`/Users/`、`/home/` 及宿主机绝对路径；自动过滤 shebang、容器标准路径并对文档/测试示例降权。
  - **密钥与安全合规（25%）**：识别直接入库的 `.env` / 私钥文件，以及 `sk-`、`AKID`、`AKIA`、`ghp_`、`xox`、`Bearer`、PEM 私钥块、带密码数据库连接串等；所有命中结果强制脱敏，检出高危泄露自动触发**安全熔断封顶**。
- **可视化看板与报告导出**：
  - 接入就绪度半圆仪表盘、四维雷达图（悬停查看扣分项）、风险等级/类别联动筛选条、工程完整度矩阵、可搜索的风险明细与脱敏源码定位。
  - 支持导出 **Markdown** 与 **JSON** 体检报告，自动缓存本地扫描历史，支持浅色 / 深色主题切换。
- **双模式 AI 建议（加分项）**：
  - 默认提供零网络可用的**离线启发式接入建议**与 P0/P1/P2 改造行动清单（可自动生成 `.env.example` 模板）。
  - 支持前端直连 OpenAI 兼容接口（内置 DeepSeek、OpenAI、OpenRouter 及**本地 Ollama 离线模型**预设），流式输出深度点评；发送上下文前二次强制脱敏。

## 快速开始（PowerShell 7）

```powershell
# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 运行核心规则与脱敏单测
npm test

# 构建双产物：常规静态站点 dist/ 与可双击离线打开的单文件 dist-single/index.html
npm run build:all
```

## 离线交付说明

执行 `npm run build:all` 后会产出两份无外部 CDN 依赖的静态结果：

1. `dist/`：可直接部署至 GitHub Pages、Cloudflare Pages、Nginx 或任意静态托管。
2. `dist-single/index.html`：所有 JS 与 CSS 均已内联的单 HTML 文件，拷贝到离线机器双击即可使用本地目录 / ZIP 上传与内置示例体检功能。

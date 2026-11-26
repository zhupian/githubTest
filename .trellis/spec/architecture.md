# RepoCheckup Architecture & Contracts

## Execution Model

- Pure frontend SPA built with React + TypeScript + Vite + Tailwind CSS; zero backend server and zero external CDN fonts or scripts.
- Dual build output: standard static bundle in `dist/` (`npm run build`) and standalone double-clickable offline HTML in `dist-single/index.html` (`npm run build:single`).
- Supported input sources: GitHub public repos via browser-direct `api.github.com` + `raw.githubusercontent.com` (optional user PAT kept in memory), local directory upload (`webkitdirectory`), local `.zip` upload (`jszip`), and 3 built-in offline snapshots (`src/data/presets.ts`).

## Scanning Budget

- Full directory tree metadata is always analyzed with zero content-fetch cost (Windows script extensions, sensitive filenames like `.env` / `*.pem`, manifests, lockfiles).
- File content scanning uses priority ranking (`src/core/fileFilter.ts`): Tier 1 (README, `.env*`, key files, Windows scripts, dependency manifests) -> Tier 2 (Docker/Makefile/CI/config/entrypoints) -> Tier 3 (source files) -> Tier 4 (docs/tests).
- Ignored directories (`node_modules`, `.git`, `dist`, `build`, `vendor`, `.venv`, etc.), binary extensions, lockfile bodies, minified bundles, and files > 200 KB are skipped. Default content cap is 120 files for online GitHub scans and 500 files for local/ZIP offline scans.

## Scoring & Security Redaction Contract

- Four weighted dimensions: Engineering Completeness (35%), Cross-Platform Compatibility (20%), Path Portability (20%), Secrets & Security Compliance (25%).
- Critical Risk Cap: any `critical` secret finding (private key, `sk-`/`AKID`/`AKIA`/`ghp_`, committed real `.env`, hardcoded DB password, hardcoded JWT Bearer) caps the final score (max 55 for 1 critical, max 48 for 2+) and forces Grade D (`高危阻断`).
- False-positive controls: `.env.example` / `.env.sample` / `.env.template` are never flagged as committed `.env`; placeholder values are ignored; doc/test path matches are downgraded to `low` with `isDocOrTest: true`; shebangs and standard container paths in `Dockerfile`/CI are ignored.
- Strict Redaction: raw secret values must never appear in `Finding.snippet`, `Finding.matchedPreview`, exported Markdown/JSON reports, or AI prompts (`maskSecret` + secondary regex redaction in `src/services/aiAdvisor.ts`).

## AI Advisor Boundary

- Always renders deterministic offline heuristic advice (`OfflineAdvice`) without network.
- Optional BYOK OpenAI-compatible streaming client supports cloud providers (DeepSeek/OpenAI/OpenRouter) and local offline Ollama (`http://localhost:11434/v1`). API keys are not persisted to `localStorage` unless the user explicitly checks "本地记住 Key".

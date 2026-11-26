import { normalizeRepoPath, selectFilesToFetch } from '../core/fileFilter';
import type { RepoFileEntry, RepoSnapshot, ScanProgress } from '../types/audit';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  branch?: string;
}

export function parseGitHubUrl(input: string): ParsedGitHubRepo | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const shorthand = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (shorthand) {
    return { owner: shorthand[1], repo: shorthand[2] };
  }

  let urlStr = trimmed;
  if (/^github\.com\//i.test(urlStr)) {
    urlStr = `https://${urlStr}`;
  }

  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;

    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');
    let branch: string | undefined;

    if (segments.length >= 4 && (segments[2] === 'tree' || segments[2] === 'blob')) {
      // Preserve branch names containing slashes (e.g. feature/foo) for /tree/ links
      branch = decodeURIComponent(
        segments[2] === 'tree' ? segments.slice(3).join('/') : segments[3],
      );
    }

    return { owner, repo, branch };
  } catch {
    return null;
  }
}

interface GitHubRepoApiResponse {
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  default_branch: string;
  stargazers_count: number;
  language: string | null;
}

interface GitHubTreeResponse {
  truncated?: boolean;
  tree?: Array<{
    path: string;
    type: 'blob' | 'tree' | string;
    size?: number;
  }>;
}

function buildHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

function formatGitHubError(status: number, headers: Headers, context: string): Error {
  const remaining = headers.get('x-ratelimit-remaining');
  const reset = headers.get('x-ratelimit-reset');
  if (status === 403 && remaining === '0') {
    const resetTime = reset
      ? new Date(Number(reset) * 1000).toLocaleTimeString('zh-CN', { hour12: false })
      : '稍后';
    return new Error(
      `GitHub API 匿名配额已耗尽（预计 ${resetTime} 恢复）。可在高级选项填入 GitHub Token，或改用本地目录 / ZIP 离线体检。`,
    );
  }
  if (status === 401) {
    return new Error('GitHub Token 无效或已过期，请检查后重试。');
  }
  if (status === 404) {
    return new Error(`未找到该仓库或分支（${context}），请确认链接正确且仓库为公开状态。`);
  }
  return new Error(`GitHub 接口请求失败（HTTP ${status}，${context}）。`);
}

async function fetchGitHubApi(
  url: string,
  headers: Record<string, string>,
  context: string,
  signal?: AbortSignal,
): Promise<Response> {
  try {
    const res = await fetch(url, { headers, signal });
    if (!res.ok) {
      throw formatGitHubError(res.status, res.headers, context);
    }
    return res;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('已取消扫描。');
    }
    if (err instanceof TypeError) {
      throw new Error('网络不可达或无法连接 GitHub，当前可直接使用本地目录 / ZIP 上传或内置离线示例。');
    }
    throw err;
  }
}

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export interface GitHubFetchOptions {
  token?: string;
  maxContentFiles?: number;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

export async function fetchGitHubRepository(
  rawInput: string,
  options: GitHubFetchOptions = {},
): Promise<RepoSnapshot> {
  const parsed = parseGitHubUrl(rawInput);
  if (!parsed) {
    throw new Error('请输入有效的 GitHub 仓库链接或 owner/repo 格式，例如 https://github.com/vercel/next.js');
  }

  const {
    token,
    maxContentFiles = 120,
    concurrency = 6,
    signal,
    onProgress,
  } = options;

  const headers = buildHeaders(token);

  onProgress?.({
    stage: 'fetching-meta',
    message: `正在获取 ${parsed.owner}/${parsed.repo} 仓库元信息...`,
    current: 0,
    total: 1,
  });

  const metaRes = await fetchGitHubApi(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
    headers,
    `${parsed.owner}/${parsed.repo}`,
    signal,
  );
  const repoInfo = (await metaRes.json()) as GitHubRepoApiResponse;

  const branch = parsed.branch || repoInfo.default_branch || 'main';
  const encodedBranch = encodePathSegments(branch);

  onProgress?.({
    stage: 'fetching-tree',
    message: `正在拉取 ${branch} 分支完整目录树...`,
    current: 0,
    total: 1,
  });

  const treeRes = await fetchGitHubApi(
    `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodedBranch}?recursive=1`,
    headers,
    `分支 ${branch}`,
    signal,
  );

  const treeData = (await treeRes.json()) as GitHubTreeResponse;
  const allEntries: RepoFileEntry[] = (treeData.tree ?? [])
    .filter((item) => item.type === 'blob')
    .map((item) => ({
      path: normalizeRepoPath(item.path),
      size: item.size ?? 0,
      type: 'blob' as const,
    }));

  const selected = selectFilesToFetch(allEntries, maxContentFiles);
  const selectedMap = new Map<string, RepoFileEntry>(selected.map((f) => [f.path, f]));

  let completed = 0;
  let fetchedSuccess = 0;
  onProgress?.({
    stage: 'fetching-files',
    message: `目录树共 ${allEntries.length} 个文件，正在分层拉取 ${selected.length} 个高优先级文本文件...`,
    current: 0,
    total: selected.length,
  });

  let cursor = 0;
  const worker = async () => {
    while (cursor < selected.length) {
      if (signal?.aborted) return;
      const idx = cursor++;
      const file = selected[idx];
      const encodedPath = encodePathSegments(file.path);
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/${encodedBranch}/${encodedPath}`;
        let res = await fetch(rawUrl, { signal });

        if (!res.ok && token?.trim()) {
          const apiUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
          res = await fetch(apiUrl, {
            headers: {
              Authorization: `Bearer ${token.trim()}`,
              Accept: 'application/vnd.github.raw+json',
            },
            signal,
          });
        }

        if (res.ok) {
          const text = await res.text();
          if (!text.includes('\u0000')) {
            file.content = text;
            fetchedSuccess++;
          }
        } else {
          file.fetchError = `HTTP ${res.status}`;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        file.fetchError = 'fetch_failed';
      } finally {
        completed++;
        onProgress?.({
          stage: 'fetching-files',
          message: `正在读取核心与高风险文件（${completed}/${selected.length}）...`,
          current: completed,
          total: selected.length,
        });
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, selected.length)) }, () =>
    worker(),
  );
  await Promise.all(workers);

  if (signal?.aborted) {
    throw new Error('已取消扫描。');
  }

  const mergedFiles = allEntries.map((entry) => selectedMap.get(entry.path) ?? entry);

  return {
    id: `gh-${repoInfo.full_name}-${Date.now()}`,
    name: repoInfo.name,
    fullName: repoInfo.full_name,
    sourceType: 'github',
    repoUrl: repoInfo.html_url,
    branch,
    description: repoInfo.description ?? undefined,
    stars: repoInfo.stargazers_count,
    language: repoInfo.language ?? undefined,
    treeTruncated: Boolean(treeData.truncated),
    totalFiles: allEntries.length,
    scannedContentFiles: fetchedSuccess,
    skippedFiles: Math.max(0, allEntries.length - fetchedSuccess),
    scannedAt: new Date().toISOString(),
    files: mergedFiles,
  };
}

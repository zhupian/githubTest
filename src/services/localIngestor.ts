import JSZip from 'jszip';
import { MAX_TEXT_FILE_BYTES, normalizeRepoPath, selectFilesToFetch } from '../core/fileFilter';
import type { RepoFileEntry, RepoSnapshot, ScanProgress } from '../types/audit';

export interface LocalFileItem {
  file: File;
  relativePath: string;
}

export interface LocalIngestOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
  maxContentFiles?: number;
  concurrency?: number;
}

function stripCommonRoot(paths: string[]): { rootName: string | null; stripPrefix: string } {
  if (paths.length === 0) return { rootName: null, stripPrefix: '' };
  const firstSlash = paths[0].indexOf('/');
  if (firstSlash <= 0) return { rootName: null, stripPrefix: '' };

  const prefix = paths[0].slice(0, firstSlash + 1);
  const allShare = paths.every((p) => p.startsWith(prefix));
  if (!allShare) return { rootName: null, stripPrefix: '' };

  return { rootName: prefix.slice(0, -1), stripPrefix: prefix };
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new Error('已取消扫描。');
  }
}

async function runBoundedPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let cursor = 0;
  const runner = async () => {
    while (cursor < items.length) {
      if (signal?.aborted) return;
      const idx = cursor++;
      await worker(items[idx]);
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () =>
    runner(),
  );
  await Promise.all(workers);
  throwIfAborted(signal);
}

function isLocalFileItem(item: File | LocalFileItem): item is LocalFileItem {
  return 'file' in item && 'relativePath' in item;
}

export async function ingestLocalFolder(
  input: FileList | File[] | LocalFileItem[],
  options: LocalIngestOptions = {},
): Promise<RepoSnapshot> {
  const { signal, onProgress, maxContentFiles = 500, concurrency = 8 } = options;

  const rawItems: Array<File | LocalFileItem> = Array.isArray(input) ? input : Array.from(input);
  const normalizedItems: LocalFileItem[] = rawItems.map((item) => {
    if (isLocalFileItem(item)) {
      return { file: item.file, relativePath: normalizeRepoPath(item.relativePath) };
    }
    const rawRel = (item as File & { webkitRelativePath?: string }).webkitRelativePath || item.name;
    return { file: item, relativePath: normalizeRepoPath(rawRel) };
  });

  if (normalizedItems.length === 0) {
    throw new Error('未选择任何文件。');
  }

  throwIfAborted(signal);

  onProgress?.({
    stage: 'fetching-tree',
    message: `正在索引本地目录（共 ${normalizedItems.length} 个文件）...`,
    current: 0,
    total: normalizedItems.length,
  });

  const { rootName, stripPrefix } = stripCommonRoot(normalizedItems.map((i) => i.relativePath));

  const fileLookup = new Map<string, File>();
  const allEntries: RepoFileEntry[] = [];

  for (const item of normalizedItems) {
    const relPath = stripPrefix ? item.relativePath.slice(stripPrefix.length) : item.relativePath;
    if (!relPath) continue;
    fileLookup.set(relPath, item.file);
    allEntries.push({
      path: relPath,
      size: item.file.size,
      type: 'blob',
    });
  }

  const selected = selectFilesToFetch(allEntries, maxContentFiles);
  const selectedMap = new Map<string, RepoFileEntry>(selected.map((f) => [f.path, f]));

  let readCount = 0;
  let successCount = 0;

  await runBoundedPool(
    selected,
    concurrency,
    async (entry) => {
      const file = fileLookup.get(entry.path);
      if (file) {
        try {
          const text = await file.text();
          if (signal?.aborted) return;
          if (!text.includes('\u0000')) {
            entry.content = text;
            successCount++;
          }
        } catch {
          entry.fetchError = 'read_failed';
        }
      }
      readCount++;
      if (readCount % 8 === 0 || readCount === selected.length) {
        onProgress?.({
          stage: 'fetching-files',
          message: `正在离线读取本地文件内容（${readCount}/${selected.length}）...`,
          current: readCount,
          total: selected.length,
        });
      }
    },
    signal,
  );

  const repoName = rootName || 'local-repository';
  const merged = allEntries.map((entry) => selectedMap.get(entry.path) ?? entry);

  return {
    id: `local-${repoName}-${Date.now()}`,
    name: repoName,
    fullName: `local/${repoName}`,
    sourceType: 'local-folder',
    description: '本地目录离线扫描',
    treeTruncated: false,
    totalFiles: allEntries.length,
    scannedContentFiles: successCount,
    skippedFiles: Math.max(0, allEntries.length - successCount),
    scannedAt: new Date().toISOString(),
    files: merged,
  };
}

export async function ingestZipArchive(
  zipFile: File,
  options: LocalIngestOptions = {},
): Promise<RepoSnapshot> {
  const { signal, onProgress, maxContentFiles = 500, concurrency = 8 } = options;

  throwIfAborted(signal);

  onProgress?.({
    stage: 'fetching-tree',
    message: `正在浏览器内解压 ${zipFile.name}...`,
    current: 0,
    total: 1,
  });

  const buffer = await zipFile.arrayBuffer();
  throwIfAborted(signal);

  const zip = await JSZip.loadAsync(buffer);
  throwIfAborted(signal);

  const rawEntries: Array<{ rawPath: string; obj: JSZip.JSZipObject }> = [];
  zip.forEach((relativePath, zipEntry) => {
    if (!zipEntry.dir && !relativePath.startsWith('__MACOSX/')) {
      rawEntries.push({ rawPath: normalizeRepoPath(relativePath), obj: zipEntry });
    }
  });

  if (rawEntries.length === 0) {
    throw new Error('ZIP 压缩包内没有可扫描的文件。');
  }

  const { rootName, stripPrefix } = stripCommonRoot(rawEntries.map((r) => r.rawPath));
  const zipLookup = new Map<string, JSZip.JSZipObject>();
  const allEntries: RepoFileEntry[] = [];

  for (const item of rawEntries) {
    const cleanPath = stripPrefix ? item.rawPath.slice(stripPrefix.length) : item.rawPath;
    if (!cleanPath) continue;
    zipLookup.set(cleanPath, item.obj);
    // Avoid relying on JSZip private `_data` internals; enforce byte size limit after safe decode
    allEntries.push({
      path: cleanPath,
      size: 0,
      type: 'blob',
    });
  }

  const selected = selectFilesToFetch(allEntries, maxContentFiles);
  const selectedMap = new Map<string, RepoFileEntry>(selected.map((f) => [f.path, f]));

  let readCount = 0;
  let successCount = 0;

  await runBoundedPool(
    selected,
    concurrency,
    async (entry) => {
      const obj = zipLookup.get(entry.path);
      if (obj) {
        try {
          const bytes = await obj.async('uint8array');
          if (signal?.aborted) return;
          entry.size = bytes.byteLength;
          if (bytes.byteLength <= MAX_TEXT_FILE_BYTES) {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            if (!text.includes('\u0000')) {
              entry.content = text;
              successCount++;
            }
          } else {
            entry.fetchError = 'too_large';
          }
        } catch {
          entry.fetchError = 'unzip_failed';
        }
      }
      readCount++;
      if (readCount % 8 === 0 || readCount === selected.length) {
        onProgress?.({
          stage: 'fetching-files',
          message: `正在离线解析 ZIP 文本文件（${readCount}/${selected.length}）...`,
          current: readCount,
          total: selected.length,
        });
      }
    },
    signal,
  );

  const fallbackName = zipFile.name.replace(/\.zip$/i, '');
  const repoName = rootName || fallbackName;
  const merged = allEntries.map((entry) => selectedMap.get(entry.path) ?? entry);

  return {
    id: `zip-${repoName}-${Date.now()}`,
    name: repoName,
    fullName: `zip/${repoName}`,
    sourceType: 'zip',
    description: `来自压缩包 ${zipFile.name} 的离线扫描`,
    treeTruncated: false,
    totalFiles: allEntries.length,
    scannedContentFiles: successCount,
    skippedFiles: Math.max(0, allEntries.length - successCount),
    scannedAt: new Date().toISOString(),
    files: merged,
  };
}

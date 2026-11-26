import JSZip from 'jszip';
import { normalizeRepoPath, selectFilesToFetch } from '../core/fileFilter';
import type { RepoFileEntry, RepoSnapshot, ScanProgress } from '../types/audit';

function stripCommonRoot(paths: string[]): { rootName: string | null; stripPrefix: string } {
  if (paths.length === 0) return { rootName: null, stripPrefix: '' };
  const firstSlash = paths[0].indexOf('/');
  if (firstSlash <= 0) return { rootName: null, stripPrefix: '' };

  const prefix = paths[0].slice(0, firstSlash + 1);
  const allShare = paths.every((p) => p.startsWith(prefix));
  if (!allShare) return { rootName: null, stripPrefix: '' };

  return { rootName: prefix.slice(0, -1), stripPrefix: prefix };
}

export async function ingestLocalFolder(
  fileList: FileList | File[],
  onProgress?: (progress: ScanProgress) => void,
  maxContentFiles = 500,
): Promise<RepoSnapshot> {
  const rawFiles = Array.from(fileList);
  if (rawFiles.length === 0) {
    throw new Error('未选择任何文件。');
  }

  onProgress?.({
    stage: 'fetching-tree',
    message: `正在索引本地目录（共 ${rawFiles.length} 个文件）...`,
    current: 0,
    total: rawFiles.length,
  });

  const rawPaths = rawFiles.map((f) =>
    normalizeRepoPath((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name),
  );
  const { rootName, stripPrefix } = stripCommonRoot(rawPaths);

  const fileLookup = new Map<string, File>();
  const allEntries: RepoFileEntry[] = [];

  for (let i = 0; i < rawFiles.length; i++) {
    const file = rawFiles[i];
    const relPath = stripPrefix ? rawPaths[i].slice(stripPrefix.length) : rawPaths[i];
    if (!relPath) continue;
    fileLookup.set(relPath, file);
    allEntries.push({
      path: relPath,
      size: file.size,
      type: 'blob',
    });
  }

  const selected = selectFilesToFetch(allEntries, maxContentFiles);
  const selectedMap = new Map<string, RepoFileEntry>(selected.map((f) => [f.path, f]));

  let readCount = 0;
  let successCount = 0;

  for (const entry of selected) {
    const file = fileLookup.get(entry.path);
    if (file) {
      try {
        const text = await file.text();
        if (!text.includes('\u0000')) {
          entry.content = text;
          successCount++;
        }
      } catch {
        entry.fetchError = 'read_failed';
      }
    }
    readCount++;
    if (readCount % 10 === 0 || readCount === selected.length) {
      onProgress?.({
        stage: 'fetching-files',
        message: `正在离线读取本地文件内容（${readCount}/${selected.length}）...`,
        current: readCount,
        total: selected.length,
      });
    }
  }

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
  onProgress?: (progress: ScanProgress) => void,
  maxContentFiles = 500,
): Promise<RepoSnapshot> {
  onProgress?.({
    stage: 'fetching-tree',
    message: `正在浏览器内解压 ${zipFile.name}...`,
    current: 0,
    total: 1,
  });

  const buffer = await zipFile.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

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
    const uncompressedSize =
      (item.obj as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    zipLookup.set(cleanPath, item.obj);
    allEntries.push({
      path: cleanPath,
      size: uncompressedSize,
      type: 'blob',
    });
  }

  const selected = selectFilesToFetch(allEntries, maxContentFiles);
  const selectedMap = new Map<string, RepoFileEntry>(selected.map((f) => [f.path, f]));

  let readCount = 0;
  let successCount = 0;

  for (const entry of selected) {
    const obj = zipLookup.get(entry.path);
    if (obj) {
      try {
        const text = await obj.async('string');
        if (!text.includes('\u0000')) {
          entry.content = text;
          entry.size = text.length;
          successCount++;
        }
      } catch {
        entry.fetchError = 'unzip_failed';
      }
    }
    readCount++;
    if (readCount % 10 === 0 || readCount === selected.length) {
      onProgress?.({
        stage: 'fetching-files',
        message: `正在离线解析 ZIP 文本文件（${readCount}/${selected.length}）...`,
        current: readCount,
        total: selected.length,
      });
    }
  }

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

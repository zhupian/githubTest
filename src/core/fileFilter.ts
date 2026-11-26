import type { RepoFileEntry } from '../types/audit';

export const IGNORED_DIR_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-single',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'coverage',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.venv',
  'venv',
  'vendor',
  'target',
  'out',
  '.gradle',
  '.idea',
  '.vs',
  '.cache',
  '.turbo',
  'Pods',
]);

export const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tiff', 'svg',
  'mp3', 'mp4', 'wav', 'avi', 'mov', 'webm', 'ogg', 'flac',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'exe', 'dll', 'so', 'dylib', 'bin', 'o', 'a', 'class', 'jar', 'war', 'pyc', 'pyo', 'wasm',
  'sqlite', 'db', 'sqlite3', 'parquet', 'avro', 'pkl', 'pt', 'onnx', 'safetensors',
]);

export const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'poetry.lock',
  'uv.lock',
  'pipfile.lock',
  'cargo.lock',
  'go.sum',
  'composer.lock',
  'gemfile.lock',
  'gradle.lockfile',
  'packages.lock.json',
]);

export const TEXT_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte',
  'py', 'pyw', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'kts', 'scala',
  'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'fs', 'swift', 'm', 'dart', 'lua', 'r',
  'sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'wsf',
  'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env',
  'xml', 'html', 'htm', 'css', 'scss', 'less', 'sql', 'graphql', 'gql', 'proto',
  'md', 'mdx', 'txt', 'rst', 'adoc',
  'dockerfile', 'makefile', 'mk', 'cmake', 'tf', 'tfvars', 'hcl',
  'pem', 'key', 'crt', 'pub', 'npmrc', 'pypirc', 'netrc',
]);

export const MAX_TEXT_FILE_BYTES = 200 * 1024; // 200 KB

export function normalizeRepoPath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function getFileName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

export function getExtension(path: string): string {
  const name = getFileName(path);
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return name.slice(dotIdx + 1).toLowerCase();
}

export function isIgnoredDirectoryPath(path: string): boolean {
  const parts = normalizeRepoPath(path).split('/');
  // Check directory segments (exclude the filename itself if it happens to match)
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORED_DIR_SEGMENTS.has(parts[i])) {
      return true;
    }
  }
  return false;
}

export function isLockfile(path: string): boolean {
  return LOCKFILE_NAMES.has(getFileName(path).toLowerCase());
}

export function isDocOrTestPath(path: string): boolean {
  const lower = normalizeRepoPath(path).toLowerCase();
  const ext = getExtension(lower);
  if (ext === 'md' || ext === 'mdx' || ext === 'rst' || ext === 'txt' || ext === 'adoc') {
    return true;
  }
  return /(^|\/)(docs?|documentation|examples?|samples?|fixtures?|mocks?|__tests__|__mocks__|tests?|spec|e2e)(\/|$)/i.test(
    lower,
  ) || /\.(test|spec|e2e)\.[a-z0-9]+$/i.test(lower);
}

export function shouldFetchContent(entry: RepoFileEntry): boolean {
  if (entry.type !== 'blob') return false;
  const path = normalizeRepoPath(entry.path);
  if (isIgnoredDirectoryPath(path)) return false;

  const lowerName = getFileName(path).toLowerCase();
  if (isLockfile(path)) return false;
  if (/\.min\.(js|css)$/i.test(lowerName)) return false;
  if (entry.size > MAX_TEXT_FILE_BYTES) return false;

  const ext = getExtension(path);
  if (ext && BINARY_EXTENSIONS.has(ext)) return false;

  // Always allow well-known extensionless or dot files
  if (
    lowerName.startsWith('.env') ||
    lowerName === 'dockerfile' ||
    lowerName.startsWith('dockerfile.') ||
    lowerName === 'makefile' ||
    lowerName === 'procfile' ||
    lowerName === 'gemfile' ||
    lowerName === 'pipfile' ||
    lowerName === 'rakefile' ||
    lowerName === 'justfile' ||
    lowerName === '.npmrc' ||
    lowerName === '.pypirc' ||
    lowerName === 'id_rsa' ||
    lowerName === 'id_ed25519'
  ) {
    return true;
  }

  if (!ext) {
    // Allow small extensionless files like README, LICENSE, scripts
    return entry.size <= 64 * 1024;
  }

  return TEXT_EXTENSIONS.has(ext);
}

export function computeFilePriority(path: string): number {
  const norm = normalizeRepoPath(path);
  const lower = norm.toLowerCase();
  const name = getFileName(lower);
  const ext = getExtension(lower);
  const depth = norm.split('/').length;

  // Tier 1 (100): README, .env files, dependency manifests, private keys, Windows scripts
  if (/^readme(\.[a-z0-9]+)?$/i.test(name) && depth <= 2) return 100;
  if (name.startsWith('.env')) return 100;
  if (ext === 'pem' || ext === 'key' || name === 'id_rsa' || name === 'id_ed25519') return 100;
  if (ext === 'bat' || ext === 'cmd' || ext === 'ps1' || ext === 'vbs') return 98;

  if (
    name === 'package.json' ||
    name === 'requirements.txt' ||
    name === 'pyproject.toml' ||
    name === 'go.mod' ||
    name === 'cargo.toml' ||
    name === 'pom.xml' ||
    name === 'build.gradle' ||
    name === 'build.gradle.kts' ||
    name === 'composer.json' ||
    name === 'gemfile' ||
    name === 'pipfile' ||
    name === 'environment.yml' ||
    name === 'environment.yaml'
  ) {
    return depth <= 2 ? 96 : 82;
  }

  // Tier 2 (85-92): Startup/container/CI/config files
  if (
    name === 'dockerfile' ||
    name.startsWith('dockerfile.') ||
    name.startsWith('docker-compose') ||
    name === 'compose.yml' ||
    name === 'compose.yaml' ||
    name === 'makefile' ||
    name === 'procfile' ||
    name === 'justfile'
  ) {
    return 92;
  }

  if (ext === 'sh' || ext === 'bash' || lower.startsWith('.github/workflows/')) return 88;

  if (
    /(config|settings?|secrets?|credentials?|auth|client|deploy|startup|bootstrap)/i.test(name) &&
    !isDocOrTestPath(norm)
  ) {
    return 84;
  }

  if (
    /^(main|app|index|server|cli|run|start|manage|wsgi|asgi)\.[a-z0-9]+$/i.test(name) &&
    depth <= 3
  ) {
    return 80;
  }

  // Tier 3 (60): Standard source & config files
  if (
    ['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'java', 'kt', 'cs', 'rb', 'php', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'json', 'properties'].includes(
      ext,
    ) &&
    !isDocOrTestPath(norm)
  ) {
    return Math.max(45, 72 - depth * 4);
  }

  // Tier 4 (25): Docs, tests, other text
  return Math.max(10, 30 - depth * 2);
}

export function selectFilesToFetch(
  files: RepoFileEntry[],
  maxFiles: number,
): RepoFileEntry[] {
  const candidates = files
    .filter(shouldFetchContent)
    .map((f) => ({
      ...f,
      priority: computeFilePriority(f.path),
    }))
    .sort((a, b) => {
      if ((b.priority ?? 0) !== (a.priority ?? 0)) {
        return (b.priority ?? 0) - (a.priority ?? 0);
      }
      return a.path.localeCompare(b.path);
    });

  return candidates.slice(0, maxFiles);
}

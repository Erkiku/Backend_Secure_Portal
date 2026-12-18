import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { HttpError } from '@/lib/http/response';
import { RUNTIME_TEMPLATES } from '@/lib/workspace/templates';
import type { RuntimeTemplate, WorkspaceFileContent, WorkspaceFileNode } from '@/types';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IGNORED_DIRS = new Set(['node_modules', '.git', '.next', '__pycache__', '.venv']);

export function getWorkspaceStorageBase(): string {
  return (
    process.env.WORKSPACE_STORAGE_ROOT ||
    path.resolve(process.cwd(), '.team-workspaces')
  );
}

/**
 * Returns the isolated root directory for a single team.
 * Enforces strict UUID validation to prevent cross-team or host traversal.
 */
export function getWorkspaceRoot(teamId: string): string {
  if (!UUID_REGEX.test(teamId)) {
    throw new HttpError(400, 'INVALID_TEAM_ID', 'Invalid team workspace identifier.');
  }
  return path.resolve(getWorkspaceStorageBase(), teamId);
}

/**
 * Resolves a relative file path inside a team's isolated workspace.
 * Rejects absolute paths, null bytes, and any `..` traversal escaping the team root.
 */
export function resolveSafeWorkspacePath(
  teamId: string,
  relativePath: string
): { root: string; fullPath: string; normalizedRel: string } {
  if (!relativePath || relativePath.includes('\0')) {
    throw new HttpError(400, 'INVALID_FILE_PATH', 'Invalid file path.');
  }

  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned === '.' || cleaned.startsWith('..') || cleaned.includes('/../')) {
    throw new HttpError(400, 'PATH_TRAVERSAL_BLOCKED', 'Path traversal is not permitted.');
  }

  const root = getWorkspaceRoot(teamId);
  const fullPath = path.resolve(root, cleaned);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  if (fullPath !== root && !fullPath.startsWith(rootWithSep)) {
    throw new HttpError(
      403,
      'WORKSPACE_ISOLATION_VIOLATION',
      'Access outside your team workspace is forbidden.'
    );
  }

  const normalizedRel = path.relative(root, fullPath).replace(/\\/g, '/');
  return { root, fullPath, normalizedRel };
}

export function detectLanguageFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.tsx':
      return 'typescript';
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.html':
    case '.htm':
      return 'html';
    case '.css':
    case '.scss':
      return 'css';
    case '.json':
      return 'json';
    case '.py':
      return 'python';
    case '.c':
      return 'c';
    case '.cpp':
    case '.cc':
    case '.cxx':
    case '.hpp':
    case '.h':
      return 'cpp';
    case '.java':
      return 'java';
    case '.go':
      return 'go';
    case '.rs':
      return 'rust';
    case '.php':
      return 'php';
    case '.rb':
      return 'ruby';
    case '.cs':
      return 'csharp';
    case '.sql':
      return 'sql';
    case '.md':
      return 'markdown';
    case '.yml':
    case '.yaml':
      return 'yaml';
    case '.sh':
    case '.bash':
    case '.zsh':
      return 'shell';
    case '.ps1':
      return 'powershell';
    default:
      return 'plaintext';
  }
}

export function computeContentHash(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function provisionWorkspaceFiles(
  teamId: string,
  template: RuntimeTemplate,
  options?: { resetExisting?: boolean }
): Promise<string> {
  const root = getWorkspaceRoot(teamId);
  await fs.mkdir(root, { recursive: true });

  if (options?.resetExisting) {
    const existing = await fs.readdir(root);
    for (const name of existing) {
      if (name === '.git') continue;
      await fs.rm(path.join(root, name), { recursive: true, force: true });
    }
  }

  const entries = await fs.readdir(root);
  if (entries.length === 0 || options?.resetExisting) {
    const templateDef = RUNTIME_TEMPLATES[template] ?? RUNTIME_TEMPLATES['web-html'];
    for (const [relPath, content] of Object.entries(templateDef.files)) {
      const { fullPath } = resolveSafeWorkspacePath(teamId, relPath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, 'utf8');
    }
  }

  return root;
}

export async function listWorkspaceTree(teamId: string): Promise<WorkspaceFileNode[]> {
  const root = getWorkspaceRoot(teamId);
  await fs.mkdir(root, { recursive: true });

  async function walk(dir: string): Promise<WorkspaceFileNode[]> {
    const dirents = await fs.readdir(dir, { withFileTypes: true });
    const nodes: WorkspaceFileNode[] = [];

    for (const entry of dirents) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const stat = await fs.stat(full);

      if (entry.isDirectory()) {
        nodes.push({
          path: rel,
          name: entry.name,
          type: 'directory',
          size: 0,
          updated_at: stat.mtime.toISOString(),
          children: await walk(full),
        });
      } else {
        nodes.push({
          path: rel,
          name: entry.name,
          type: 'file',
          size: stat.size,
          updated_at: stat.mtime.toISOString(),
        });
      }
    }

    return nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  return walk(root);
}

export async function readWorkspaceFile(
  teamId: string,
  relativePath: string
): Promise<WorkspaceFileContent> {
  const { fullPath, normalizedRel } = resolveSafeWorkspacePath(teamId, relativePath);

  try {
    const stat = await fs.stat(fullPath);
    if (stat.isDirectory()) {
      throw new HttpError(400, 'IS_DIRECTORY', 'Cannot read a directory as a file.');
    }
    if (stat.size > 512 * 1024) {
      throw new HttpError(413, 'FILE_TOO_LARGE', 'File exceeds 512 KB editor limit.');
    }

    const content = await fs.readFile(fullPath, 'utf8');
    return {
      path: normalizedRel,
      content,
      hash: computeContentHash(content),
      language: detectLanguageFromPath(normalizedRel),
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(404, 'FILE_NOT_FOUND', `File "${normalizedRel}" not found.`);
  }
}

export async function writeWorkspaceFile(
  teamId: string,
  relativePath: string,
  content: string
): Promise<WorkspaceFileContent> {
  if (Buffer.byteLength(content, 'utf8') > 512 * 1024) {
    throw new HttpError(413, 'FILE_TOO_LARGE', 'File exceeds 512 KB limit.');
  }
  const { fullPath, normalizedRel } = resolveSafeWorkspacePath(teamId, relativePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, content, 'utf8');
  return {
    path: normalizedRel,
    content,
    hash: computeContentHash(content),
    language: detectLanguageFromPath(normalizedRel),
  };
}

export async function createWorkspaceEntry(
  teamId: string,
  relativePath: string,
  type: 'file' | 'directory',
  content = ''
): Promise<{ path: string; type: 'file' | 'directory' }> {
  const { fullPath, normalizedRel } = resolveSafeWorkspacePath(teamId, relativePath);
  try {
    await fs.access(fullPath);
    throw new HttpError(409, 'ENTRY_EXISTS', `"${normalizedRel}" already exists.`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }

  if (type === 'directory') {
    await fs.mkdir(fullPath, { recursive: true });
  } else {
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, 'utf8');
  }
  return { path: normalizedRel, type };
}

export async function renameWorkspaceEntry(
  teamId: string,
  oldRelativePath: string,
  newRelativePath: string
): Promise<{ oldPath: string; newPath: string }> {
  const src = resolveSafeWorkspacePath(teamId, oldRelativePath);
  const dst = resolveSafeWorkspacePath(teamId, newRelativePath);
  await fs.mkdir(path.dirname(dst.fullPath), { recursive: true });
  await fs.rename(src.fullPath, dst.fullPath);
  return { oldPath: src.normalizedRel, newPath: dst.normalizedRel };
}

export async function deleteWorkspaceEntry(
  teamId: string,
  relativePath: string
): Promise<{ path: string }> {
  const { fullPath, normalizedRel } = resolveSafeWorkspacePath(teamId, relativePath);
  await fs.rm(fullPath, { recursive: true, force: false });
  return { path: normalizedRel };
}

export async function searchWorkspaceFiles(
  teamId: string,
  query: string
): Promise<Array<{ path: string; line: number; preview: string }>> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const tree = await listWorkspaceTree(teamId);
  const matches: Array<{ path: string; line: number; preview: string }> = [];

  async function scan(nodes: WorkspaceFileNode[]) {
    for (const node of nodes) {
      if (matches.length >= 50) return;
      if (node.type === 'directory' && node.children) {
        await scan(node.children);
      } else if (node.type === 'file' && node.size <= 256 * 1024) {
        const file = await readWorkspaceFile(teamId, node.path);
        const lines = file.content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            matches.push({
              path: node.path,
              line: i + 1,
              preview: lines[i].trim().slice(0, 140),
            });
            if (matches.length >= 50) return;
          }
        }
      }
    }
  }

  await scan(tree);
  return matches;
}

export async function buildWorkspaceZipBuffer(teamId: string): Promise<Buffer> {
  const root = getWorkspaceRoot(teamId);
  await fs.mkdir(root, { recursive: true });
  const zip = new JSZip();

  async function addDir(dir: string) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        await addDir(full);
      } else {
        const buf = await fs.readFile(full);
        zip.file(rel, buf);
      }
    }
  }

  await addDir(root);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

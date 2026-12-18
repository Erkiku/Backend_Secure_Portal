import { exec } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { HttpError } from '@/lib/http/response';
import { getWorkspaceRoot, resolveSafeWorkspacePath } from '@/lib/workspace/fs-sandbox';

const execAsync = promisify(exec);

const BLOCKED_COMMAND_PATTERNS: RegExp[] = [
  /\bsudo\b/i,
  /\bdocker\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\bmkfs\b/i,
  /\bformat\s+[a-z]:/i,
  /\brm\s+-rf\s+[\/\\]/i,
  /\bdel\s+\/s\s+\/q\s+[a-z]:[\/\\]/i,
  /SUPABASE_SERVICE_ROLE_KEY/i,
  /AI_API_KEY/i,
  /\.\.[\/\\]\.\./,
];

export interface TerminalExecResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  duration_ms: number;
  cwd: string;
  command?: string;
}

export interface TerminalRuntimeInfo {
  id: string;
  label: string;
  command: string;
  available: boolean;
  version: string | null;
  extensions: string[];
}

interface RuntimeProbeSpec {
  id: string;
  label: string;
  candidates: string[];
  versionFlag: string;
  extensions: string[];
}

const RUNTIME_PROBES: RuntimeProbeSpec[] = [
  {
    id: 'node',
    label: 'Node.js / JS / TS',
    candidates: ['node'],
    versionFlag: '-v',
    extensions: ['.js', '.mjs', '.cjs', '.ts'],
  },
  {
    id: 'python',
    label: 'Python',
    candidates: process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'],
    versionFlag: '--version',
    extensions: ['.py'],
  },
  {
    id: 'gcc',
    label: 'C (GCC)',
    candidates: ['gcc'],
    versionFlag: '--version',
    extensions: ['.c'],
  },
  {
    id: 'g++',
    label: 'C++ (G++)',
    candidates: ['g++'],
    versionFlag: '--version',
    extensions: ['.cpp', '.cc', '.cxx'],
  },
  {
    id: 'java',
    label: 'Java (JDK)',
    candidates: ['javac'],
    versionFlag: '-version',
    extensions: ['.java'],
  },
  {
    id: 'go',
    label: 'Go',
    candidates: ['go'],
    versionFlag: 'version',
    extensions: ['.go'],
  },
  {
    id: 'rust',
    label: 'Rust',
    candidates: ['rustc'],
    versionFlag: '--version',
    extensions: ['.rs'],
  },
  {
    id: 'php',
    label: 'PHP',
    candidates: ['php'],
    versionFlag: '-v',
    extensions: ['.php'],
  },
  {
    id: 'ruby',
    label: 'Ruby',
    candidates: ['ruby'],
    versionFlag: '-v',
    extensions: ['.rb'],
  },
  {
    id: 'dotnet',
    label: '.NET / C#',
    candidates: ['dotnet'],
    versionFlag: '--version',
    extensions: ['.cs'],
  },
  {
    id: 'git',
    label: 'Git',
    candidates: ['git'],
    versionFlag: '--version',
    extensions: [],
  },
];

let cachedRuntimes: { expiresAt: number; data: TerminalRuntimeInfo[] } | null = null;

/**
 * Builds a sanitized child environment that strips all server-side secrets.
 */
function buildSanitizedEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '',
    SystemRoot: process.env.SystemRoot ?? '',
    TEMP: process.env.TEMP ?? process.env.TMP ?? '',
    TMP: process.env.TMP ?? process.env.TEMP ?? '',
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? '',
    JAVA_HOME: process.env.JAVA_HOME ?? '',
    GOPATH: process.env.GOPATH ?? '',
    CARGO_HOME: process.env.CARGO_HOME ?? '',
    NODE_ENV: 'development',
  };
}

export function assertSafeTerminalCommand(command: string): void {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new HttpError(400, 'EMPTY_COMMAND', 'Command cannot be empty.');
  }
  if (trimmed.length > 500) {
    throw new HttpError(400, 'COMMAND_TOO_LONG', 'Command exceeds 500 characters.');
  }
  for (const pattern of BLOCKED_COMMAND_PATTERNS) {
    if (pattern.test(trimmed)) {
      throw new HttpError(
        403,
        'RESTRICTED_COMMAND',
        'Command violates workspace sandbox security policy.'
      );
    }
  }
}

/**
 * Resolves and validates a subdirectory within a team's isolated workspace.
 * Empty string `""` denotes the workspace root (`~/project`).
 */
export async function resolveTerminalDirectory(
  teamId: string,
  currentCwd = '',
  targetDir?: string
): Promise<{ cwd: string; fullPath: string }> {
  const root = getWorkspaceRoot(teamId);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  const rawBase = currentCwd.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
  const safeBase =
    rawBase && rawBase !== '.' && rawBase !== '~'
      ? resolveSafeWorkspacePath(teamId, rawBase).fullPath
      : root;

  const target = (targetDir ?? '').trim();
  let candidateFull = safeBase;

  if (target) {
    if (target === '~' || target === '~/project' || target === '/') {
      candidateFull = root;
    } else if (target.startsWith('~/project/')) {
      candidateFull = resolveSafeWorkspacePath(teamId, target.slice('~/project/'.length)).fullPath;
    } else if (path.isAbsolute(target) || /^[a-zA-Z]:/.test(target)) {
      throw new HttpError(
        403,
        'WORKSPACE_ISOLATION_VIOLATION',
        'Absolute host paths are not permitted inside workspace terminal.'
      );
    } else {
      candidateFull = path.resolve(safeBase, target);
    }
  }

  if (candidateFull !== root && !candidateFull.startsWith(rootWithSep)) {
    throw new HttpError(
      403,
      'WORKSPACE_ISOLATION_VIOLATION',
      'Cannot navigate outside your team workspace.'
    );
  }

  try {
    const stat = await fs.stat(candidateFull);
    if (!stat.isDirectory()) {
      throw new HttpError(400, 'NOT_A_DIRECTORY', `Not a directory: ${target}`);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(404, 'DIRECTORY_NOT_FOUND', `No such directory: ${target || '.'}`);
  }

  const normalizedRel = path.relative(root, candidateFull).replace(/\\/g, '/');
  return {
    cwd: normalizedRel === '.' ? '' : normalizedRel,
    fullPath: candidateFull,
  };
}

/**
 * Probes installed programming language runtimes on the host / workspace container.
 */
export async function detectAvailableRuntimes(): Promise<TerminalRuntimeInfo[]> {
  if (cachedRuntimes && Date.now() < cachedRuntimes.expiresAt) {
    return cachedRuntimes.data;
  }

  const env = buildSanitizedEnv();
  const locator = process.platform === 'win32' ? 'where' : 'which';

  const results = await Promise.all(
    RUNTIME_PROBES.map(async (spec): Promise<TerminalRuntimeInfo> => {
      for (const candidate of spec.candidates) {
        try {
          await execAsync(`${locator} ${candidate}`, { timeout: 2500, env });
          const versionOut = await execAsync(`${candidate} ${spec.versionFlag}`, {
            timeout: 2500,
            env,
          })
            .then((r) => (r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] ?? null)
            .catch(() => null);

          return {
            id: spec.id,
            label: spec.label,
            command: candidate,
            available: true,
            version: versionOut ? versionOut.slice(0, 80) : null,
            extensions: spec.extensions,
          };
        } catch {
          // Try next candidate
        }
      }

      return {
        id: spec.id,
        label: spec.label,
        command: spec.candidates[0],
        available: false,
        version: null,
        extensions: spec.extensions,
      };
    })
  );

  cachedRuntimes = {
    expiresAt: Date.now() + 60_000,
    data: results,
  };
  return results;
}

function getNodeSupportsTypeStripping(): boolean {
  const parts = process.versions.node.split('.').map((n) => Number(n));
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  return major > 22 || (major === 22 && minor >= 6);
}

/**
 * Builds a clean compile-and-run or interpret shell command for any supported file inside the workspace.
 */
export function buildRunCommandForFile(relativePath: string): {
  command: string;
  runtimeId: string;
  displayLabel: string;
} {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  const ext = path.posix.extname(normalized).toLowerCase();
  const dir = path.posix.dirname(normalized);
  const base = path.posix.basename(normalized, ext).replace(/[^a-zA-Z0-9._-]/g, '_');
  const outPrefix = dir === '.' ? '' : `${dir}/`;
  const isWin = process.platform === 'win32';
  const pyCmd = isWin ? 'python' : 'python3';

  switch (ext) {
    case '.js':
    case '.mjs':
    case '.cjs':
      return {
        command: `node "${normalized}"`,
        runtimeId: 'node',
        displayLabel: 'Node.js',
      };
    case '.ts':
    case '.tsx': {
      const cmd = getNodeSupportsTypeStripping()
        ? `node --experimental-strip-types "${normalized}"`
        : `npx --yes tsx "${normalized}"`;
      return {
        command: cmd,
        runtimeId: 'node',
        displayLabel: 'TypeScript',
      };
    }
    case '.py':
      return {
        command: `${pyCmd} "${normalized}"`,
        runtimeId: 'python',
        displayLabel: 'Python',
      };
    case '.c': {
      const outBin = isWin ? `${outPrefix}${base}.exe` : `${outPrefix}${base}.out`;
      const runBin = isWin ? `"${outBin.replace(/\//g, '\\')}"` : `"./${outBin}"`;
      return {
        command: `gcc "${normalized}" -o "${outBin}" && ${runBin}`,
        runtimeId: 'gcc',
        displayLabel: 'C (GCC)',
      };
    }
    case '.cpp':
    case '.cc':
    case '.cxx': {
      const outBin = isWin ? `${outPrefix}${base}.exe` : `${outPrefix}${base}.out`;
      const runBin = isWin ? `"${outBin.replace(/\//g, '\\')}"` : `"./${outBin}"`;
      return {
        command: `g++ -std=c++17 "${normalized}" -o "${outBin}" && ${runBin}`,
        runtimeId: 'g++',
        displayLabel: 'C++ (G++)',
      };
    }
    case '.java': {
      const cp = dir === '.' ? '.' : dir;
      return {
        command: `javac "${normalized}" && java -cp "${cp}" ${base}`,
        runtimeId: 'java',
        displayLabel: 'Java (JDK)',
      };
    }
    case '.go':
      return {
        command: `go run "${normalized}"`,
        runtimeId: 'go',
        displayLabel: 'Go',
      };
    case '.rs': {
      const outBin = isWin ? `${outPrefix}${base}.exe` : `${outPrefix}${base}.out`;
      const runBin = isWin ? `"${outBin.replace(/\//g, '\\')}"` : `"./${outBin}"`;
      return {
        command: `rustc "${normalized}" -o "${outBin}" && ${runBin}`,
        runtimeId: 'rust',
        displayLabel: 'Rust',
      };
    }
    case '.php':
      return {
        command: `php "${normalized}"`,
        runtimeId: 'php',
        displayLabel: 'PHP',
      };
    case '.rb':
      return {
        command: `ruby "${normalized}"`,
        runtimeId: 'ruby',
        displayLabel: 'Ruby',
      };
    case '.sh':
    case '.bash':
      return {
        command: `bash "${normalized}"`,
        runtimeId: 'bash',
        displayLabel: 'Shell',
      };
    case '.cs':
      return {
        command: `dotnet run`,
        runtimeId: 'dotnet',
        displayLabel: '.NET / C#',
      };
    default:
      return {
        command: isWin ? `type "${normalized.replace(/\//g, '\\')}"` : `cat "${normalized}"`,
        runtimeId: 'shell',
        displayLabel: 'File Output',
      };
  }
}

async function formatBuiltInLs(dirFullPath: string): Promise<string> {
  const entries = await fs.readdir(dirFullPath, { withFileTypes: true });
  const filtered = entries.filter((e) => !['node_modules', '.git', '.next', '__pycache__'].includes(e.name));
  if (filtered.length === 0) return '(empty directory)';

  const lines = filtered
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .map((entry) =>
      entry.isDirectory()
        ? `\x1b[36m${entry.name}/\x1b[0m`
        : entry.name
    );
  return lines.join('  ');
}

export async function executeWorkspaceCommand(
  teamId: string,
  command: string,
  options?: { cwd?: string; timeoutMs?: number }
): Promise<TerminalExecResult> {
  const timeoutMs = options?.timeoutMs ?? 15000;
  assertSafeTerminalCommand(command);

  const trimmed = command.trim();
  let resolved = await resolveTerminalDirectory(teamId, options?.cwd ?? '');

  // Handle pure `cd` or `cd <target>` or `cd <target> && <rest>`
  const cdOnlyMatch = /^cd(?:\s+(.+))?$/i.exec(trimmed);
  if (cdOnlyMatch && !trimmed.includes('&&') && !trimmed.includes(';')) {
    const started = Date.now();
    const target = (cdOnlyMatch[1] ?? '~').replace(/^["']|["']$/g, '').trim();
    const nextDir = await resolveTerminalDirectory(teamId, resolved.cwd, target);
    return {
      stdout: '',
      stderr: '',
      exit_code: 0,
      duration_ms: Date.now() - started,
      cwd: nextDir.cwd,
      command: trimmed,
    };
  }

  let effectiveCommand = trimmed;
  const cdChainMatch = /^cd\s+([^&;]+?)\s*&&\s*(.+)$/i.exec(trimmed);
  if (cdChainMatch) {
    const target = cdChainMatch[1].replace(/^["']|["']$/g, '').trim();
    resolved = await resolveTerminalDirectory(teamId, resolved.cwd, target);
    effectiveCommand = cdChainMatch[2].trim();
  }

  // Handle `pwd` uniformly on Windows and Linux
  if (/^pwd$/i.test(effectiveCommand)) {
    return {
      stdout: resolved.cwd ? `~/project/${resolved.cwd}\n` : '~/project\n',
      stderr: '',
      exit_code: 0,
      duration_ms: 1,
      cwd: resolved.cwd,
      command: trimmed,
    };
  }

  // Provide clean ANSI directory listing for bare `ls` / `ll` on Windows `cmd.exe`
  if (process.platform === 'win32' && /^(ls|ll)(\s+-[a-zA-Z]+)?$/.test(effectiveCommand)) {
    const started = Date.now();
    const listing = await formatBuiltInLs(resolved.fullPath);
    return {
      stdout: `${listing}\n`,
      stderr: '',
      exit_code: 0,
      duration_ms: Date.now() - started,
      cwd: resolved.cwd,
      command: trimmed,
    };
  }

  const started = Date.now();

  try {
    const { stdout, stderr } = await execAsync(effectiveCommand, {
      cwd: resolved.fullPath,
      timeout: timeoutMs,
      maxBuffer: 128 * 1024,
      env: buildSanitizedEnv(),
    });

    return {
      stdout: stdout.slice(0, 64 * 1024),
      stderr: stderr.slice(0, 64 * 1024),
      exit_code: 0,
      duration_ms: Date.now() - started,
      cwd: resolved.cwd,
      command: trimmed,
    };
  } catch (err) {
    const execErr = err as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      message?: string;
    };
    return {
      stdout: String(execErr.stdout ?? '').slice(0, 64 * 1024),
      stderr: String(execErr.stderr ?? execErr.message ?? 'Command failed.').slice(
        0,
        64 * 1024
      ),
      exit_code: typeof execErr.code === 'number' ? execErr.code : 1,
      duration_ms: Date.now() - started,
      cwd: resolved.cwd,
      command: trimmed,
    };
  }
}

export async function getWorkspaceGitStatus(teamId: string): Promise<{
  initialized: boolean;
  branch: string;
  changes: string[];
  diff: string;
}> {
  const cwd = getWorkspaceRoot(teamId);
  try {
    await execAsync('git rev-parse --is-inside-work-tree', {
      cwd,
      timeout: 5000,
      env: buildSanitizedEnv(),
    });
  } catch {
    return { initialized: false, branch: 'main', changes: [], diff: '' };
  }

  const [{ stdout: branchOut }, { stdout: statusOut }, { stdout: diffOut }] =
    await Promise.all([
      execAsync('git rev-parse --abbrev-ref HEAD', {
        cwd,
        timeout: 5000,
        env: buildSanitizedEnv(),
      }).catch(() => ({ stdout: 'main' })),
      execAsync('git status --short', {
        cwd,
        timeout: 5000,
        env: buildSanitizedEnv(),
      }).catch(() => ({ stdout: '' })),
      execAsync('git diff', {
        cwd,
        timeout: 5000,
        maxBuffer: 64 * 1024,
        env: buildSanitizedEnv(),
      }).catch(() => ({ stdout: '' })),
    ]);

  return {
    initialized: true,
    branch: branchOut.trim() || 'main',
    changes: statusOut
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter(Boolean),
    diff: diffOut.slice(0, 32 * 1024),
  };
}

export async function commitWorkspaceGitChanges(
  teamId: string,
  message: string,
  authorName: string,
  authorEmail: string
): Promise<TerminalExecResult> {
  const cwd = getWorkspaceRoot(teamId);
  const safeMsg = message.replace(/"/g, "'").trim().slice(0, 140) || 'Workspace checkpoint';
  const safeName = authorName.replace(/"/g, '').trim() || 'Team Member';
  const safeEmail = authorEmail.replace(/"/g, '').trim() || 'team@technoriti.dev';

  await execAsync('git init -b main', { cwd, timeout: 5000, env: buildSanitizedEnv() }).catch(
    () => undefined
  );
  await execAsync(`git config user.name "${safeName}"`, {
    cwd,
    timeout: 5000,
    env: buildSanitizedEnv(),
  });
  await execAsync(`git config user.email "${safeEmail}"`, {
    cwd,
    timeout: 5000,
    env: buildSanitizedEnv(),
  });
  await execAsync('git add -A', { cwd, timeout: 5000, env: buildSanitizedEnv() });

  return executeWorkspaceCommand(teamId, `git commit -m "${safeMsg}"`, { timeoutMs: 8000 });
}

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildWorkspaceZipBuffer,
  detectLanguageFromPath,
  provisionWorkspaceFiles,
  readWorkspaceFile,
  resolveSafeWorkspacePath,
  writeWorkspaceFile,
} from '@/lib/workspace/fs-sandbox';
import {
  assertSafeTerminalCommand,
  buildRunCommandForFile,
  detectAvailableRuntimes,
  executeWorkspaceCommand,
} from '@/lib/workspace/terminal';

const TEAM_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TEAM_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

describe('Cloud IDE Workspace Isolation & Security (PDF PRD Sections 5 & 15)', () => {
  let tempRoot = '';
  const prevStorageRoot = process.env.WORKSPACE_STORAGE_ROOT;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hackathon-ws-test-'));
    process.env.WORKSPACE_STORAGE_ROOT = tempRoot;
  });

  afterAll(async () => {
    if (prevStorageRoot === undefined) {
      delete process.env.WORKSPACE_STORAGE_ROOT;
    } else {
      process.env.WORKSPACE_STORAGE_ROOT = prevStorageRoot;
    }
    if (tempRoot) {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('isolates Team A and Team B files and blocks path traversal', async () => {
    await provisionWorkspaceFiles(TEAM_A, 'web-html');
    await provisionWorkspaceFiles(TEAM_B, 'python-flask');

    await writeWorkspaceFile(TEAM_A, 'secret-a.txt', 'TEAM_A_ONLY');

    const teamAFile = await readWorkspaceFile(TEAM_A, 'secret-a.txt');
    expect(teamAFile.content).toBe('TEAM_A_ONLY');

    // Team B cannot read Team A's file
    await expect(readWorkspaceFile(TEAM_B, 'secret-a.txt')).rejects.toMatchObject({
      statusCode: 404,
    });

    // Path traversal out of Team B into Team A is blocked
    expect(() =>
      resolveSafeWorkspacePath(TEAM_B, `../${TEAM_A}/secret-a.txt`)
    ).toThrow();
    expect(() => resolveSafeWorkspacePath(TEAM_B, '../../etc/passwd')).toThrow();
  });

  it('blocks dangerous terminal commands and strips server secrets from child env', async () => {
    expect(() => assertSafeTerminalCommand('sudo rm -rf /')).toThrow();
    expect(() => assertSafeTerminalCommand('docker ps')).toThrow();
    expect(() =>
      assertSafeTerminalCommand('echo $SUPABASE_SERVICE_ROLE_KEY')
    ).toThrow();

    process.env.SUPABASE_SERVICE_ROLE_KEY = 'super-secret-do-not-leak';
    process.env.AI_API_KEY = 'ai-secret-do-not-leak';
    const res = await executeWorkspaceCommand(
      TEAM_A,
      'node -e "console.log(Object.keys(process.env).filter(k => /SERVICE_ROLE|AI_API/.test(k)).length)"'
    );
    expect(res.exit_code).toBe(0);
    expect(res.stdout.trim()).toBe('0');
  });

  it('builds a valid ZIP archive of the team workspace', async () => {
    const zipBuffer = await buildWorkspaceZipBuffer(TEAM_A);
    expect(zipBuffer.byteLength).toBeGreaterThan(100);
    // ZIP magic bytes PK\x03\x04
    expect(zipBuffer[0]).toBe(0x50);
    expect(zipBuffer[1]).toBe(0x4b);
  });

  it('tracks safe terminal cwd via cd and blocks escaping the workspace root', async () => {
    const mkdirRes = await executeWorkspaceCommand(TEAM_A, 'mkdir sub');
    expect(mkdirRes.exit_code).toBe(0);

    const cdRes = await executeWorkspaceCommand(TEAM_A, 'cd sub');
    expect(cdRes.exit_code).toBe(0);
    expect(cdRes.cwd).toBe('sub');

    const pwdRes = await executeWorkspaceCommand(TEAM_A, 'pwd', { cwd: cdRes.cwd });
    expect(pwdRes.stdout.trim()).toBe('~/project/sub');

    // Escaping past ~/project root is blocked
    await expect(
      executeWorkspaceCommand(TEAM_A, 'cd ../../')
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      executeWorkspaceCommand(TEAM_A, 'cd ..', { cwd: '' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('detects languages and builds compile/run commands for all major languages', async () => {
    expect(detectLanguageFromPath('main.c')).toBe('c');
    expect(detectLanguageFromPath('solve.cpp')).toBe('cpp');
    expect(detectLanguageFromPath('Main.java')).toBe('java');
    expect(detectLanguageFromPath('main.go')).toBe('go');
    expect(detectLanguageFromPath('lib.rs')).toBe('rust');
    expect(detectLanguageFromPath('index.php')).toBe('php');
    expect(detectLanguageFromPath('script.rb')).toBe('ruby');

    expect(buildRunCommandForFile('src/main.c').command).toContain('gcc "src/main.c"');
    expect(buildRunCommandForFile('src/main.cpp').command).toContain('g++ -std=c++17 "src/main.cpp"');
    expect(buildRunCommandForFile('src/Main.java').command).toContain('javac "src/Main.java"');
    expect(buildRunCommandForFile('main.go').command).toBe('go run "main.go"');
    expect(buildRunCommandForFile('app.py').command).toContain('"app.py"');

    const runtimes = await detectAvailableRuntimes();
    const nodeRt = runtimes.find((r) => r.id === 'node');
    expect(nodeRt?.available).toBe(true);

    // Execute Node.js script via buildRunCommandForFile
    await writeWorkspaceFile(TEAM_A, 'hello.js', 'console.log("MULTI_LANG_OK");');
    const builtJs = buildRunCommandForFile('hello.js');
    const execJs = await executeWorkspaceCommand(TEAM_A, builtJs.command);
    expect(execJs.exit_code).toBe(0);
    expect(execJs.stdout).toContain('MULTI_LANG_OK');
  });
});

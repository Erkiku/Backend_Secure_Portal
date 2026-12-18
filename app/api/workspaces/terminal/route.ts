import { requireApprovedParticipant } from '@/lib/auth';
import { enforceRateLimit, handleRouteError, ok, parseJsonBody } from '@/lib/http/response';
import { terminalCommandSchema } from '@/lib/validation';
import {
  buildRunCommandForFile,
  detectAvailableRuntimes,
  executeWorkspaceCommand,
  listWorkspaceTree,
  recordWorkspaceEvent,
  requireTeamWorkspace,
  resolveSafeWorkspacePath,
} from '@/lib/workspace';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    await requireTeamWorkspace(ctx.team!.id);
    const runtimes = await detectAvailableRuntimes();
    return ok({ runtimes, root_label: '~/project' });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    enforceRateLimit(`terminal:${ctx.team!.id}`, 50, 60_000);

    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, terminalCommandSchema);

    let commandToRun = input.command ?? '';
    let runtimeLabel: string | null = null;
    let effectiveCwd = input.cwd ?? '';

    if (input.run_file) {
      const safeFile = resolveSafeWorkspacePath(ctx.team!.id, input.run_file);
      const built = buildRunCommandForFile(safeFile.normalizedRel);
      commandToRun = built.command;
      runtimeLabel = built.displayLabel;
      effectiveCwd = '';
    }

    const result = await executeWorkspaceCommand(ctx.team!.id, commandToRun, {
      cwd: effectiveCwd,
    });
    const files = await listWorkspaceTree(ctx.team!.id);

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'command_executed',
      metadata: {
        command: commandToRun.slice(0, 120),
        run_file: input.run_file ?? null,
        runtime: runtimeLabel,
        cwd: result.cwd,
        exit_code: result.exit_code,
        duration_ms: result.duration_ms,
      },
    });

    return ok({
      result,
      files,
      resolved_command: commandToRun,
      runtime_label: runtimeLabel,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

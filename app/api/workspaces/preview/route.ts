import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';
import { readWorkspaceFile, requireTeamWorkspace } from '@/lib/workspace';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id);

    let html = '';
    let css = '';
    let js = '';

    try {
      const htmlFile = await readWorkspaceFile(ctx.team!.id, 'index.html');
      html = htmlFile.content;
    } catch {
      html = `<!DOCTYPE html><html><body style="background:#060b18;color:#e2e8f0;font-family:sans-serif;padding:2rem;"><h2>Preview Ready (${workspace.runtime_template})</h2><p>Create an <code>index.html</code> file in your workspace to render live web previews here.</p></body></html>`;
    }

    try {
      const cssFile = await readWorkspaceFile(ctx.team!.id, 'styles.css');
      css = cssFile.content;
    } catch {
      // optional
    }

    try {
      const jsFile = await readWorkspaceFile(ctx.team!.id, 'app.js');
      js = jsFile.content;
    } catch {
      // optional
    }

    // Inline local styles.css / app.js into self-contained srcDoc HTML for sandboxed iframe
    let bundled = html;
    if (css) {
      bundled = bundled.replace(
        /<link[^>]+href=["']styles\.css["'][^>]*\/?>/i,
        `<style>\n${css}\n</style>`
      );
    }
    if (js) {
      bundled = bundled.replace(
        /<script[^>]+src=["']app\.js["'][^>]*><\/script>/i,
        `<script>\n${js}\n</script>`
      );
    }

    return ok({
      workspace_id: workspace.id,
      status: workspace.status,
      runtime_template: workspace.runtime_template,
      preview_html: bundled,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

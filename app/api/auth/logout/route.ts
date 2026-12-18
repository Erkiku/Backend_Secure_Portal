import { handleRouteError, ok } from '@/lib/http/response';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
    return ok({ logged_out: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

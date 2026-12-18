import { enforceRateLimit, handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { registerSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const ip = request.headers.get('x-forwarded-for') ?? 'unknown';
    enforceRateLimit(`register:${ip}`, 10, 60_000);

    const input = await parseJsonBody(request, registerSchema);
    const admin = createAdminSupabaseClient();

    // Prevent duplicate registration numbers or emails before creating auth user
    const [{ data: existingReg }, { data: existingProfile }] = await Promise.all([
      admin
        .from('registrations')
        .select('id')
        .eq('registration_number', input.registration_number)
        .maybeSingle(),
      admin
        .from('profiles')
        .select('id')
        .eq('email', input.email.toLowerCase())
        .maybeSingle(),
    ]);

    if (existingReg) {
      throw new HttpError(
        409,
        'DUPLICATE_REGISTRATION_NUMBER',
        'A registration with this registration number already exists.'
      );
    }

    if (existingProfile) {
      throw new HttpError(
        409,
        'DUPLICATE_EMAIL',
        'An account with this email already exists.'
      );
    }

    // Use Admin API createUser to bypass Supabase's 2-email/hr built-in SMTP rate limit.
    // Participant access remains gated by organizer approval (verification_status = 'approved').
    const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
      email: input.email.toLowerCase(),
      password: input.password,
      email_confirm: true,
      user_metadata: {
        full_name: input.full_name,
      },
    });

    if (createError || !createdUser.user) {
      const msg = createError?.message ?? 'Unable to create account.';
      const status = msg.toLowerCase().includes('already') ? 409 : 400;
      throw new HttpError(status, 'REGISTRATION_FAILED', msg);
    }

    const userId = createdUser.user.id;

    // Role is strictly enforced as 'participant' on public registration
    const { error: profileError } = await admin.from('profiles').upsert({
      id: userId,
      full_name: input.full_name,
      email: input.email.toLowerCase(),
      phone: input.phone ?? null,
      college: input.college,
      role: 'participant',
      is_suspended: false,
    });

    if (profileError) {
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      throw new HttpError(500, 'PROFILE_CREATE_FAILED', profileError.message);
    }

    const { data: registration, error: regError } = await admin
      .from('registrations')
      .insert({
        user_id: userId,
        registration_number: input.registration_number,
        roll_number: input.roll_number,
        academic_year: input.academic_year,
        college_name: input.college,
        admit_card_path: input.admit_card_path ?? null,
        verification_status: 'pending',
      })
      .select('*')
      .single();

    if (regError) {
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      throw new HttpError(500, 'REGISTRATION_RECORD_FAILED', regError.message);
    }

    return ok(
      {
        user_id: userId,
        email: input.email.toLowerCase(),
        role: 'participant',
        registration,
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

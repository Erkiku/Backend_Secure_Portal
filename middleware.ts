import { NextResponse, type NextRequest } from 'next/server';
import { applyCorsHeaders } from '@/lib/http/cors';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith('/api/') && request.method === 'OPTIONS') {
    const preflight = new NextResponse(null, { status: 204 });
    return applyCorsHeaders(request, preflight);
  }

  const response = await updateSession(request);
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return applyCorsHeaders(request, response);
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

import { NextResponse, type NextRequest } from 'next/server';

function getAllowedOrigins(): string[] {
  const raw = process.env.FRONTEND_ORIGINS ?? process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function matchesOriginPattern(pattern: string, origin: string): boolean {
  if (pattern === '*' || pattern === origin) return true;
  if (pattern.includes('*.')) {
    const [scheme, hostPattern] = pattern.split('://');
    const [originScheme, originHost] = origin.split('://');
    if (!scheme || !originScheme || scheme !== originScheme || !hostPattern || !originHost) {
      return false;
    }
    const suffix = hostPattern.slice(1); // ".vercel.app"
    return originHost.endsWith(suffix) && originHost.length > suffix.length;
  }
  return false;
}

export function resolveAllowedOrigin(requestOrigin: string | null): string | null {
  if (!requestOrigin) return null;
  const normalized = requestOrigin.trim().replace(/\/+$/, '');
  const allowed = getAllowedOrigins();
  return allowed.some((pattern) => matchesOriginPattern(pattern, normalized))
    ? normalized
    : null;
}

export function applyCorsHeaders(
  request: NextRequest,
  response: NextResponse
): NextResponse {
  const origin = resolveAllowedOrigin(request.headers.get('origin'));
  if (origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
    response.headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, PUT, DELETE, OPTIONS'
    );
    response.headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
    response.headers.set('Vary', 'Origin');
  }
  return response;
}

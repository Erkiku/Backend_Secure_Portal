import { describe, expect, it, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { applyCorsHeaders, resolveAllowedOrigin } from '@/lib/http/cors';

describe('CORS Origin Resolution for Separate Frontend Deployment', () => {
  const originalOrigins = process.env.FRONTEND_ORIGINS;

  afterEach(() => {
    if (originalOrigins === undefined) {
      delete process.env.FRONTEND_ORIGINS;
    } else {
      process.env.FRONTEND_ORIGINS = originalOrigins;
    }
  });

  it('allows configured frontend origin and rejects unknown origins', () => {
    process.env.FRONTEND_ORIGINS =
      'https://portal.vercel.app, https://*.vercel.app, http://localhost:3000/';

    expect(resolveAllowedOrigin('https://portal.vercel.app')).toBe('https://portal.vercel.app');
    expect(resolveAllowedOrigin('https://preview-abc.vercel.app')).toBe(
      'https://preview-abc.vercel.app'
    );
    expect(resolveAllowedOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(resolveAllowedOrigin('https://evil.example.com')).toBeNull();
  });

  it('applies credentialed CORS headers for matched origin', () => {
    process.env.FRONTEND_ORIGINS = 'https://portal.vercel.app';

    const req = new NextRequest('http://localhost:4000/api/health', {
      headers: { origin: 'https://portal.vercel.app' },
    });
    const res = applyCorsHeaders(req, NextResponse.json({ ok: true }));

    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://portal.vercel.app');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });
});

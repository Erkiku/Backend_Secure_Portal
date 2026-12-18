import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { ApiFailure, ApiSuccess } from '@/types';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Array<{ field: string; message: string }>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Array<{ field: string; message: string }>
  ) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function ok<T>(data: T, status = 200): NextResponse<ApiSuccess<T>> {
  return NextResponse.json(
    {
      success: true,
      data,
      server_timestamp: new Date().toISOString(),
    },
    { status }
  );
}

export function fail(
  status: number,
  code: string,
  message: string,
  details?: Array<{ field: string; message: string }>
): NextResponse<ApiFailure> {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
      server_timestamp: new Date().toISOString(),
    },
    { status }
  );
}

export function handleRouteError(err: unknown): NextResponse<ApiFailure> {
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    return fail(400, 'VALIDATION_ERROR', 'Request validation failed.', details);
  }

  if (err instanceof HttpError) {
    return fail(err.statusCode, err.code, err.message, err.details);
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode: unknown }).statusCode === 'number'
  ) {
    const typed = err as { statusCode: number; code?: string; message?: string };
    return fail(
      typed.statusCode,
      typed.code ?? 'REQUEST_ERROR',
      typed.message ?? 'Request failed.'
    );
  }

  const message = err instanceof Error ? err.message : 'Internal server error.';
  return fail(500, 'INTERNAL_ERROR', message);
}

export async function parseJsonBody<T>(
  request: Request,
  schema: { parse: (input: unknown) => T }
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  return schema.parse(raw);
}

/**
 * Lightweight in-memory sliding-window rate limiter per key.
 * Provides defense-in-depth alongside database-backed AI quota enforcement.
 */
const rateBucket = new Map<string, number[]>();

export function enforceRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (rateBucket.get(key) ?? []).filter((ts) => ts > cutoff);

  if (timestamps.length >= maxRequests) {
    throw new HttpError(
      429,
      'RATE_LIMITED',
      'Too many requests. Please wait before retrying.'
    );
  }

  timestamps.push(now);
  rateBucket.set(key, timestamps);
}

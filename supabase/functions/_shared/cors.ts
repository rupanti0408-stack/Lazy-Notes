/**
 * Lazy Notes — CORS & Security Response Helpers
 */

import type { ErrorCode, ErrorResponseBody } from './types.ts';

const DEFAULT_DEV_ORIGINS = [
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'http://localhost:3000',
  'http://localhost:5500',
  'http://127.0.0.1:5500'
];

function getAllowedOrigins(): string[] {
  const raw = typeof Deno !== 'undefined' ? Deno.env.get('ALLOWED_ORIGINS') : undefined;
  if (!raw || !raw.trim()) {
    return DEFAULT_DEV_ORIGINS;
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Builds strict CORS + security headers for a given incoming Request.
 * Only reflects origins explicitly present in ALLOWED_ORIGINS (or wildcard `*` if explicitly configured).
 */
export function buildCorsHeaders(req: Request): Record<string, string> {
  const requestOrigin = req.headers.get('origin') || '';
  const allowedOrigins = getAllowedOrigins();

  let allowOrigin = allowedOrigins[0] || '';
  if (allowedOrigins.includes('*')) {
    allowOrigin = '*';
  } else if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
    allowOrigin = requestOrigin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  };
}

export function isOriginAllowed(req: Request): boolean {
  const requestOrigin = req.headers.get('origin');
  // Non-browser clients (curl, server-to-server tests) do not send Origin
  if (!requestOrigin) return true;
  const allowedOrigins = getAllowedOrigins();
  if (allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(requestOrigin);
}

export function handlePreflight(req: Request): Response {
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(req)
  });
}

export function jsonResponse(
  req: Request,
  payload: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders
    }
  });
}

export function errorResponse(
  req: Request,
  status: number,
  code: ErrorCode,
  error: string,
  retryable = false,
  extraHeaders: Record<string, string> = {},
  extraBody: Partial<ErrorResponseBody> = {}
): Response {
  if (status === 401 || status === 403 || status === 429) {
    let path = '/';
    try {
      path = new URL(req.url).pathname;
    } catch {
      // keep default path
    }
    const event =
      status === 401
        ? 'auth_failure'
        : status === 403
          ? 'forbidden_request'
          : 'rate_limit_exceeded';
    console.warn(
      JSON.stringify({
        service: 'lazy-notes-security',
        event,
        status,
        code,
        method: req.method,
        path,
        timestamp: new Date().toISOString()
      })
    );
  }

  const body: ErrorResponseBody = {
    success: false,
    code,
    error,
    retryable,
    ...extraBody
  };
  return jsonResponse(req, body, status, extraHeaders);
}

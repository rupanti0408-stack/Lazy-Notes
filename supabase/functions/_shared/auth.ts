/**
 * Lazy Notes — Server-Side Supabase Auth Token Verification (Edge Functions)
 *
 * Verifies the caller's Bearer access token directly against Supabase Auth (`/auth/v1/user`)
 * using the project's public anon/publishable key (never service_role).
 * Derives verified user identity strictly server-side; never logs tokens or sensitive fields.
 */

export interface VerifiedUser {
  id: string;
  email: string | null;
  lastSignInAt?: string | null;
}

export type AuthVerificationResult =
  | { authenticated: true; user: VerifiedUser }
  | { authenticated: false; status: number; error: string };

function readEnv(name: string): string | undefined {
  if (typeof Deno === 'undefined') return undefined;
  const val = Deno.env.get(name);
  return val && val.trim() ? val.trim() : undefined;
}

/**
 * Extracts a Bearer token from the Authorization header without logging it.
 */
export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match && match[1] ? match[1].trim() : null;
}

/**
 * Extracts the first key from Supabase's JSON dictionary env vars
 * (`SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS`) or plain string fallbacks.
 */
export function extractKeyFromSupabaseEnv(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const first = parsed.find((v) => typeof v === 'string' && v.trim());
        return typeof first === 'string' ? first.trim() : undefined;
      }
      if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>;
        if (typeof record.default === 'string' && record.default.trim()) {
          return record.default.trim();
        }
        const firstVal = Object.values(record).find((v) => typeof v === 'string' && v.trim());
        return typeof firstVal === 'string' ? firstVal.trim() : undefined;
      }
    } catch {
      return undefined;
    }
  }
  return trimmed.split(',')[0]?.trim() || undefined;
}

/**
 * Builds PostgREST/Admin headers compatible with BOTH modern opaque `sb_secret_...`
 * keys (`apikey` header ONLY — never Bearer!) and legacy 3-segment JWT keys.
 */
export function buildServiceRestHeaders(
  secretKey: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const isLegacyJwt = /^eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(secretKey);
  const base: Record<string, string> = {
    apikey: secretKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra
  };
  if (isLegacyJwt) {
    base.Authorization = `Bearer ${secretKey}`;
  }
  return base;
}

/**
 * Verifies the authenticated user's access token server-side via Supabase Auth.
 */
export async function verifyAuthenticatedUser(
  req: Request,
  options?: {
    supabaseUrl?: string;
    supabaseAnonKey?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<AuthVerificationResult> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      authenticated: false,
      status: 401,
      error: 'Authentication required. Please sign in to generate study notes.'
    };
  }

  const supabaseUrl = options?.supabaseUrl ?? readEnv('SUPABASE_URL');
  const supabaseAnonKey =
    options?.supabaseAnonKey ??
    req.headers.get('apikey') ??
    extractKeyFromSupabaseEnv(readEnv('SUPABASE_PUBLISHABLE_KEYS')) ??
    readEnv('SUPABASE_ANON_KEY') ??
    undefined;

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      authenticated: false,
      status: 500,
      error: 'Authentication verification is not configured on the server.'
    };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
        Accept: 'application/json'
      }
    });

    if (!res.ok) {
      return {
        authenticated: false,
        status: 401,
        error: 'Your session is invalid or has expired. Please sign in again.'
      };
    }

    const userData = (await res.json()) as {
      id?: unknown;
      email?: unknown;
      last_sign_in_at?: unknown;
    };
    if (!userData || typeof userData.id !== 'string' || !userData.id.trim()) {
      return {
        authenticated: false,
        status: 401,
        error: 'Unable to verify user identity. Please sign in again.'
      };
    }

    return {
      authenticated: true,
      user: {
        id: userData.id,
        email: typeof userData.email === 'string' ? userData.email : null,
        lastSignInAt:
          typeof userData.last_sign_in_at === 'string' ? userData.last_sign_in_at : null
      }
    };
  } catch {
    return {
      authenticated: false,
      status: 401,
      error: 'Could not verify your session right now. Please sign in again.'
    };
  } finally {
    clearTimeout(timer);
  }
}

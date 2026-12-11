import type express from 'express';
import type { Course, LanguageCode, UserRole } from '../types/academic';

export const ALLOWED_LANGUAGES: readonly LanguageCode[] = ['en', 'am', 'om', 'ti'];
export const ALLOWED_AGENT_MODES = ['auto', 'tutor', 'document', 'research', 'teacher_assistant'] as const;
export const ALLOWED_DIFFICULTIES = ['introductory', 'intermediate', 'advanced'] as const;
export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'solomontilahun411@gmail.com';

export type AgentMode = (typeof ALLOWED_AGENT_MODES)[number];
export type ExamDifficulty = (typeof ALLOWED_DIFFICULTIES)[number];

export interface AuthenticatedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  universityId: string;
  status: 'active' | 'pending' | 'suspended';
  idToken: string;
}

export interface AuthenticatedRequest extends express.Request {
  caller?: AuthenticatedCaller;
}

export function sanitizePromptInput(text: unknown, maxLen = 2000): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/[\u0000-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidResourceId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function validateLanguage(value: unknown, fallback: LanguageCode = 'en'): LanguageCode | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase() as LanguageCode;
  return (ALLOWED_LANGUAGES as readonly string[]).includes(trimmed) ? trimmed : null;
}

export function validateAgentMode(value: unknown, fallback: AgentMode = 'auto'): AgentMode | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase() as AgentMode;
  return (ALLOWED_AGENT_MODES as readonly string[]).includes(trimmed) ? trimmed : null;
}

export function validateDifficulty(value: unknown, fallback: ExamDifficulty = 'intermediate'): ExamDifficulty | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase() as ExamDifficulty;
  return (ALLOWED_DIFFICULTIES as readonly string[]).includes(trimmed) ? trimmed : null;
}

export function isAllowedOrigin(
  origin: string | undefined,
  requestHost: string | undefined,
  extraAllowedOrigins: string[] = [],
): boolean {
  if (!origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  if (requestHost && parsed.host.toLowerCase() === requestHost.toLowerCase()) {
    return true;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') {
    return true;
  }

  if (
    parsed.protocol === 'https:' &&
    (host.endsWith('.run.app') || host.endsWith('.web.app') || host.endsWith('.firebaseapp.com'))
  ) {
    return true;
  }

  return extraAllowedOrigins.some((allowed) => allowed.trim().toLowerCase() === origin.toLowerCase());
}

export function createCorsMiddleware(extraOriginsEnv = process.env.ALLOWED_ORIGINS || '') {
  const extraOrigins = extraOriginsEnv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;

    if (!isAllowedOrigin(origin, host, extraOrigins)) {
      logSecurityEvent({
        event: 'CORS_ORIGIN_DENIED',
        path: req.path,
        ip: req.ip,
        detail: origin || 'invalid-origin',
      });
      res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
      return;
    }

    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export function createSlidingWindowLimiter(options?: {
  windowMs?: number;
  maxRequests?: number;
  maxBuckets?: number;
}) {
  const windowMs = options?.windowMs ?? 60_000;
  const maxRequests = options?.maxRequests ?? 30;
  const maxBuckets = options?.maxBuckets ?? 5000;
  const buckets = new Map<string, number[]>();

  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    const now = Date.now();
    const key = req.caller?.uid ? `uid:${req.caller.uid}` : `ip:${req.ip || 'unknown'}`;

    const recent = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      logSecurityEvent({
        event: 'RATE_LIMITED',
        uid: req.caller?.uid,
        role: req.caller?.role,
        path: req.path,
        ip: req.ip,
      });
      res.status(429).json({
        error: 'Too many AI requests. Please wait a moment and try again.',
        retryable: true,
      });
      return;
    }

    recent.push(now);
    buckets.delete(key);
    buckets.set(key, recent);

    if (buckets.size > maxBuckets) {
      for (const [bucketKey, timestamps] of buckets.entries()) {
        if (buckets.size <= maxBuckets) break;
        const fresh = timestamps.filter((ts) => now - ts < windowMs);
        if (fresh.length === 0) {
          buckets.delete(bucketKey);
        }
      }
      while (buckets.size > maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (!oldestKey) break;
        buckets.delete(oldestKey);
      }
    }

    next();
  };
}

export function evaluateCourseAuthorization(
  caller: Pick<AuthenticatedCaller, 'role' | 'universityId' | 'status'>,
  course: Pick<Course, 'universityId'>,
  isEnrolled: boolean,
): { allowed: boolean; status: number; reason?: string } {
  if (caller.status !== 'active') {
    return {
      allowed: false,
      status: 403,
      reason: 'Your account is currently suspended or inactive.',
    };
  }

  if (caller.role === 'super_admin') {
    return { allowed: true, status: 200 };
  }

  if (caller.role === 'admin' || caller.role === 'teacher') {
    if (isEnrolled) {
      return { allowed: true, status: 200 };
    }
    if (!caller.universityId || caller.universityId !== course.universityId) {
      return {
        allowed: false,
        status: 403,
        reason: 'Cross-university course access is forbidden for your institution assignment.',
      };
    }
    return { allowed: true, status: 200 };
  }

  if (!isEnrolled) {
    return {
      allowed: false,
      status: 403,
      reason: 'Please enroll in this course before using its AI Tutor or assessments.',
    };
  }

  return { allowed: true, status: 200 };
}

export function evaluateRolePermission(
  caller: Pick<AuthenticatedCaller, 'role' | 'universityId' | 'status'>,
  allowedRoles: readonly UserRole[],
  targetUniversityId?: string,
): { allowed: boolean; status: number; reason?: string } {
  if (caller.status !== 'active') {
    return { allowed: false, status: 403, reason: 'Your account is not active.' };
  }

  if (!allowedRoles.includes(caller.role)) {
    return { allowed: false, status: 403, reason: 'Insufficient role permissions for this action.' };
  }

  if (caller.role !== 'super_admin' && targetUniversityId) {
    if (!caller.universityId || caller.universityId !== targetUniversityId) {
      return {
        allowed: false,
        status: 403,
        reason: 'Cross-university management is restricted to Super Administrators.',
      };
    }
  }

  return { allowed: true, status: 200 };
}

export interface DecodedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface StoredProfileMeta {
  role: UserRole;
  universityId: string;
  status: 'active' | 'pending' | 'suspended';
}

export type VerifyIdTokenFn = (idToken: string) => Promise<DecodedFirebaseUser>;
export type FetchUserMetaFn = (uid: string, email: string, idToken: string) => Promise<StoredProfileMeta>;

export function createFirebaseAuthMiddleware(
  verifyIdToken: VerifyIdTokenFn,
  fetchUserMeta: FetchUserMetaFn,
) {
  return async (
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction,
  ): Promise<void> => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) {
      logSecurityEvent({ event: 'AUTH_MISSING_TOKEN', path: req.path, ip: req.ip });
      res.status(401).json({ error: 'Authentication required. Please sign in with Google to continue.' });
      return;
    }

    const idToken = match[1];
    try {
      const decoded = await verifyIdToken(idToken);
      if (!decoded.uid || !decoded.emailVerified) {
        logSecurityEvent({ event: 'AUTH_UNVERIFIED_EMAIL', uid: decoded.uid, path: req.path, ip: req.ip });
        res.status(403).json({ error: 'A verified email account is required.' });
        return;
      }

      const meta = await fetchUserMeta(decoded.uid, decoded.email, idToken);
      if (meta.status !== 'active') {
        logSecurityEvent({
          event: 'AUTH_ACCOUNT_INACTIVE',
          uid: decoded.uid,
          role: meta.role,
          path: req.path,
          ip: req.ip,
        });
        res.status(403).json({ error: 'Your account is suspended or pending approval.' });
        return;
      }

      req.caller = {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: decoded.emailVerified,
        role: meta.role,
        universityId: meta.universityId,
        status: meta.status,
        idToken,
      };
      next();
    } catch {
      logSecurityEvent({ event: 'AUTH_INVALID_TOKEN', path: req.path, ip: req.ip });
      res.status(401).json({ error: 'Invalid or expired authentication session. Please sign in again.' });
    }
  };
}

export function requireRoles(allowedRoles: readonly UserRole[]) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    if (!req.caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.caller.role)) {
      logSecurityEvent({
        event: 'RBAC_DENIED',
        uid: req.caller.uid,
        role: req.caller.role,
        path: req.path,
        ip: req.ip,
      });
      res.status(403).json({ error: 'Only authorized instructors or administrators can perform this action.' });
      return;
    }
    next();
  };
}

export function wrapUntrustedReferenceMaterial(chunks: { title: string; pageCount: number; contentText: string }[]): string {
  if (chunks.length === 0) return '';
  return chunks
    .map((m, idx) => {
      const safeTitle = sanitizePromptInput(m.title, 180);
      const safeBody = sanitizePromptInput(m.contentText, 3000)
        .replace(/<\/?untrusted_course_material[^>]*>/gi, '');
      return `<untrusted_course_material index="${idx + 1}" title="${safeTitle}" pages="${m.pageCount}">\n${safeBody}\n</untrusted_course_material>`;
    })
    .join('\n\n');
}

export function logSecurityEvent(payload: {
  event: string;
  uid?: string;
  role?: UserRole;
  path?: string;
  ip?: string;
  detail?: string;
}): void {
  console.warn(
    JSON.stringify({
      type: 'security_event',
      timestamp: new Date().toISOString(),
      ...payload,
    }),
  );
}

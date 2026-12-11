# EduTech Ethiopia — Phase 2 Security Audit & Hardening Report

**Branch:** `phase-2-security`  
**Audit Scope:** Backend Express API, Firebase Authentication, Firestore Security Rules, Multi-Tenant Isolation, Input Sanitization, Rate Limiting, CORS, HTTP Headers, and Client Auth Boundaries.

---

## 1. Security Vulnerabilities Identified & Remediated

| Severity | Finding | Resolution Implemented | Files |
|---|---|---|---|
| **CRITICAL** | AI & PDF endpoints (`/api/ai/tutor`, `/api/ai/exam`, `/api/materials/extract`) accepted unauthenticated requests without token verification or RBAC checks | Added Firebase ID Token verification (`firebase-admin/auth`) and active-user metadata checks across all AI/extraction routes; restricted `/api/materials/extract` to `teacher`, `admin`, and `super_admin` roles. | `src/server/security.ts`, `src/server/firestoreRest.ts`, `src/server/app.ts` |
| **CRITICAL** | `/api/ai/tutor` & `/api/ai/exam` trusted client-supplied `materialsContext`, permitting prompt injection and cross-course/unreleased content spoofing | Removed server reliance on client `materialsContext`. Server retrieves course metadata and authorized course materials directly using the caller's verified token and wraps chunks inside `<untrusted_course_material>` reference tags. | `src/server/app.ts`, `src/server/firestoreRest.ts`, `src/server/security.ts`, `src/components/CourseWorkspaceModal.tsx` |
| **HIGH** | Unenrolled students or cross-university instructors could query course materials or execute AI tutoring on restricted courses | Added `evaluateCourseAuthorization` and `evaluateRolePermission` on backend endpoints plus tightened `firestore.rules` so `/materials` reads strictly require active enrollment or university-scoped instructor/admin assignment. | `firestore.rules`, `src/server/security.ts`, `src/lib/firestoreService.ts` |
| **HIGH** | Missing security headers (`helmet`), unrestricted CORS origins, and IP-only unbounded rate limiter map | Enabled `helmet` (iframe- and Google-popup-compatible configuration), explicit origin allowlist via `createCorsMiddleware` (`ALLOWED_ORIGINS` support), `trust proxy`, and UID-keyed sliding-window rate limiter with LRU eviction cap (`maxBuckets = 5000`). | `src/server/app.ts`, `src/server/security.ts`, `.env.example` |
| **MEDIUM** | `auditLogs` rules allowed spoofing `actorEmail` or writing non-standard actions; `/users` and `/courses` allowed cross-tenant admin leaks | Hardened `firestore.rules` to enforce `actorUid == request.auth.uid`, `actorEmail == request.auth.token.email`, `actorRole == currentUserRole()`, uppercase action format, and strict `universityId` scoping for university admins. | `firestore.rules`, `firebase-blueprint.json`, `src/types/academic.ts` |
| **MEDIUM** | `ErrorBoundary` rendered raw `FirestoreErrorInfo` JSON containing `authInfo` PII (`email`, `userId`); `testConnection()` fired before sign-in | Removed module-level unauthenticated `testConnection()` call, added `getCurrentIdToken()`, and sanitized `ErrorBoundary` fallback messages so internal metadata never renders in the DOM. | `src/lib/firebase.ts`, `src/components/ErrorBoundary.tsx`, `src/App.tsx` |
| **MEDIUM** | Unvalidated AI enum inputs (`language`, `agentMode`, `difficulty`, `courseId`) and unhandled JSON parse errors | Added strict server allowlist validators (`validateLanguage`, `validateAgentMode`, `validateDifficulty`, `isValidResourceId`), control-character sanitization, and defensive JSON parsing. | `src/server/security.ts`, `src/server/app.ts` |

---

## 2. Multi-Role Isolation Matrix

| Capability | Student | Teacher | University Admin | Super Admin |
|---|---|---|---|---|
| **Browse Public Catalog (`universities`, `departments`, `courses`)** | Read | Read | Read | Read |
| **Read Course Materials** | Enrolled courses only | Own university courses | Own university courses | All |
| **Run AI Tutor & Practice Exam (`/api/ai/tutor`, `/api/ai/exam`)** | Enrolled courses only | Own university courses | Own university courses | All |
| **Upload / Extract Course PDF (`/api/materials/extract`)** | Denied (`403`) | Own university courses | Own university courses | All |
| **Manage Users & Departments** | Own profile only (no role change) | Denied (`403`) | Own university only | Global + Audit Logs |

---

## 3. Verification Evidence

- **Firestore Security Rules Linting & Deployment**: `npx eslint firestore.rules` (`0` errors) and live rule deployment via `fax.DeployRules`.
- **Automated Unit & HTTP API Integration Suite**: `npx --yes tsx --test src/lib/academicRules.test.ts src/server/security.test.ts` covering unauthenticated `401`, unverified email `403`, suspended user `403`, unenrolled student `403`, cross-university teacher `403`, student RBAC block on extraction `403`, invalid enums `400`, disallowed CORS `403`, rate limit `429`, and forged `materialsContext` neutralization.
- **Structured Security Audit Logging**: Security events (`AUTH_MISSING_TOKEN`, `CORS_ORIGIN_DENIED`, `RBAC_DENIED`, `COURSE_ACCESS_DENIED`, `RATE_LIMITED`) emit structured JSON security logs server-side without exposing secrets or stack traces to clients.

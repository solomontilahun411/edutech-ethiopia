# EduTech Ethiopia — Phase 4: Modular Backend API Architecture

## 1. Modular Directory Layout (`src/server/`)
`server.ts` mounts the modular Express application built in `src/server/app.ts` alongside Vite SSR/dev middlewares in development or static `dist/` hosting in production:

- `src/server/app.ts` — Slim composition root configuring `helmet` security headers, origin-allowlisted CORS, JSON payload limits (`1mb` default, `10mb` on `/api/materials/extract`), malformed JSON handling, and modular routers.
- `src/server/security.ts` — Firebase ID token middleware (`createFirebaseAuthMiddleware`), role guards (`requireRoles`), multi-tenant institution & enrollment evaluators (`evaluateCourseAuthorization`, `evaluateRolePermission`), sliding-window rate limiter, input sanitizers, and prompt-injection XML delimiters.
- `src/server/geminiService.ts` — Server-only `@google/genai` client, transient-error retry with exponential backoff, timeout bounds, and structured schema handlers for Tutor, Exam Generator, and PDF Extraction.
- `src/server/firestoreRest.ts` — Caller-token Firestore REST bridge enforcing Firestore security rules end-to-end with atomic `REQUEST_TIME` commits (`documents:commit`).
- `src/server/taskQueue.ts` — Bounded `AsyncTaskQueue` abstraction with strict owner/super-admin access controls (`GET /api/tasks/:taskId`).
- `src/server/routes/`
  - `aiRoutes.ts` — `POST /api/ai/tutor`, `POST /api/ai/exam`, `POST /api/materials/extract`
  - `catalogRoutes.ts` — `GET /api/catalog/universities`, `GET /api/catalog/departments`, `GET /api/catalog/courses`, `GET /api/catalog/enrollments/me`, `POST /api/catalog/enrollments`
  - `academicRoutes.ts` — `GET /api/courses/:courseId/materials`, `GET /api/courses/:courseId/assignments`, `POST /api/courses/:courseId/assignments`, `POST /api/assignments/:assignmentId/submissions`, `PATCH /api/submissions/:submissionId/grade`, `GET /api/notifications/me`, `PATCH /api/notifications/:notificationId/read`, `GET /api/audit-logs`, `GET /api/tasks/:taskId`

## 2. Security & Multi-Tenancy Guarantees
- Every `/api/*` endpoint except `GET /api/health` requires a verified Firebase ID token (`Authorization: Bearer <idToken>`) and an active account status.
- Course materials, assignments, AI Tutor, and Exam endpoints re-verify student enrollment or same-university instructor ownership server-side before returning data or invoking Gemini.
- Assignment authoring and submission grading validate university tenancy (`course.universityId` / `submission.universityId`) and record `gradedByUid` directly from `req.caller.uid`.
- Audit log reads (`GET /api/audit-logs`) are restricted to `super_admin`.

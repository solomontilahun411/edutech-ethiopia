# EduTech Ethiopia — Phase One Technical & Security Audit Report

**Audit Date:** 2026-12-10  
**Repository:** `https://github.com/solomontilahun411/edutech-ethiopia`  
**Audit Scope:** Complete repository inspection (frontend, Express backend, Firebase Auth, Cloud Firestore rules & blueprint, PostgreSQL DDL, AI/RAG pipeline, dependencies, tests, documentation, and deployment readiness).  
**Code Modification Status:** **No source code modified.** This document completes **Phase One (Inspection & Audit)** prior to user approval of the Phase 2–9 implementation plan.

---

## 1. Current Architecture

EduTech Ethiopia currently operates in a **Dual-Track Architecture**:

1. **Live Runtime Application (Single-Service Node/Express + React SPA + Firebase)**
   - **Frontend (`src/`):** React 19 + TypeScript + Tailwind CSS v4 SPA bundled by Vite 8 (`vite.config.ts`). Manages landing catalog (`src/components/LandingView.tsx`), role-switched portal (`src/components/WorkspacePortal.tsx`), course AI/materials/exam modal (`src/components/CourseWorkspaceModal.tsx`), and architecture docs (`src/components/ArchitectureDocsView.tsx`).
   - **API & App Server (`server.ts`):** Express 4 server on port `3000` mounting Vite middleware in dev (`tsx server.ts`) and serving `dist/` in production. Hosts `/api/health`, `/api/ai/tutor`, `/api/ai/exam`, and `/api/materials/extract` powered by `@google/genai` (`gemini-4-hydrogen`).
   - **Auth & Persistence (`src/lib/firebase.ts`, `src/lib/firestoreService.ts`, `firestore.rules`, `firebase-blueprint.json`):** Firebase Google Sign-In (`signInWithPopup`) + Cloud Firestore database (`ai-studio-e49497cb-f67e-43db-9152-cf89238f6153` in `firebase-applet-config.json`).

2. **Target Multi-Service Production Blueprint (`docs/` — Design/DDL Only)**
   - `docs/ARCHITECTURE.md`, `docs/SRS.md`, and `docs/schema.sql` define a 23-table PostgreSQL + `pgvector` schema, Redis/Celery async workers, Django/FastAPI gateway, LangGraph 7-agent orchestrator, and React Native + Expo mobile app. None of those target services or PostgreSQL drivers exist in runtime dependencies yet.

---

## 2. Existing Implemented Features

- **Multilingual UI Foundation (`src/lib/i18n.ts`):** Full English and Amharic (`አማርኛ`) translations with `Noto Sans Ethiopic` typography (`index.html:14`), dark/light mode toggle (`src/App.tsx:57,85-87`), and placeholders for `om` (Afaan Oromo) and `ti` (Tigrinya).
- **Institutional Catalog & Seeding (`src/lib/seedData.ts`, `src/lib/firestoreService.ts:380-478`):** 20 Ethiopian universities, 68 departments grouped across 7 Ethiopian colleges (`ETHIOPIAN_COLLEGES` in `src/lib/academicRules.ts:3-32`), 14 bilingual courses, and 11 grounded learning materials, with chunked Firestore batch seeding (`<= 400` ops/batch).
- **Search & Multi-Faceted Filtering (`src/lib/academicRules.ts:195-252`, `LandingView.tsx`):** Search and filtering across universities, regions, colleges, departments, and bilingual English/Amharic course metadata.
- **Course AI Tutor & Practice Exam (`server.ts:173-348`, `CourseWorkspaceModal.tsx`):**
  - Bilingual AI Tutor with agent-mode selector, structured JSON output (`answer`, `agentUsed`, `citations`, `evaluationStatus`, `followUpPrompts`), exponential retry/backoff (`server.ts:151-167`), and error retry controls.
  - Practice Exam generator (`introductory`, `intermediate`, `advanced`) with interactive self-grading and explanations.
- **Lecture Notes & PDF Upload (`server.ts:350-470`, `CourseWorkspaceModal.tsx:76-239`, `src/lib/firestoreService.ts:330-378`):**
  - RBAC-gated (`canManageCourses(effectiveRole)`) `.pdf`, `.txt`, `.md` upload + manual note authoring, Gemini PDF text/metadata extraction (`POST /api/materials/extract`), character-bound validation (`<= 15,000` chars), and author/admin deletion.
- **Firestore Security Rules & Linter (`firestore.rules`, `eslint.config.js`):** Default-deny catch-all (`firestore.rules:5-7`), schema validators (`isValidUserProfile`, `isValidUniversity`, etc.), `email_verified == true` check (`firestore.rules:22`), and `@firebase/eslint-plugin-security-rules` checks.
- **Unit Tests (`src/lib/academicRules.test.ts`):** 8/8 passing `node:test` tests covering university code normalization, form/material validation, RBAC helpers, bilingual filtering, and `retrieveRelevantMaterials` course isolation.

---

## 3. Incomplete Features (vs. Target Requirements)

| Area | Current State | Missing Production Capability |
|---|---|---|
| **Relational DB + Vector RAG** | `docs/schema.sql` only (`package.json` has no PostgreSQL/pgvector driver) | Live PostgreSQL + `pgvector` tables, Drizzle/Prisma migrations, chunking & embedding pipeline (`gemini-embedding-2` or equivalent) |
| **Document Parsing** | `.pdf`, `.txt`, `.md` only (`server.ts:368-374`) | `.docx` and `.pptx` extraction, background job queue (Redis/worker), Cloud Storage object persistence, page-level chunk citations |
| **7 AI Agents** | Prompt-routed inside `/api/ai/tutor` & `/api/ai/exam` | True stateful multi-agent orchestration (LangGraph), dedicated Recommendation, Research, Teacher Assistant, and independent Evaluation checks |
| **LMS Workflows** | Catalog + Enrollment + Ephemeral Tutor/Exam | Persistent `conversations`/`messages` & `exams` CRUD in UI, Assignments & Submissions, Grades, Notifications, Exam Teacher-Approval Queue |
| **Dashboards** | Single shared `WorkspacePortal.tsx` | Dedicated views for Student Grades/Assignments/Notifications, Teacher Analytics/Grading/Exam Approval, University Admin Analytics, Super Admin AI Cost/System Monitoring |
| **Languages** | `en` and `am` active (`i18n.ts:4-5`) | `om` (Afaan Oromo) and `ti` (Tigrinya) translations (`i18n.ts:6-7` have `ready: false`) |
| **CI/CD & Ops** | Manual scripts (`scripts/git_push_milestones.sh`) | GitHub Actions CI, Docker/Compose, automated E2E + API + Firestore Emulator test suite |

---

## 4. Audit Findings by Severity

### CRITICAL

1. **Unauthenticated Backend AI & PDF Extraction Endpoints**
   - **Files:** `server.ts:173` (`/api/ai/tutor`), `server.ts:271` (`/api/ai/exam`), `server.ts:350` (`/api/materials/extract`)
   - **Problem:** None of the `POST /api/*` routes verify a Firebase ID token (`Authorization: Bearer <token>`) via `firebase-admin` or equivalent cryptographic JWT verification. Any unauthenticated client on the internet can invoke Gemini LLM inference, consume `GEMINI_API_KEY` quota, or call the teacher-only document extraction endpoint.
   - **Impact:** API abuse/cost exhaustion, privilege bypass (students or unauthenticated users running teacher extraction endpoints).

2. **Client-Supplied `materialsContext` Bypasses Server-Side Course/Enrollment Authorization (Broken Access Control in RAG)**
   - **Files:** `server.ts:181, 212, 279, 300`; `src/components/CourseWorkspaceModal.tsx:177-198`
   - **Problem:** The browser selects materials from client state and sends raw `materialsContext` text in the POST body to `/api/ai/tutor` and `/api/ai/exam`. The backend never checks whether the caller is enrolled in `courseId`, belongs to `universityId`, or even provided real course documents (allowing prompt stuffing / cross-course data bypass).
   - **Impact:** Any caller can inject arbitrary context into RAG prompts or bypass course enrollment access restrictions.

---

### HIGH

3. **Lack of University-Level Tenant Isolation in Firestore Rules**
   - **Files:** `firestore.rules:41-47, 202-223, 227-332, 366-387`
   - **Problem:**
     - `isAdmin()` (`firestore.rules:41-43`) grants **global** admin privileges across *all* universities rather than scoping to `user.universityId == resource.universityId`.
     - `allow list: if isAdmin()` (`firestore.rules:203`) lets any University Admin read all users platform-wide, and `firestore.rules:221` permits an Admin of University A to promote/modify users of University B (`existing().role != 'super_admin'`).
     - `universities/{id}`, `departments/{id}`, `courses/{id}`, `materials/{id}`, `enrollments/{id}`, and `exams/{id}` lack `universityId` ownership checks for `isAdmin()` and `isTeacher()` (`firestore.rules:231, 250, 275, 292, 325, 368`). Any teacher from University A can `list` all enrollments across all universities (`firestore.rules:292`) and read draft exams of University B (`firestore.rules:367-368`).
   - **Impact:** Violates multi-tenant university data isolation required between Ethiopian institutions.

4. **All Signed-In Users Can Read All `materials` Across All Courses & Universities**
   - **Files:** `firestore.rules:313-315`; `src/lib/firestoreService.ts:120-128`
   - **Problem:** `match /materials/{materialId}` allows `get` and `list` for any `isSignedIn()` user without checking enrollment in `courseId`, teaching assignment, or matching `universityId`. Furthermore, `src/App.tsx:95` eagerly downloads up to 200 materials globally into every signed-in client.
   - **Impact:** Proprietary lecture notes and exam prep materials leak to unenrolled users and external universities.

5. **Client-Writable `auditLogs` Allows Log Forgery & Role Spoofing**
   - **Files:** `firestore.rules:389-396`; `src/lib/firestoreService.ts:164-183`
   - **Problem:** `auditLogs` creation happens directly from client JS (`recordAuditLog`), and `firestore.rules:392-396` only validates `incoming().actorUid == request.auth.uid`, without checking `incoming().actorRole == currentUserRole()`. Any signed-in student can insert fake `auditLogs` claiming `actorRole: "super_admin"` or forged actions.
   - **Impact:** Compromises integrity and non-repudiation of the security audit trail.

6. **Cross-Layer Schema Drift (`EvaluationStatus` & `departments.college`)**
   - **Files:** `firebase-blueprint.json:139`, `firestore.rules:166`, `server.ts:241-242, 261`, `docs/schema.sql:31-42`
   - **Problem:**
     - `firestore.rules:166` restricts `Message.evaluationStatus` to `['verified', 'revised', 'pending_review']`, whereas `server.ts:261` returns `'verified' | 'needs_review'`. Persisting `'needs_review'` directly to Firestore would trigger `PERMISSION_DENIED`.
     - `departments` in `src/types/academic.ts:36-37`, `firebase-blueprint.json:46-47`, and `firestore.rules:86-89` include `college` and `collegeAm`, which are missing from `docs/schema.sql:31-42`.
   - **Impact:** Runtime Firestore write failures when conversation persistence is wired; mismatched SQL migrations if `docs/schema.sql` is executed as-is.

7. **Unconditional Unauthenticated Firestore Probe on Startup (`testConnection()`)**
   - **Files:** `src/lib/firebase.ts:67-77`; `firestore.rules:197-199`
   - **Problem:** `testConnection()` runs at module evaluation time (`src/lib/firebase.ts:77`) calling `getDocFromServer(doc(db, 'test', 'connection'))` before sign-in, while `firestore.rules:198` requires `isSignedIn()`.
   - **Impact:** Triggers an automatic `PERMISSION_DENIED` network failure on every unauthenticated page load.

---

### MEDIUM

8. **Missing Security Middleware (`helmet`, explicit CORS policy) & Proxy-Aware Rate Limiting**
   - **Files:** `server.ts:10-46`
   - **Problem:** Express lacks security response headers (`helmet` / CSP / `X-Content-Type-Options` / `Referrer-Policy`) and explicit CORS origin controls. `aiRateLimit` (`server.ts:31-46`) uses an unbounded in-memory `Map` keyed by `req.ip` without `app.set('trust proxy', 1)` or periodic key eviction.
   - **Impact:** Behind Cloud Run reverse proxies, rate limits may collapse to a single shared proxy IP or leak memory over time; missing hardened API headers.

9. **Unpaginated Global Firestore Queries & Silent RAG Truncation**
   - **Files:** `src/lib/firestoreService.ts:90-152`, `src/App.tsx:90-116`
   - **Problem:** `listUniversities` (`limit(100)`), `listDepartments` (`limit(500)`), `listCourses` (`limit(200)`), `listMaterials` (`limit(200)`), and `listUsersForAdmin` (`limit(100)`) load entire collections at login with no pagination or university/course `where(...)` filters. Exceeding 200 materials silently drops documents from RAG.
   - **Impact:** Degrading startup latency, excessive Firestore read billing, and missing lecture notes in AI search at scale.

10. **AI Conversations and Generated Exams Not Persisted (`conversations` & `exams` Dead Collections)**
    - **Files:** `src/components/CourseWorkspaceModal.tsx:43-69`, `firestore.rules:334-387`
    - **Problem:** Despite full schemas and rules for `/conversations/{id}/messages` and `/exams/{id}`, all AI Tutor history and generated exams reside in local component `useState` and disappear on modal close/refresh; teachers have no UI to review/approve `draft` exams into `published`.
    - **Impact:** Loss of student study history and unimplemented teacher exam-approval workflow.

11. **O(N × M) Counts Computed Inside React Render Loops**
    - **Files:** `src/components/LandingView.tsx:391-392, 566`; `src/components/WorkspacePortal.tsx:718, 1104`
    - **Problem:** `.filter(...).length` runs per card/row during every render (`universities`, `departments`, `courses` loops), rather than memoized `Map<string, number>` lookups.
    - **Impact:** Unnecessary UI work on filter keystrokes as catalog grows.

12. **Monolithic UI Components (`WorkspacePortal.tsx` 1,397 lines; `CourseWorkspaceModal.tsx` 850+ lines)**
    - **Files:** `src/components/WorkspacePortal.tsx`, `src/components/CourseWorkspaceModal.tsx`
    - **Problem:** All four roles' tabs, CRUD forms, profile settings, and audit views live in a single 1,397-line file, and `CourseWorkspaceModal` mixes chat, file upload, PDF extraction, and exam grading in one file.
    - **Impact:** Harder maintenance, testing, and role-specific dashboard expansion.

13. **Insufficient Automated Test Coverage**
    - **Files:** `src/lib/academicRules.test.ts` (only test file)
    - **Problem:** Only 8 pure-function unit tests exist. There are **zero** Express API integration tests, **zero** auth/RBAC middleware tests, **zero** database/RAG retrieval tests, **zero** automated Firestore rules tests validating `security_spec.md` ("Dirty Dozen"), and **zero** CI E2E test scripts.
    - **Impact:** High regression risk when refactoring security, PostgreSQL migration, and RAG pipelines.

14. **Unhandled Input Enum Validation & Uncaught JSON Parse Formatting on Server**
    - **Files:** `server.ts:179-180, 256, 276-277, 338, 451`
    - **Problem:** `agentMode`, `difficulty`, and `language` are not validated against explicit allowlists (`['auto','tutor','document','research','teacher_assistant']`, `['introductory','intermediate','advanced']`, `['en','am','om','ti']`); `JSON.parse` failures fall back to generic 500 rather than structured validation error recovery.

---

### LOW

15. **Sensitive Error Context Serialized into Thrown Client Errors**
    - **Files:** `src/lib/firebase.ts:41-65`, `src/components/ErrorBoundary.tsx:30-32`
    - **Problem:** `handleFirestoreError` embeds `uid`, `email`, and provider metadata into `throw new Error(JSON.stringify(errInfo))`, which `ErrorBoundary` displays directly in `this.state.message`.

16. **Dev/Lint Dependencies Placed in Runtime `dependencies` & Bleeding-Edge Tooling Versions**
    - **Files:** `package.json:14-40`
    - **Problem:** `eslint` (`^10.16.0`) and `@firebase/eslint-plugin-security-rules` live in `dependencies` instead of `devDependencies`; `typescript: ^7.0.2` and `vite: ^8.3.0` require care if running external Node/Docker builds.

17. **Documentation & Git Script Drift**
    - **Files:** `TODO.md:28`, `README.md`, `scripts/git_push_milestones.sh`
    - **Problem:** `TODO.md` does not reflect the live `/api/materials/extract` PDF upload feature or 20-university/68-department expansion; `scripts/git_push_milestones.sh` rewrites 105 synthetic backdated commits to `main` instead of incremental branch commits.

---

## 5. Verification Baseline Observed During Audit

- `npx --yes tsx --test src/lib/academicRules.test.ts`: **8/8 tests passing**
- `npm run lint` (`tsc --noEmit`): **0 errors**
- `npm run build` (`vite build`): **Passes**
- `npx eslint firestore.rules`: **0 errors**
- **Missing Checks:** No server API test runner, no PostgreSQL connectivity/migration check, no Firestore Rules Emulator test run, no Git repository initialized inside sandbox (`/app/applet`).

---

## 6. Proposed Implementation Plan (Phases 2–9) — Branch-per-Phase Strategy

Per your instruction (**each pushed milestone on its own branch**, never pushing without explicit approval, and zero source edits until approved):

| Phase | Target Git Branch | Key Deliverables & Scope |
|---|---|---|
| **Phase 2: Security** | `phase-2-security` | Server-side Firebase ID token verification middleware (`requireAuth`, `requireRole`, university-scoping), removal of client-trusted `materialsContext`, server-verified Firestore/backend RBAC + university isolation in `firestore.rules`, audit log hardening, `helmet`, explicit CORS, bounded proxy-aware rate limiting, safe error sanitization, `SECURITY_AUDIT_REPORT.md` |
| **Phase 3: Database Architecture** | `phase-3-database` | Provision/configure PostgreSQL + `pgvector` (via Cloud SQL / Drizzle ORM), unify `schema.sql` + migrations for all 23 entities (including `departments.college`, `assignments`, `submissions`, `ai_documents`, `ai_embeddings`, `notifications`, `ai_usage`), eliminate Firestore/SQL duplication (`Firebase Auth` for auth, `PostgreSQL` for relational + vector data), `DATABASE_ARCHITECTURE.md` |
| **Phase 4: Core Backend** | `phase-4-backend` | Modularize `server.ts` into `src/server/{middleware,routes,services}`, protected REST APIs for Universities, Departments, Courses, Enrollments, Materials, Assignments, Grades, Notifications, Audit Logs, and Redis/async task abstractions |
| **Phase 5: Frontend Improvements** | `phase-5-frontend` | Split `WorkspacePortal.tsx` into dedicated role dashboards (Student, Teacher, University Admin, Super Admin), add Assignments/Grades/Notifications UI, Exam Approval Queue, persistent AI Conversations, `useMemo` counts, Afaan Oromo & Tigrinya i18n scaffolding |
| **Phase 6: Real RAG & 7 AI Agents** | `phase-6-ai-rag` | Full ingestion pipeline (PDF/DOCX/PPTX -> clean -> chunk -> Gemini embeddings -> `pgvector` semantic search filtered strictly by `course_id` + enrollment ACL -> LLM with page citations & "not found in materials" grounding + LangGraph orchestrator + Evaluation Agent + usage tracking), `AI_RAG_ARCHITECTURE.md` |
| **Phase 7: Testing & Bug Fixing** | `phase-7-testing` | Automated tests: unit, Express API integration, Auth/RBAC isolation, PostgreSQL + pgvector RAG isolation, Firestore Rules emulator ("Dirty Dozen"), AI evaluation checks, and Playwright E2E suite, `TESTING_REPORT.md` |
| **Phase 8: Performance** | `phase-8-performance` | Pagination, DB indexing (`HNSW`/`IVFFlat` on `pgvector`, composite B-tree indexes), caching layer (Redis/in-memory fallback), async document ingestion queue, structured request logging & metrics |
| **Phase 9: Deployment & Roadmap** | `phase-9-deployment` | `Dockerfile` / `docker-compose.yml`, GitHub Actions CI/CD, backup/recovery runbook, `DEPLOYMENT_GUIDE.md`, `IMPLEMENTATION_ROADMAP.md` (Amharic Voice Tutor, Past Exam Analyzer, Smart Study Plan, Offline, Live Classes, Expo Mobile), updated `README.md` |

---

## 7. Next Action Required from You

1. Review this **Phase One Technical Audit Report** (`TECHNICAL_AUDIT_REPORT.md`).
2. Confirm approval to begin **Phase 2 (Security Improvements)** on branch `phase-2-security` (and let me know if you want Cloud SQL PostgreSQL provisioned in Phase 3 via the AI Studio Cloud SQL setup flow, or external PostgreSQL credentials).

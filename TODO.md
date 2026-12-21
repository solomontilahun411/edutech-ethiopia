# EduTech Ethiopia — Development Checklist

## Phase 1: Requirements & Architecture
- [x] Analyze complete platform requirements and produce `docs/SRS.md`
- [x] Design system architecture, ER model, and 7-agent orchestrator in `docs/ARCHITECTURE.md`
- [x] Create 23-table normalized PostgreSQL + pgvector DDL in `docs/schema.sql`
- [x] Define Firestore blueprint (`firebase-blueprint.json`) and security rules (`firestore.rules`)

## Phase 2: Backend & Persistence Foundation
- [x] Configure Express server with Vite middleware (`server.ts`)
- [x] Implement rate limiting and input sanitization on AI endpoints
- [x] Configure Firebase Authentication and strict RBAC rules (Student, Teacher, Admin, Super Admin)
- [x] Implement immutable administrative audit logging (`auditLogs`)

## Phase 3: Frontend & Bilingual Experience
- [x] Configure EduTech Ethiopia visual tokens (`#0F2D52`, `#0D9488`, `#CA8A04`) and `Noto Sans Ethiopic` typography
- [x] Build 3-zone Top Navigation, Light/Dark mode switch, and 4-language toggle (English, Amharic `አማርኛ`, Afaan Oromoo, Tigrinya `ትግርኛ`)
- [x] Build Landing Page, Academic Preview Mode, and Role Workspace Portal

## Phase 4: Universities, Departments & Courses
- [x] Implement Ethiopian university registry CRUD & validation
- [x] Implement academic department registry CRUD & parent integrity checks
- [x] Implement bilingual course catalog, search/filtering, and student enrollment

## Phase 5: AI Tutor, Course-Scoped RAG & Examinations
- [x] Implement server-side `/api/ai/tutor` with course-scoped material retrieval
- [x] Implement server-side `/api/ai/exam` structured practice exam generation
- [x] Add PDF/DOCX/PPTX binary extraction with `[Page N]` / `[Slide N]` citation mapping (`/api/materials/extract`)
- [x] Add interactive timed exam runner, AI/offline rubric grading (`/api/ai/grade-exam`), and offline attempt auto-sync
- [x] Add persistent multi-thread AI Tutor conversation history, thread deletion, and Markdown export (`src/lib/conversationHistory.ts`)
- [x] Add semantic vector indexing via `gemini-embedding-2` + hybrid course-scoped RAG

## Phase 6: Advanced Agentic Workflows
- [x] Implement persistent multi-turn LangGraph-style state checkpoints (`src/lib/agentCheckpoints.ts`)
- [x] Add Teacher human-in-the-loop exam publication approval queue

## Phase 7: Analytics, Assignments & Notifications
- [x] Build assignment submission and rubric grading module
- [x] Build Teacher Assistant syllabus/lesson/rubric builder (`/api/ai/teacher-assistant`) and CSV/printable PDF report exports (`src/lib/teacherReports.ts`)
- [x] Build Learning Recommendation Engine, Notifications Center, and analytics dashboards

## Phase 8: Offline PWA & Mobile Readiness
- [x] Configure installable PWA (`vite-plugin-pwa`, offline detection banner, branded PNG icons)
- [x] Implement Offline Study Packs caching and Markdown export (`src/lib/offlineStudyPacks.ts`)
- [x] Initialize Expo mobile workspace sharing REST/Auth contracts (`mobile/`)

## Phase 9: Testing, CI/CD & Production Deployment
- [x] Unit-test academic validation, RBAC, RAG isolation, offline packs, checkpoints, and API routes
- [x] Lint Firestore security rules (`eslint.config.js`)
- [x] Provide commit & branch sync automation scripts (`scripts/git_push_milestones.sh`, `scripts/git_sync_changes.sh`)
- [x] Configure Docker, Docker Compose, and GitHub Actions CI/CD pipeline (`Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`)

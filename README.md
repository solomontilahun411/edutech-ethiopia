# EduTech Ethiopia

A bilingual (Amharic and English, extensible to Afaan Oromo and Tigrinya), role-based AI education platform built for Ethiopian universities, colleges, teachers, and students.

## Capabilities Implemented
- **Authentication & Role-Based Access Control (RBAC)**: Google Sign-In via Firebase Auth with server-enforced Firestore Security Rules across Student, Teacher, Administrator, and Super Administrator roles.
- **Ethiopian University, Department & Course Registry**: Full institutional hierarchy with bilingual English & Amharic (`አማርኛ`) support, course filtering, student enrollment, and Admin/Super Admin management portals.
- **Server-Side Multi-Agent AI Orchestrator (`/api/ai/tutor`, `/api/ai/exam`)**: Powered by `@google/genai` (`gemini-4-hydrogen`) with course-scoped RAG retrieval, prompt-injection safeguards, rate limiting, and structured evaluation checks.
- **Architecture & Target Multi-Service Blueprints**: Full SRS (`docs/SRS.md`), System & Multi-Agent Architecture (`docs/ARCHITECTURE.md`), 23-table PostgreSQL + `pgvector` DDL (`docs/schema.sql`), and 9-phase roadmap (`TODO.md`).

## Running Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

### Testing & Verification
```bash
npx --yes tsx --test src/lib/academicRules.test.ts
npm run lint
npm run build
```

## Pushing Incremental Changes & Phase Branches to GitHub
After exporting updates from AI Studio (which omits `.git` and `.env`), run the incremental sync script to safely re-attach your remote Git history and push ONLY the changed files onto a branch:
```bash
chmod +x scripts/git_sync_changes.sh
./scripts/git_sync_changes.sh phase-1-audit-campus-media "feat: add 20 campus photos, PDF upload, and Phase 1 audit"
```

For fresh initial repository setup only:
```bash
chmod +x scripts/git_push_milestones.sh
./scripts/git_push_milestones.sh https://github.com/solomontilahun411/edutech-ethiopia.git
```

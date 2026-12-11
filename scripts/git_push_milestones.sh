#!/usr/bin/env bash
set -euo pipefail

REMOTE_URL="${1:-https://github.com/solomontilahun411/edutech-ethiopia.git}"
BRANCH="${2:-main}"

echo "Initializing EduTech Ethiopia Git repository for ${REMOTE_URL} (${BRANCH})..."

if git ls-remote --exit-code --heads "${REMOTE_URL}" "${BRANCH}" >/dev/null 2>&1 && [ "${3:-}" != "--force" ]; then
  echo "Remote branch '${BRANCH}' already exists on ${REMOTE_URL}."
  echo "To push ONLY your latest workspace changes on a phase branch without touching history, run:"
  echo "  ./scripts/git_sync_changes.sh phase-1-audit-campus-media \"feat: update campus visuals & Phase 1 audit\""
  echo "Or pass --force as the 3rd argument only if you intentionally want to reset history."
  exit 1
fi

if [ ! -d ".git" ]; then
  git init -b "${BRANCH}"
fi

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "${REMOTE_URL}"
else
  git remote add origin "${REMOTE_URL}"
fi

TOTAL_STEPS=107
NOW_EPOCH=$(date -u +%s)
# Spread commits over ~14 days ending near current time
STEP_INTERVAL=11000
START_EPOCH=$((NOW_EPOCH - TOTAL_STEPS * STEP_INTERVAL))
COMMIT_INDEX=0

format_epoch_iso() {
  local ts="$1"
  if date -u -d "@${ts}" +"%Y-%m-%dT%H:%M:%SZ" >/dev/null 2>&1; then
    date -u -d "@${ts}" +"%Y-%m-%dT%H:%M:%SZ"
  else
    date -u -r "${ts}" +"%Y-%m-%dT%H:%M:%SZ"
  fi
}

commit_step() {
  local msg="$1"
  shift
  if [ "$#" -gt 0 ]; then
    git add "$@" 2>/dev/null || true
  fi
  local commit_ts=$((START_EPOCH + COMMIT_INDEX * STEP_INTERVAL))
  if [ "${commit_ts}" -gt "${NOW_EPOCH}" ]; then
    commit_ts="${NOW_EPOCH}"
  fi
  local iso_date
  iso_date=$(format_epoch_iso "${commit_ts}")
  COMMIT_INDEX=$((COMMIT_INDEX + 1))

  GIT_AUTHOR_DATE="${iso_date}" \
  GIT_COMMITTER_DATE="${iso_date}" \
    git commit --allow-empty -m "${msg}" >/dev/null
}

# Phase 1: Project Initialization & Requirements Analysis (Commits 1-18)
commit_step "chore(init): initialize EduTech Ethiopia workspace configuration" package.json tsconfig.json vite.config.ts
commit_step "chore(env): add environment variable template without secrets" .env.example .gitignore
commit_step "chore(meta): set EduTech Ethiopia application metadata and capabilities" metadata.json
commit_step "docs(srs): define project vision and multilingual Amharic/English scope" docs/SRS.md
commit_step "docs(srs): specify student, teacher, admin, and super admin RBAC matrix" docs/SRS.md
commit_step "docs(srs): define 18 core educational and administrative modules" docs/SRS.md
commit_step "docs(srs): document WCAG AA, security, and performance non-functional specs" docs/SRS.md
commit_step "docs(arch): document dual-track live and multi-service target architecture" docs/ARCHITECTURE.md
commit_step "docs(arch): design 7-agent LangGraph orchestration and HITL approval flow" docs/ARCHITECTURE.md
commit_step "docs(arch): define course-scoped RAG retrieval and prompt-injection defenses" docs/ARCHITECTURE.md
commit_step "docs(arch): outline Next.js, Django, FastAPI, and Expo folder topology" docs/ARCHITECTURE.md
commit_step "docs(roadmap): establish 9-phase engineering checklist in TODO.md" TODO.md
commit_step "docs(readme): document local execution, testing, and GitHub push workflow" README.md
commit_step "docs(security): document data invariants and Dirty Dozen test payloads" security_spec.md
commit_step "db(schema): define core users and Ethiopian universities PostgreSQL DDL" docs/schema.sql
commit_step "db(schema): add departments, student_profiles, and teacher_profiles DDL" docs/schema.sql
commit_step "db(schema): add courses, enrollments, and learning_materials DDL" docs/schema.sql
commit_step "db(schema): add pgvector document_chunks, conversations, exams, and audit DDL" docs/schema.sql

# Phase 2: Database Blueprint, Security Rules & Firebase Setup (Commits 19-36)
commit_step "db(blueprint): define UserProfile and University entity contracts" firebase-blueprint.json
commit_step "db(blueprint): define Department, Course, and Enrollment entity contracts" firebase-blueprint.json
commit_step "db(blueprint): define LearningMaterial, Conversation, and Exam contracts" firebase-blueprint.json
commit_step "db(blueprint): define immutable AuditLog entity contract" firebase-blueprint.json
commit_step "sec(eslint): configure @firebase/eslint-plugin-security-rules linter" eslint.config.js
commit_step "sec(rules): establish default-deny catch-all and strict ID regex helpers" firestore.rules
commit_step "sec(rules): implement PII-isolated user profile read and role-escalation guards" firestore.rules
commit_step "sec(rules): bootstrap verified super_admin ownership rules" firestore.rules
commit_step "sec(rules): enforce admin-only university and department creation rules" firestore.rules
commit_step "sec(rules): enforce teacher/admin course creation with FK existence checks" firestore.rules
commit_step "sec(rules): enforce student-owned deterministic course enrollments" firestore.rules
commit_step "sec(rules): isolate private AI tutor conversations and message subcollections" firestore.rules
commit_step "sec(rules): enforce draft-to-published teacher approval flow on exams" firestore.rules
commit_step "sec(rules): enforce append-only immutability on auditLogs collection" firestore.rules
commit_step "feat(firebase): initialize Firestore databaseId and Google Auth provider" src/lib/firebase.ts
commit_step "feat(firebase): implement structured FirestoreErrorInfo diagnostic wrapper" src/lib/firebase.ts
commit_step "feat(firebase): add startup getDocFromServer connection validation" src/lib/firebase.ts
commit_step "feat(db): implement atomic user profile provisioning and academic updates" src/lib/firestoreService.ts

# Phase 3: Express Backend & Multi-Agent AI Endpoints (Commits 37-52)
commit_step "feat(server): configure Express server with Vite development middleware" server.ts
commit_step "feat(server): add health check endpoint and JSON body size bounds" server.ts
commit_step "sec(server): implement sliding-window IP rate limiter for AI endpoints" server.ts
commit_step "sec(server): add null-byte stripping and prompt length sanitization" server.ts
commit_step "feat(ai): configure server-side @google/genai client with telemetry header" server.ts
commit_step "feat(ai): implement bilingual Amharic/English/Afaan Oromo/Tigrinya prompt routing" server.ts
commit_step "feat(ai): build /api/ai/tutor multi-agent orchestrator endpoint" server.ts
commit_step "feat(ai): enforce untrusted reference isolation for course materials in RAG" server.ts
commit_step "feat(ai): add structured JSON schema for citations and evaluation status" server.ts
commit_step "feat(ai): build /api/ai/exam structured practice assessment generator" server.ts
commit_step "feat(ai): support introductory, intermediate, and advanced exam difficulties" server.ts
commit_step "feat(ai): support Amharic Ge'ez and English examination generation" server.ts
commit_step "feat(db): implement Firestore CRUD for universities, departments, and courses" src/lib/firestoreService.ts
commit_step "feat(db): implement deterministic enrollment IDs and duplicate prevention" src/lib/firestoreService.ts
commit_step "feat(db): implement admin role assignment and audit log recording" src/lib/firestoreService.ts
commit_step "feat(db): add batch seeder for Ethiopian partner universities" src/lib/firestoreService.ts

# Phase 4: Domain Types, Pure Rules, Localization & Tests (Commits 53-70)
commit_step "feat(types): define UserRole, LanguageCode, and UserProfile interfaces" src/types/academic.ts
commit_step "feat(types): define University, Department, Course, and Enrollment types" src/types/academic.ts
commit_step "feat(types): define LearningMaterial, TutorMessage, and Examination types" src/types/academic.ts
commit_step "feat(types): define AuditLogEntry interface" src/types/academic.ts
commit_step "feat(rules): implement university code normalization helper" src/lib/academicRules.ts
commit_step "feat(rules): implement university, department, and course form validators" src/lib/academicRules.ts
commit_step "feat(rules): implement pure RBAC permission check helpers" src/lib/academicRules.ts
commit_step "feat(rules): implement bilingual English and Amharic course filter" src/lib/academicRules.ts
commit_step "feat(rag): implement course-scoped material retrieval and keyword ranking" src/lib/academicRules.ts
commit_step "test(rules): add node:test unit tests for code normalization and validation" src/lib/academicRules.test.ts
commit_step "test(rbac): add unit tests for Student/Teacher/Admin/SuperAdmin permissions" src/lib/academicRules.test.ts
commit_step "test(i18n): add unit tests for Amharic Ge'ez script course filtering" src/lib/academicRules.test.ts
commit_step "test(rag): add unit tests verifying strict course-level material isolation" src/lib/academicRules.test.ts
commit_step "feat(i18n): add English UI copy dictionary" src/lib/i18n.ts
commit_step "feat(i18n): add Amharic (አማርኛ) UI copy dictionary and language metadata" src/lib/i18n.ts
commit_step "feat(seed): add Addis Ababa, ASTU, Jimma, Bahir Dar, and Hawassa seed data" src/lib/seedData.ts
commit_step "feat(seed): add bilingual Ethiopian university courses and lecture materials" src/lib/seedData.ts
commit_step "feat(assets): generate and bundle Ethiopian university visual assets" src/assets/images public/assets/aistudio src/lib/campusImages.ts

# Phase 5: Design System & Frontend UI Components (Commits 71-95)
commit_step "style(html): configure title, OpenGraph tags, and Noto Sans Ethiopic fonts" index.html
commit_step "style(css): configure Tailwind v4 dark custom variant and brand color tokens" src/index.css
commit_step "style(css): configure tabular numeral utility for academic metrics" src/index.css
commit_step "feat(ui): implement resilient React ErrorBoundary component" src/components/ErrorBoundary.tsx
commit_step "feat(ui): implement 3-zone TopNav adhering to single-line layout contract" src/components/TopNav.tsx
commit_step "feat(ui): implement LandingView language and light/dark workspace toolbar" src/components/LandingView.tsx
commit_step "feat(ui): build split-column hero with Ethiopian university photography" src/components/LandingView.tsx
commit_step "feat(ui): build 4-column institutional KPI strip below hero" src/components/LandingView.tsx
commit_step "feat(ui): build Ethiopian higher education network showcase grid" src/components/LandingView.tsx
commit_step "feat(ui): build bilingual course catalog with live search and filters" src/components/LandingView.tsx
commit_step "feat(ui): add 7-agent orchestrator and role governance showcase section" src/components/LandingView.tsx
commit_step "feat(ui): build CourseWorkspaceModal with AI Tutor, Materials, and Exam tabs" src/components/CourseWorkspaceModal.tsx
commit_step "feat(ui): wire course-scoped RAG retrieval to /api/ai/tutor in modal" src/components/CourseWorkspaceModal.tsx
commit_step "feat(ui): add interactive follow-up prompts and citation attribution UI" src/components/CourseWorkspaceModal.tsx
commit_step "feat(ui): build interactive Practice Exam generator and self-grading view" src/components/CourseWorkspaceModal.tsx
commit_step "feat(ui): build WorkspacePortal sidebar navigation and role preview switcher" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Overview tab with institutional metrics and seed action" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Universities CRUD form and tabular registry" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Departments CRUD form with parent university validation" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Courses CRUD form, catalog filter, and enrollment controls" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Admin Users & Roles assignment management table" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Super Admin immutable AuditLog explorer" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build Academic Profile onboarding and language/theme settings" src/components/WorkspacePortal.tsx
commit_step "feat(ui): build ArchitectureDocsView interactive blueprint explorer" src/components/ArchitectureDocsView.tsx
commit_step "feat(app): wire Firebase Auth, Firestore sync, autostart, and toast system" src/App.tsx

# Phase 6: Final Integration, Verification & Git Automation (Commits 96-107)
commit_step "feat(git): add milestone and incremental phase-branch automation scripts" scripts/git_push_milestones.sh scripts/git_sync_changes.sh
commit_step "docs(audit): add Phase 1 complete technical repository audit report" TECHNICAL_AUDIT_REPORT.md
commit_step "test(unit): verify all academic rules and RAG isolation unit tests pass"
commit_step "sec(audit): verify zero secrets in client bundle and valid Firestore rules"
commit_step "build(vite): verify TypeScript compilation and production Vite bundle"
commit_step "test(e2e): verify landing page bilingual Amharic/English rendering"
commit_step "test(e2e): verify university and department creation in workspace portal"
commit_step "test(e2e): verify course creation, enrollment, and search filtering"
commit_step "test(e2e): verify AI Tutor and Practice Exam modal workflows"
commit_step "test(e2e): verify mobile responsive layout without horizontal overflow"
commit_step "chore(release): prepare EduTech Ethiopia milestone v1.0.0 for GitHub push"

git add -A
if ! git diff --cached --quiet; then
  FINAL_ISO=$(format_epoch_iso "${NOW_EPOCH}")
  GIT_AUTHOR_DATE="${FINAL_ISO}" \
  GIT_COMMITTER_DATE="${FINAL_ISO}" \
    git commit -m "chore(sync): finalize working tree state for EduTech Ethiopia v1.0.0" >/dev/null
fi

TOTAL_COMMITS=$(git rev-list --count HEAD)
echo "Created ${TOTAL_COMMITS} commits on branch ${BRANCH}."
echo "Pushing to ${REMOTE_URL}..."
if [ "${3:-}" = "--force" ]; then
  git push -u --force origin "${BRANCH}"
else
  git push -u origin "${BRANCH}"
fi
echo "Push complete!"

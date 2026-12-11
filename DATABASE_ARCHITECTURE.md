# EduTech Ethiopia — Phase 3 Database Architecture

**Branch:** `phase-3-database`  
**Auth Provider:** Firebase Authentication (`signInWithPopup` + verified Google ID tokens)  
**Runtime Persistence Engine:** Cloud Firestore (`ai-studio-e49497cb-f67e-43db-9152-cf89238f6153`) with Eight-Pillar hardened `firestore.rules`  
**Portable Relational + Vector DDL:** PostgreSQL 16 + `pgvector` (`docs/schema.sql`)

---

## 1. Unified Data Model & Multi-Tenant Isolation

Every tenant-scoped collection carries explicit `universityId` and/or `courseId` keys so security boundaries are enforced directly in database rules and backend query checks rather than trusting client filters.

| Domain Entity | Firestore Collection / Path | PostgreSQL Table (`docs/schema.sql`) | Primary / Deterministic Key | Tenant & Access Scope |
|---|---|---|---|---|
| **User Profile** | `/users/{uid}` | `users` (`student_profiles`, `teacher_profiles`) | Firebase `uid` | Owner read/edit profile; same-university Admin; Super Admin |
| **University** | `/universities/{universityId}` | `universities` | `univ_<code>` | Authenticated read; Super Admin create/delete; own-univ Admin update |
| **Department** | `/departments/{departmentId}` | `departments` (`college`, `college_am`) | `dept_<code>_<ts>` | Authenticated read; own-univ Admin create/update/delete |
| **Course** | `/courses/{courseId}` | `courses` | `course_<code>_<ts>` | Authenticated read; own-univ Teacher/Admin manage |
| **Enrollment** | `/enrollments/{enrollmentId}` | `enrollments` | `${studentUid}_${courseId}` | Student own; own-univ Teacher/Admin read |
| **Learning Material** | `/materials/{materialId}` | `learning_materials`, `documents` | `mat_<ts>_<rand>` | Enrolled student or own-univ Teacher/Admin |
| **Material Chunk** | `/materialChunks/{chunkId}` | `document_chunks` (`VECTOR(768)` + HNSW) | `${materialId}_chunk_${index}` | Enrolled student or own-univ Teacher/Admin; strictly `courseId`-isolated |
| **Conversation** | `/conversations/{conversationId}` | `conversations` | `conv_<uid>_<courseId>_<ts>` | Strictly owner (`userUid == request.auth.uid`) |
| **Message** | `/conversations/{conversationId}/messages/{messageId}` | `messages`, `ai_interactions` | `msg_<ts>_<rand>` | Parent conversation owner via `get()` Master Gate |
| **Examination** | `/exams/{examId}` | `examinations`, `questions`, `answers` | `exam_<ts>_<rand>` | Own-univ Teacher/Admin (draft/approved/published); enrolled student (published only) |
| **Assignment** | `/assignments/{assignmentId}` | `assignments` | `assign_<ts>_<rand>` | Own-univ Teacher/Admin manage; enrolled student read published |
| **Submission** | `/submissions/{submissionId}` | `submissions` | `${assignmentId}_${studentUid}` | Student submit/edit content before grading; Teacher/Admin grade `score`/`feedback` |
| **Learning Progress** | `/learningProgress/{progressId}` | `learning_progress`, `recommendations` | `${studentUid}_${courseId}` | Student owner + own-univ Teacher/Admin |
| **Notification** | `/notifications/{notificationId}` | `notifications` | `notif_<ts>_<rand>` | Strictly recipient (`recipientUid == request.auth.uid`) read & mark-read |
| **AI Usage Telemetry** | `/aiUsage/{usageId}` | `ai_usage` | `usage_<ts>_<rand>` | Append-only per user; readable by user, own-univ Admin, Super Admin |
| **Audit Log** | `/auditLogs/{logId}` | `audit_logs` | `log_<ts>_<rand>` | Append-only immutable trail (`Super Admin` read) |

---

## 2. Schema Drift Resolutions Completed

1. **`departments.college` & `departments.college_am`:** Added to `docs/schema.sql` to match the 7 Ethiopian colleges defined in `ETHIOPIAN_COLLEGES` (`src/lib/academicRules.ts`) and `firebase-blueprint.json`.
2. **`learning_materials.university_id`, `document_chunks.university_id`, `examinations.university_id`, `conversations.university_id`:** Synchronized across SQL DDL, TypeScript interfaces, Firestore rules, and `firebase-blueprint.json`.
3. **`evaluation_status` Enum Alignment:** Aligned `ai_interactions.evaluator_status`, `messages.evaluation_status`, `firebase-blueprint.json`, `firestore.rules`, and Express API output on `['verified', 'revised', 'needs_review', 'pending_review']`.
4. **Vector & Multi-Tenant Indexing (`docs/schema.sql`):** Added `idx_chunks_embedding_hnsw` (`HNSW` cosine distance index on `VECTOR(768)`) plus composite `(university_id, ...)` indexes on `users`, `courses`, `learning_materials`, `document_chunks`, `assignments`, `submissions`, `notifications`, and `ai_usage`.

---

## 3. Course-Isolated RAG Chunking Pipeline

- Pure deterministic chunker (`src/lib/chunking.ts`) splits uploaded lecture notes (`<= 15,000` chars) into page-numbered ~900-character segments with overlap (`120` chars) and bilingual keyword extraction (English + Ge'ez Amharic tokens).
- On material creation (`createMaterialRecord`), chunks are persisted atomically to `/materialChunks/{materialId}_chunk_{idx}` and ranked cleanly within `courseId` boundaries (`rankMaterialChunks`), preventing any cross-course or cross-university retrieval leakage.

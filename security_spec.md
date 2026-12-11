# EduTech Ethiopia — Firestore & API Security Specification (Phase 2 & 3)

## 1. Data & Tenant Invariants
1. **No Self-Assigned Privilege Escalation**: A non-bootstrapped user creating `/users/{uid}` may only set `role: "student"` and `status: "active"`. Only a Super Admin or same-university Admin may update roles (`admin` cannot touch `super_admin` or promote across universities).
2. **University-Level Tenant Isolation**:
   - University Admins may only read/list/modify `/users` belonging to their own `universityId`, their own `/universities/{universityId}`, and `/departments`, `/courses`, `/materials`, `/materialChunks`, `/enrollments`, `/assignments`, `/submissions`, and `/exams` belonging to their own `universityId`.
   - Teachers may only create/modify `/courses`, `/materials`, `/materialChunks`, `/assignments`, and `/exams`, or grade `/submissions`, scoped to their own `universityId`.
   - Super Admins hold full cross-university platform governance.
3. **Course-Scoped Material, Chunk & Exam Access**: Students may read `/materials/{id}`, `/materialChunks/{id}`, `/assignments/{id}`, and published `/exams/{id}` only when actively enrolled in `courseId` (`/enrollments/${uid}_${courseId}` with `status == 'active'`).
4. **Deterministic Composite Ownership Keys**:
   - Students can only create `/enrollments/${uid}_${courseId}` where `studentUid == request.auth.uid` and `universityId` matches the referenced course.
   - Students can only create `/submissions/${assignmentId}_${uid}` for published assignments in courses they are actively enrolled in, and cannot modify `score`, `feedback`, or `gradedByUid`.
   - Students can only update `/learningProgress/${uid}_${courseId}` for courses they are enrolled in.
5. **Conversation & Notification Isolation**:
   - Only the conversation owner (`userUid == request.auth.uid`) can read or append messages in `/conversations/{conversationId}`.
   - Only the recipient (`recipientUid == request.auth.uid`) can read or mark `/notifications/{notificationId}` as read.
6. **Non-Repudiable Immutable Audit Trail**: `/auditLogs/{logId}` enforces `actorUid == request.auth.uid`, `actorRole == currentUserRole()`, and `actorEmail == request.auth.token.email`, and blocks updates/deletes across all client roles.
7. **Authenticated Server Endpoints**: All `/api/ai/*` and `/api/materials/extract` routes verify a Firebase ID token (`email_verified == true`), active user status, RBAC role, and server-side course/enrollment authorization without trusting client-injected RAG text.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED / HTTP 401/403)
1. Unauthenticated read on `/users/{uid}` or unauthenticated `POST /api/ai/tutor` -> DENIED / 401.
2. Student A reading Student B's `/users/{studentB}`, `/submissions/{id}`, or `/notifications/{id}` -> DENIED.
3. Student self-registering `/users/{uid}` with `role: "super_admin"` -> DENIED.
4. Student updating own `/users/{uid}` with `affectedKeys: ["role"]` -> DENIED.
5. Student injecting shadow field `isVerified: true` into `/users/{uid}` or `score: 100` into `/submissions/{id}` -> DENIED.
6. Admin spoofing email without `email_verified == true` -> DENIED.
7. University A Admin/Teacher reading/listing/updating users, materials, chunks, or assignments of University B -> DENIED.
8. Unenrolled Student reading `/materials/{id}`, `/materialChunks/{id}`, or `/assignments/{id}` -> DENIED.
9. Student creating `/auditLogs/{id}` claiming `actorRole: "super_admin"` -> DENIED.
10. Admin creating `/departments/{id}` with nonexistent `universityId` or Teacher creating `/courses/{id}` linked to another university's department -> DENIED.
11. Student calling `POST /api/materials/extract` or creating `/assignments/{id}` -> 403 / DENIED.
12. Any client attempting `update` or `delete` on `/auditLogs/{logId}` or `/aiUsage/{usageId}` -> DENIED.

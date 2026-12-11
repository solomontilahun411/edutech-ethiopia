# EduTech Ethiopia — Firestore & API Security Specification (Phase 2 Hardening)

## 1. Data & Tenant Invariants
1. **No Self-Assigned Privilege Escalation**: A non-bootstrapped user creating `/users/{uid}` may only set `role: "student"` and `status: "active"`. Only a Super Admin or same-university Admin may update roles (`admin` cannot touch `super_admin` or promote across universities).
2. **University-Level Tenant Isolation**:
   - University Admins may only read/list/modify `/users` belonging to their own `universityId`, their own `/universities/{universityId}`, and `/departments`, `/courses`, `/materials`, `/enrollments`, and `/exams` belonging to their own `universityId`.
   - Teachers may only create/modify `/courses`, `/materials`, and `/exams`, or view `/enrollments`, scoped to their own `universityId`.
   - Super Admins hold full cross-university platform governance.
3. **Course-Scoped Material & Exam Access**: Students may read `/materials/{id}` and published `/exams/{id}` only when actively enrolled in `courseId` (`/enrollments/${uid}_${courseId}` with `status == 'active'`).
4. **Deterministic Enrollment Ownership**: Students can only create `/enrollments/${uid}_${courseId}` where `studentUid == request.auth.uid` and `universityId` matches the referenced course.
5. **Conversation Isolation**: Only the conversation owner (`userUid == request.auth.uid`) can read or append messages in `/conversations/{conversationId}`.
6. **Non-Repudiable Immutable Audit Trail**: `/auditLogs/{logId}` enforces `actorUid == request.auth.uid`, `actorRole == currentUserRole()`, and `actorEmail == request.auth.token.email`, and blocks updates/deletes across all client roles.
7. **Authenticated Server Endpoints**: All `/api/ai/*` and `/api/materials/extract` routes verify a Firebase ID token (`email_verified == true`), active user status, RBAC role, and server-side course/enrollment authorization without trusting client-injected RAG text.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED / HTTP 401/403)
1. Unauthenticated read on `/users/{uid}` or unauthenticated `POST /api/ai/tutor` -> DENIED / 401.
2. Student A reading Student B's `/users/{studentB}` -> DENIED.
3. Student self-registering `/users/{uid}` with `role: "super_admin"` -> DENIED.
4. Student updating own `/users/{uid}` with `affectedKeys: ["role"]` -> DENIED.
5. Student injecting shadow field `isVerified: true` into `/users/{uid}` -> DENIED.
6. Admin spoofing email without `email_verified == true` -> DENIED.
7. University A Admin reading/listing/updating users or courses of University B -> DENIED.
8. Unenrolled Student reading `/materials/{id}` for a course they are not enrolled in -> DENIED.
9. Student creating `/auditLogs/{id}` claiming `actorRole: "super_admin"` -> DENIED.
10. Admin creating `/departments/{id}` with nonexistent `universityId` or Teacher creating `/courses/{id}` linked to another university's department -> DENIED.
11. Student calling `POST /api/materials/extract` -> 403 Forbidden.
12. Any client attempting `update` or `delete` on `/auditLogs/{logId}` -> DENIED.

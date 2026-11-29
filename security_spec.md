# EduTech Ethiopia — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **No Self-Assigned Privilege Escalation**: A non-bootstrapped user creating `/users/{uid}` may only set `role: "student"`. Only an Admin or Super Admin may promote a user to `"teacher"`, `"admin"`, or `"super_admin"`.
2. **PII Isolation**: User profile documents (`/users/{uid}`) contain email addresses and academic metadata; reads are strictly restricted to the owning user (`request.auth.uid == uid`), an Admin, or a Super Admin.
3. **Referential Integrity**: Every `/departments/{id}` write requires `exists(/databases/$(database)/documents/universities/$(incoming().universityId))`. Every `/courses/{id}` write requires an existing university and department.
4. **Enrollment Ownership**: Students can only create or list their own `/enrollments/{id}` where `studentUid == request.auth.uid`.
5. **Conversation Isolation**: Only the conversation owner (`userUid == request.auth.uid`) can read or append messages in `/conversations/{conversationId}`.
6. **Immutable Audit Trail**: `/auditLogs/{logId}` may never be updated or deleted by any client role.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read on `/users/{uid}` -> DENIED.
2. Student A reading Student B's `/users/{studentB}` -> DENIED.
3. Student self-registering `/users/{uid}` with `role: "super_admin"` -> DENIED.
4. Student updating own `/users/{uid}` with `affectedKeys: ["role"]` -> DENIED.
5. Student injecting shadow field `isVerified: true` into `/users/{uid}` -> DENIED.
6. Admin spoofing email without `email_verified == true` -> DENIED.
7. Non-admin creating `/universities/{id}` -> DENIED.
8. Admin creating `/departments/{id}` with nonexistent `universityId` -> DENIED.
9. Student creating `/courses/{id}` with >2000 char injection or unauthorized role -> DENIED.
10. Student A reading or listing Student B's `/enrollments` -> DENIED.
11. Student A reading Student B's `/conversations/{convId}/messages/{msgId}` -> DENIED.
12. Any client attempting `update` or `delete` on `/auditLogs/{logId}` -> DENIED.

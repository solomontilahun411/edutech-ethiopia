# Software Requirements Specification (SRS) — EduTech Ethiopia

## 1. Purpose & Vision
EduTech Ethiopia is a scalable, multilingual, AI-powered higher education platform designed for Ethiopian universities, technical colleges, faculty, and students. It supports **English** and **Amharic (`አማርኛ`)** out of the box, with extensible localization architecture for **Afaan Oromo** and **Tigrinya**.

## 2. User Roles & Permissions
1. **Student**: Self-registers, selects university and department, enrolls in courses, accesses approved course materials, chats with bilingual AI tutors, generates practice quizzes, and tracks academic progress.
2. **Teacher**: Creates and manages courses, uploads lecture materials, reviews student progress, uses the Teacher Assistant Agent for lesson planning, and approves AI-generated examinations before publication.
3. **Administrator**: Manages users, assigns Student/Teacher/Admin roles, administers university and department records, and reviews institutional analytics.
4. **Super Administrator**: Governs all institutions nationwide, manages platform configurations, monitors AI usage and token costs, manages administrators, and audits immutable security logs.

## 3. Core Functional Modules (18 Modules)
1. Authentication & Role Authorization
2. User Management & Academic Onboarding
3. University Management
4. Department Management
5. Course Management
6. Student Dashboard
7. Teacher Dashboard
8. Learning Materials Library
9. Bilingual AI Tutor Interface
10. Document Management & Chunking
11. AI Examination & Quiz Engine
12. Assignment & Submission Management
13. Learning Analytics
14. Personalized Recommendation Engine
15. Notifications
16. AI Usage & Cost Ledger
17. Administration Dashboard
18. Immutable Audit Logs

## 4. Non-Functional Requirements
- **Security**: Server-only AI API keys, cryptographic token verification, parameterized queries, strict RBAC, course-scoped RAG retrieval, rate limiting (30 req/min on AI endpoints), and prompt-injection separation.
- **Accessibility & Performance**: WCAG AA contrast, responsive mobile-first layouts (`>= 44px` touch targets), Ge'ez Unicode font support (`Noto Sans Ethiopic`), and sub-200ms UI interaction feedback.
- **Testability**: Deterministic pure-logic unit tests (`node:test`), security rule linting, and end-to-end browser verification.

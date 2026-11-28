# System Architecture & Multi-Agent Blueprint — EduTech Ethiopia

## 1. Dual-Track Runtime & Production Target Architecture

```
Web Client (React + Tailwind v4 + Firebase Auth) ──┐
Mobile Target (React Native + Expo) ───────────────┼─▶ API Gateway (Express / Django + FastAPI)
                                                   │     ├─ Auth & RBAC Guard
                                                   │     ├─ Rate Limiter & Input Sanitizer
                                                   │     └─ Multi-Agent AI Orchestrator
                                                   ▼
                                         Persistence & AI Layer
                                         ├─ Live: Cloud Firestore + @google/genai
                                         └─ Target: PostgreSQL + pgvector + Redis + Celery + LangGraph
```

## 2. Multi-Agent Orchestration Flow (7 Specialized Agents)

1. **AI Tutor Agent**: Step-by-step academic tutoring in English and Amharic.
2. **Document Understanding Agent**: Grounded Q&A and summaries with page/title citations.
3. **Examination Generator Agent**: Structured MCQ, True/False, and short-answer generation.
4. **Learning Recommendation Agent**: Curriculum gap analysis and personalized study plans.
5. **Research Assistant Agent**: Evidence synthesis distinguishing verified claims from unsupported statements.
6. **Teacher Assistant Agent**: Lesson plans, rubrics, and cohort insights.
7. **AI Evaluation Agent**: Factuality, grounding, and human-in-the-loop approval checks.

## 3. Target Multi-Service Repository Structure

```
edutech-ethiopia/
├── apps/
│   ├── web/                  # Next.js / React + Tailwind + TypeScript frontend
│   └── mobile/               # React Native + Expo Android app
├── services/
│   ├── core-api/             # Django + Django REST Framework (Auth, Universities, Courses, RBAC)
│   └── ai-orchestrator/      # FastAPI + LangGraph + CrewAI + RAG pipeline + Celery workers
├── docs/
│   ├── SRS.md                # Software Requirements Specification
│   ├── ARCHITECTURE.md       # System, ER, and Multi-Agent blueprints
│   └── schema.sql            # 23-table PostgreSQL + pgvector DDL
├── scripts/
│   └── git_push_milestones.sh
├── firebase-blueprint.json
├── firestore.rules
└── server.ts                 # Live Express + Vite + Gemini API server
```

## 4. Technical Risks & Mitigations
- **Amharic (`Ge'ez`) Tokenization**: Mitigated with Unicode normalization and hybrid keyword + semantic retrieval.
- **Cross-Course Data Leakage in RAG**: Mitigated by filtering documents strictly by `course_id` and enrollment permissions prior to ranking.
- **Prompt Injection**: Mitigated by isolating reference materials in non-instructional context blocks and passing outputs through the Evaluation Agent.

import React, { useState } from 'react';
import { ArrowLeft, GitBranch, Layers, Shield, Terminal } from 'lucide-react';
import type { LanguageCode } from '../types/academic';
import { EduTechLogoMark } from './EduTechLogo';

interface ArchitectureDocsViewProps {
  language: LanguageCode;
  onBack: () => void;
}

export const ArchitectureDocsView: React.FC<ArchitectureDocsViewProps> = ({ language, onBack }) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 py-10 px-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] hover:underline mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{language === 'am' ? 'ወደ መነሻ ተመለስ' : 'Back to Platform'}</span>
            </button>
            <div className="flex items-center gap-3">
              <EduTechLogoMark className="w-9 h-9 shrink-0" />
              <h1 className="font-display text-3xl font-bold text-[#0F2D52] dark:text-white">
                EduTech Ethiopia — System Architecture & Blueprint Suite
              </h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Production engineering specifications, 23-entity database model, 7-agent orchestrator, and 100+ commit GitHub workflow.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#0D9488]">
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>Dual-Track Delivery Architecture</span>
            </div>
            <h2 className="font-display text-xl font-semibold">Live Runtime + Multi-Service Production Blueprint</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              The live web application runs on React, Express, Cloud Firestore, Firebase Auth, and server-side Gemini AI endpoints. Complete engineering specifications for the full PostgreSQL, Django/FastAPI, LangGraph, Redis/Celery, and React Native Expo deployment live inside the repository <code className="font-mono-tabular text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">docs/</code> folder.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs pt-2">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold">docs/SRS.md</div>
                <div className="text-slate-500 mt-0.5">Functional & non-functional specs</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold">docs/ARCHITECTURE.md</div>
                <div className="text-slate-500 mt-0.5">System, ER & Multi-Agent diagrams</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold">docs/schema.sql</div>
                <div className="text-slate-500 mt-0.5">23-table PostgreSQL + pgvector DDL</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold">TODO.md</div>
                <div className="text-slate-500 mt-0.5">9-phase engineering checklist</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[240px]">
            {!imgFailed ? (
              <img
                src="/src/assets/images/bilingual_study_desk_1796924888992.jpg"
                alt="Academic textbooks and digital study tablet on an oak library table"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-slate-800 flex items-center justify-center text-white">
                <Shield className="w-10 h-10" />
              </div>
            )}
          </div>
        </div>

        {/* Multi-Agent Pipeline ASCII Blueprint */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <h2 className="font-display text-lg font-semibold mb-3">Multi-Agent & Course-Scoped RAG Pipeline</h2>
          <pre className="text-xs font-mono-tabular bg-slate-950 text-slate-100 p-5 rounded-xl overflow-x-auto leading-relaxed">
{`User Request (EN / አማ / OR / TI)
  └─▶ Auth & RBAC Guard ──▶ Prompt-Injection Filter ──▶ Intent Classifier
        └─▶ Agent Orchestrator (Shared State + Conversation Memory)
              ├─ Agent 1: AI Tutor (Bilingual step-by-step explanations)
              ├─ Agent 2: Document Understanding (PDF/DOCX/PPTX + page citations)
              ├─ Agent 3: Examination Generator (MCQ / T-F / Short Answer)
              ├─ Agent 4: Learning Recommendation (Knowledge gap study plans)
              ├─ Agent 5: Research Assistant (Evidence vs. unverified claims)
              └─ Agent 6: Teacher Assistant (Lesson plans & class insights)
        └─▶ Course-Scoped RAG Retrieval (course_id + enrollment ACL filter)
        └─▶ Agent 7: AI Evaluation Agent ──▶ Human Approval Gate ──▶ Persist & Audit`}
          </pre>
        </section>

        {/* GitHub 100+ Commit Automation Guide */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#0D9488]">
            <GitBranch className="w-4 h-4" aria-hidden="true" />
            <span>GitHub Milestone Automation (100+ Commits)</span>
          </div>
          <h2 className="font-display text-lg font-semibold">
            Push to solomontilahun411/edutech-ethiopia.git
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Download or export the project and run the included automation script from your authenticated workstation to initialize, create 105 structured milestone commits across all modules, and push cleanly to GitHub.
          </p>
          <div className="bg-slate-950 text-slate-100 rounded-xl p-4 text-xs font-mono-tabular flex items-start gap-3 overflow-x-auto">
            <Terminal className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
            <pre>{`chmod +x scripts/git_push_milestones.sh
./scripts/git_push_milestones.sh https://github.com/solomontilahun411/edutech-ethiopia.git`}</pre>
          </div>
        </section>
      </div>
    </main>
  );
};

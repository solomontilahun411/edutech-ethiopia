import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, FileText, Send, Sparkles, X } from 'lucide-react';
import type {
  Course,
  Department,
  ExamQuestion,
  LanguageCode,
  LearningMaterial,
  TutorMessage,
  University,
} from '../types/academic';
import { retrieveRelevantMaterials } from '../lib/academicRules';
import { getCopy } from '../lib/i18n';

interface CourseWorkspaceModalProps {
  course: Course;
  university?: University;
  department?: Department;
  materials: LearningMaterial[];
  language: LanguageCode;
  isEnrolled: boolean;
  onEnroll: (course: Course) => void;
  onClose: () => void;
}

export const CourseWorkspaceModal: React.FC<CourseWorkspaceModalProps> = ({
  course,
  university,
  department,
  materials,
  language,
  isEnrolled,
  onEnroll,
  onClose,
}) => {
  const t = getCopy(language);
  const [activeTab, setActiveTab] = useState<'tutor' | 'materials' | 'exam'>('tutor');
  const [agentMode, setAgentMode] = useState<'auto' | 'tutor' | 'document' | 'research' | 'teacher_assistant'>('auto');
  const [promptInput, setPromptInput] = useState('');
  const [lastTutorQuery, setLastTutorQuery] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      agentUsed: 'AI Tutor Agent',
      content:
        language === 'am'
          ? `እንኳን ወደ ${course.titleAm || course.title} በደህና መጡ። ከዚህ ኮርስ ቁሳቁሶች ጋር የተገናኘ ማንኛውንም ጥያቄ በአማርኛ ወይም በእንግሊዝኛ መጠየቅ ይችላሉ።`
          : `Welcome to ${course.code}: ${course.title}. Ask any question in English or Amharic—answers are grounded in this course's approved materials.`,
      citations: [],
      evaluationStatus: 'verified',
      followUpPrompts: [
        language === 'am' ? 'የዚህን ኮርስ ዋና ርዕሶች አብራራልኝ' : 'Explain the core foundational concepts of this course',
        language === 'am' ? 'በምሳሌ አስደግፈህ አሳየኝ' : 'Walk me through a practical university example',
      ],
    },
  ]);

  // Exam generator state
  const [examTopic, setExamTopic] = useState(course.title);
  const [examDifficulty, setExamDifficulty] = useState<'introductory' | 'intermediate' | 'advanced'>('intermediate');
  const [examLoading, setExamLoading] = useState(false);
  const [examError, setExamError] = useState<string | null>(null);
  const [examTitle, setExamTitle] = useState('');
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [showExamResults, setShowExamResults] = useState(false);

  const courseMaterials = useMemo(
    () => materials.filter((m) => m.courseId === course.id),
    [materials, course.id],
  );

  async function handleAskTutor(questionText?: string, isRetry = false) {
    const query = (questionText ?? promptInput).trim();
    if (!query || isSending) return;
    setTutorError(null);
    setLastTutorQuery(query);
    if (!isRetry) {
      setPromptInput('');
      const userMsg: TutorMessage = {
        id: `u_${Date.now()}`,
        sender: 'user',
        content: query,
      };
      setMessages((prev) => [...prev, userMsg]);
    }
    setIsSending(true);

    try {
      const relevant = retrieveRelevantMaterials({
        query,
        materials: courseMaterials,
        courseId: course.id,
        limit: 3,
      });
      const materialsContext = relevant
        .map((m) => `[${m.title} (${m.pageCount} pages)]\n${m.contentText}`)
        .join('\n\n');

      const res = await fetch('/api/ai/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          courseTitle: course.title,
          courseCode: course.code,
          universityName: university?.name || 'Ethiopian University',
          language,
          agentMode,
          materialsContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to get AI Tutor response.');
      }
      const assistantMsg: TutorMessage = {
        id: `a_${Date.now()}`,
        sender: 'assistant',
        agentUsed: data.agentUsed,
        content: data.answer,
        citations: data.citations || [],
        evaluationStatus: data.evaluationStatus,
        followUpPrompts: data.followUpPrompts || [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      setTutorError(err instanceof Error ? err.message : 'Unable to reach AI Tutor.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleGenerateExam() {
    if (examLoading) return;
    setExamError(null);
    setExamLoading(true);
    setShowExamResults(false);
    setSelectedAnswers({});

    try {
      const materialsContext = courseMaterials
        .slice(0, 3)
        .map((m) => `${m.title}: ${m.contentText}`)
        .join('\n\n');

      const res = await fetch('/api/ai/exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseTitle: course.title,
          courseCode: course.code,
          topic: examTopic,
          difficulty: examDifficulty,
          language: language === 'am' ? 'am' : 'en',
          count: 4,
          materialsContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate examination.');
      }
      setExamTitle(data.examTitle || `${course.code} Practice Assessment`);
      setQuestions(Array.isArray(data.questions) ? data.questions : []);
    } catch (err: unknown) {
      setExamError(err instanceof Error ? err.message : 'Unable to generate examination.');
    } finally {
      setExamLoading(false);
    }
  }

  const examScore = useMemo(() => {
    if (!showExamResults || questions.length === 0) return 0;
    return questions.filter((q) => selectedAnswers[q.id] === q.correctAnswer).length;
  }, [showExamResults, questions, selectedAnswers]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                {course.code}
              </span>
              <span> · {university?.name || 'Ethiopian University'}</span>
              {department && <span> · {department.name}</span>}
            </div>
            <h2
              id="course-modal-title"
              className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5"
            >
              {language === 'am' && course.titleAm ? course.titleAm : course.title}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isEnrolled && (
              <button
                type="button"
                onClick={() => onEnroll(course)}
                className="px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.enrollAction}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close course workspace"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('tutor')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'tutor'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? 'AI አስጠኚ' : 'AI Tutor'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('materials')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'materials'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? `የትምህርት ቁሳቁስ (${courseMaterials.length})` : `Course Materials (${courseMaterials.length})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('exam')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'exam'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? 'የልምምድ ፈተና' : 'Practice Exam'}
            </button>
          </div>

          {activeTab === 'tutor' && (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="tutor-agent-mode" className="text-slate-600 dark:text-slate-400">
                Agent:
              </label>
              <select
                id="tutor-agent-mode"
                value={agentMode}
                onChange={(e) => setAgentMode(e.target.value as typeof agentMode)}
                className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-xs"
              >
                <option value="auto">Auto Orchestrator</option>
                <option value="tutor">AI Tutor Agent</option>
                <option value="document">Document Understanding</option>
                <option value="research">Research Assistant</option>
                <option value="teacher_assistant">Teacher Assistant</option>
              </select>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'tutor' && (
            <div className="flex flex-col h-full gap-4">
              <div className="space-y-4">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-4 rounded-xl border ${
                      msg.sender === 'user'
                        ? 'bg-[#0F2D52] text-white border-[#0F2D52] ml-8'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 mr-4'
                    }`}
                  >
                    {msg.sender === 'assistant' && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#0D9488] font-medium mb-2">
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{msg.agentUsed || 'AI Tutor Agent'}</span>
                        {msg.evaluationStatus && (
                          <span className="text-slate-500 dark:text-slate-400">
                            · Evaluation: {msg.evaluationStatus}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-medium">Sources: </span>
                        {msg.citations.join(' · ')}
                      </div>
                    )}
                    {msg.followUpPrompts && msg.followUpPrompts.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {msg.followUpPrompts.map((fp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleAskTutor(fp)}
                            className="px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:border-[#0D9488] text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                          >
                            {fp}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {tutorError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                  <span>{tutorError}</span>
                  {lastTutorQuery && (
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => handleAskTutor(lastTutorQuery, true)}
                      className="px-2.5 py-1 rounded-md bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {language === 'am' ? 'እንደገና ሞክር' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskTutor();
                }}
                className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
              >
                <label htmlFor="tutor-prompt-input" className="sr-only">
                  {t.aiTutorPlaceholder}
                </label>
                <input
                  id="tutor-prompt-input"
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={t.aiTutorPlaceholder}
                  disabled={isSending}
                  className="flex-1 px-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
                <button
                  type="submit"
                  disabled={isSending || !promptInput.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>{isSending ? 'Thinking...' : t.sendPrompt}</span>
                </button>
              </form>
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="space-y-4">
              {courseMaterials.length === 0 ? (
                <div className="p-8 text-center border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
                  No lecture materials uploaded for this course yet.
                </div>
              ) : (
                courseMaterials.map((mat) => (
                  <div
                    key={mat.id}
                    className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#0D9488]">
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{mat.type.replace('_', ' ')}</span>
                      </span>
                      <span className="tabular-nums">{mat.pageCount} pages</span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {language === 'am' && mat.titleAm ? mat.titleAm : mat.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                      {mat.contentText}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'exam' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="sm:col-span-6">
                  <label htmlFor="exam-topic-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Topic Focus
                  </label>
                  <input
                    id="exam-topic-input"
                    type="text"
                    value={examTopic}
                    onChange={(e) => setExamTopic(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="exam-diff-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Difficulty
                  </label>
                  <select
                    id="exam-diff-select"
                    value={examDifficulty}
                    onChange={(e) => setExamDifficulty(e.target.value as typeof examDifficulty)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="introductory">Introductory</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </div>
                <div className="sm:col-span-3 flex items-end">
                  <button
                    type="button"
                    onClick={handleGenerateExam}
                    disabled={examLoading}
                    className="w-full px-4 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {examLoading ? 'Generating...' : t.generateExam}
                  </button>
                </div>
              </div>

              {examError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                  <span>{examError}</span>
                  <button
                    type="button"
                    disabled={examLoading}
                    onClick={handleGenerateExam}
                    className="px-2.5 py-1 rounded-md bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {language === 'am' ? 'እንደገና ሞክር' : 'Retry'}
                  </button>
                </div>
              )}

              {questions.length === 0 ? (
                <div className="p-10 text-center border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
                  <BookOpen className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                  Select a topic and click "{t.generateExam}" to create grounded practice questions.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-semibold">{examTitle}</h3>
                    {showExamResults && (
                      <span className="text-sm font-semibold text-[#0D9488] tabular-nums">
                        Score: {examScore} / {questions.length}
                      </span>
                    )}
                  </div>
                  {questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                    >
                      <p className="text-sm font-medium mb-3">
                        <span className="font-mono-tabular text-slate-500 mr-2">{idx + 1}.</span>
                        {q.prompt}
                      </p>
                      <div className="space-y-2">
                        {q.options.map((opt) => {
                          const selected = selectedAnswers[q.id] === opt;
                          const isCorrect = q.correctAnswer === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))
                              }
                              className={`w-full text-left px-3.5 py-2 text-sm rounded-lg border transition-colors cursor-pointer ${
                                showExamResults
                                  ? isCorrect
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-900 dark:text-emerald-200'
                                    : selected
                                      ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-900 dark:text-red-200'
                                      : 'border-slate-200 dark:border-slate-800'
                                  : selected
                                    ? 'bg-slate-100 dark:bg-slate-800 border-[#0F2D52] dark:border-[#0D9488]'
                                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {showExamResults && (
                        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
                          <span>{q.explanation}</span>
                        </div>
                      )}
                    </div>
                  ))}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowExamResults(true)}
                      className="px-5 py-2.5 text-sm font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer"
                    >
                      Check Answers
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

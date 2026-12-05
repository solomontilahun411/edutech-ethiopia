import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Loader2,
  RotateCcw,
  Sparkles,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { ExamQuestion, LanguageCode } from '../types/academic';
import {
  clearExamSessionDraft,
  computeDefaultDurationSeconds,
  enqueueOfflineExamAttempt,
  formatCountdownSeconds,
  gradeExamLocally,
  loadExamSessionDraft,
  normalizeQuestionType,
  saveExamSessionDraft,
  type GradedExamReport,
} from '../lib/examRunner';
import { getCurrentIdToken } from '../lib/firebase';
import { getCopy } from '../lib/i18n';

interface TimedExamRunnerProps {
  courseId: string;
  universityId: string;
  examId: string;
  examTitle: string;
  questions: ExamQuestion[];
  durationMinutes?: number;
  uid: string;
  language: LanguageCode;
  canUseAiEndpoints: boolean;
  isOnline: boolean;
  onExit: () => void;
  onExamGraded?: (report: GradedExamReport, syncedToCloud: boolean) => Promise<void> | void;
}

export const TimedExamRunner: React.FC<TimedExamRunnerProps> = ({
  courseId,
  universityId,
  examId,
  examTitle,
  questions,
  durationMinutes,
  uid,
  language,
  canUseAiEndpoints,
  isOnline,
  onExit,
  onExamGraded,
}) => {
  const t = getCopy(language);
  const initialDuration = useMemo(
    () => computeDefaultDurationSeconds(questions.length, durationMinutes),
    [questions.length, durationMinutes],
  );

  const restoredDraft = useMemo(() => loadExamSessionDraft(uid, examId), [uid, examId]);

  const [answers, setAnswers] = useState<Record<string, string>>(
    () => restoredDraft?.answers ?? {},
  );
  const [flaggedIds, setFlaggedIds] = useState<string[]>(
    () => restoredDraft?.flaggedIds ?? [],
  );
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    const idx = restoredDraft?.currentIndex ?? 0;
    return idx >= 0 && idx < questions.length ? idx : 0;
  });
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    restoredDraft && restoredDraft.remainingSeconds > 0
      ? restoredDraft.remainingSeconds
      : initialDuration,
  );
  const [startedAt] = useState<string>(
    () => restoredDraft?.startedAt ?? new Date().toISOString(),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [report, setReport] = useState<GradedExamReport | null>(null);
  const [queuedOfflineNotice, setQueuedOfflineNotice] = useState(false);

  const submittedRef = useRef(false);

  const handleSubmitExam = useCallback(async () => {
    if (isSubmitting || report || questions.length === 0) return;
    submittedRef.current = true;
    setIsSubmitting(true);

    const elapsedSeconds = Math.max(1, initialDuration - remainingSeconds);
    const gradeLang: 'en' | 'am' = language === 'am' ? 'am' : 'en';

    try {
      if (canUseAiEndpoints && isOnline) {
        const idToken = await getCurrentIdToken();
        if (idToken) {
          const res = await fetch('/api/ai/grade-exam', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              courseId,
              examId,
              examTitle,
              language: gradeLang,
              elapsedSeconds,
              questions,
              answers,
            }),
          });
          if (res.ok) {
            const serverReport = (await res.json()) as GradedExamReport;
            clearExamSessionDraft(uid, examId);
            setReport(serverReport);
            setQueuedOfflineNotice(false);
            await onExamGraded?.(serverReport, true);
            return;
          }
        }
      }

      const { report: localReport, hasShortAnswer } = gradeExamLocally({
        examId,
        examTitle,
        questions,
        answers,
        elapsedSeconds,
        language: gradeLang,
      });

      clearExamSessionDraft(uid, examId);
      setReport(localReport);

      if (canUseAiEndpoints && !isOnline) {
        enqueueOfflineExamAttempt({
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          uid,
          courseId,
          universityId,
          examId,
          examTitle,
          answers,
          questions,
          report: localReport,
          needsAiReview: hasShortAnswer,
          queuedAt: new Date().toISOString(),
        });
        setQueuedOfflineNotice(true);
        await onExamGraded?.(localReport, false);
      } else {
        setQueuedOfflineNotice(false);
        await onExamGraded?.(localReport, true);
      }
    } catch {
      const { report: fallbackReport, hasShortAnswer } = gradeExamLocally({
        examId,
        examTitle,
        questions,
        answers,
        elapsedSeconds,
        language: gradeLang,
      });
      clearExamSessionDraft(uid, examId);
      setReport(fallbackReport);
      if (canUseAiEndpoints) {
        enqueueOfflineExamAttempt({
          attemptId: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          uid,
          courseId,
          universityId,
          examId,
          examTitle,
          answers,
          questions,
          report: fallbackReport,
          needsAiReview: hasShortAnswer,
          queuedAt: new Date().toISOString(),
        });
        setQueuedOfflineNotice(true);
        await onExamGraded?.(fallbackReport, false);
      } else {
        await onExamGraded?.(fallbackReport, true);
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [
    answers,
    canUseAiEndpoints,
    courseId,
    examId,
    examTitle,
    initialDuration,
    isOnline,
    isSubmitting,
    language,
    onExamGraded,
    questions,
    remainingSeconds,
    report,
    uid,
    universityId,
  ]);

  useEffect(() => {
    if (report) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!submittedRef.current) {
            void handleSubmitExam();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [report, handleSubmitExam]);

  useEffect(() => {
    if (report) return;
    saveExamSessionDraft({
      examId,
      uid,
      courseId,
      answers,
      flaggedIds,
      remainingSeconds,
      durationSeconds: initialDuration,
      currentIndex,
      startedAt,
      updatedAt: new Date().toISOString(),
    });
  }, [
    answers,
    courseId,
    currentIndex,
    examId,
    flaggedIds,
    initialDuration,
    remainingSeconds,
    report,
    startedAt,
    uid,
  ]);

  function handleRetake() {
    submittedRef.current = false;
    setAnswers({});
    setFlaggedIds([]);
    setCurrentIndex(0);
    setRemainingSeconds(initialDuration);
    setReport(null);
    setQueuedOfflineNotice(false);
    clearExamSessionDraft(uid, examId);
  }

  function toggleFlag(questionId: string) {
    setFlaggedIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  }

  if (report) {
    const passed = report.percentage >= 60;
    return (
      <div className="space-y-5">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D9488]">
                <Award className="w-4 h-4" aria-hidden="true" />
                <span>
                  {report.gradedBy === 'hybrid-ai'
                    ? language === 'am'
                      ? 'በAI እና መደበኛ መለኪያ የታረመ'
                      : 'Graded · Deterministic + Gemini Rubric'
                    : report.gradedBy === 'offline-heuristic'
                      ? language === 'am'
                        ? 'ከመስመር ውጭ መለኪያ'
                        : 'Graded · Offline Rubric'
                      : language === 'am'
                        ? 'ትክክለኛ የመልስ እርማት'
                        : 'Graded · Deterministic Key'}
                </span>
              </div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {report.examTitle}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {report.overallFeedback}
              </p>
            </div>

            <div className="text-right font-mono-tabular">
              <div
                className={`text-3xl font-bold ${
                  passed ? 'text-[#0D9488]' : 'text-[#CA8A04]'
                }`}
              >
                {report.percentage}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {report.totalScore} / {report.maxScore} · {formatCountdownSeconds(report.elapsedSeconds)}
              </div>
            </div>
          </div>

          {queuedOfflineNotice && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.offlineExamQueuedNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.retakeExamAction}</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
            >
              {t.exitTimedExam}
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {report.questionResults.map((item, idx) => (
            <div
              key={item.questionId}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-2"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="flex-1 min-w-0 text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
                  <span className="font-mono-tabular text-slate-400 mr-2">{idx + 1}.</span>
                  {item.prompt}
                </p>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-mono-tabular font-semibold shrink-0 ${
                    item.isCorrect
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {item.isCorrect ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {item.score}/{item.maxScore}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 mb-0.5">
                    {language === 'am' ? 'የእርስዎ መልስ' : 'Your Answer'}
                  </div>
                  <div className="text-slate-900 dark:text-slate-200">
                    {item.studentAnswer || (language === 'am' ? 'መልስ አልተሰጠም' : 'No response')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mb-0.5">
                    {item.type === 'short_answer'
                      ? language === 'am'
                        ? 'የማመሳከሪያ መልስ'
                        : 'Model Rubric Answer'
                      : language === 'am'
                        ? 'ትክክለኛው መልስ'
                        : 'Correct Answer'}
                  </div>
                  <div className="text-slate-900 dark:text-slate-200">{item.correctAnswer}</div>
                </div>
              </div>

              {item.feedback && (
                <div className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2 pt-1">
                  {item.gradedBy === 'gemini' && (
                    <Sparkles className="w-3.5 h-3.5 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{item.feedback}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const activeQuestion = questions[currentIndex] ?? questions[0];
  const qType = normalizeQuestionType(activeQuestion.type, activeQuestion.options);
  const currentAnswer = answers[activeQuestion.id] ?? '';
  const isFlagged = flaggedIds.includes(activeQuestion.id);
  const answeredCount = questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length;
  const isTimeLow = remainingSeconds <= 60;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-medium text-[#0D9488]">
            {language === 'am'
              ? `ጥያቄ ${currentIndex + 1} ከ ${questions.length} · ${answeredCount} ተመልሰዋል`
              : `Question ${currentIndex + 1} of ${questions.length} · ${answeredCount} answered`}
          </div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {examTitle}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            aria-label="Exam countdown timer"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono-tabular text-sm font-semibold ${
              isTimeLow
                ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
            }`}
          >
            <Clock className="w-4 h-4 text-[#0D9488]" aria-hidden="true" />
            <span>{formatCountdownSeconds(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {t.exitTimedExam}
          </button>
        </div>
      </div>

      {/* Question Navigator */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1.5">
          {questions.map((q, idx) => {
            const isCurrent = idx === currentIndex;
            const hasAnswer = (answers[q.id] ?? '').trim().length > 0;
            const flagged = flaggedIds.includes(q.id);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                aria-label={`Go to question ${idx + 1}`}
                className={`relative w-8 h-8 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
                    : hasAnswer
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {idx + 1}
                {flagged && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#CA8A04] border border-white dark:border-slate-950"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => toggleFlag(activeQuestion.id)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
            isFlagged
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900'
          }`}
        >
          <Flag className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isFlagged ? t.unflagQuestionAction : t.flagQuestionAction}</span>
        </button>
      </div>

      {/* Active Question Surface */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-4">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono-tabular uppercase tracking-wide">
            {qType === 'short_answer'
              ? language === 'am'
                ? 'አጭር መልስ (AI Rubric)'
                : 'Short Answer · Rubric Graded'
              : qType === 'true_false'
                ? language === 'am'
                  ? 'እውነት / ሐሰት'
                  : 'True / False'
                : language === 'am'
                  ? 'ምርጫ'
                  : 'Multiple Choice'}
          </span>
          {!isOnline && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{language === 'am' ? 'ከመስመር ውጭ' : 'Offline Draft Saved'}</span>
            </span>
          )}
        </div>

        <p className="text-base font-medium text-slate-900 dark:text-white leading-relaxed">
          <span className="font-mono-tabular text-slate-400 mr-2">{currentIndex + 1}.</span>
          {activeQuestion.prompt}
        </p>

        {qType === 'short_answer' ? (
          <div className="space-y-1.5">
            <label
              htmlFor={`timed-short-${activeQuestion.id}`}
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              {language === 'am'
                ? 'መልስዎን በአጭሩ እና በግልጽ ይጻፉ'
                : 'Write your explanation or solution concisely'}
            </label>
            <textarea
              id={`timed-short-${activeQuestion.id}`}
              rows={4}
              maxLength={3000}
              value={currentAnswer}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, [activeQuestion.id]: e.target.value }))
              }
              placeholder={
                language === 'am'
                  ? 'ዋናውን ጽንሰ-ሀሳብ እና ምሳሌውን እዚህ ይጻፉ...'
                  : 'Type your analytical answer here...'
              }
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg leading-relaxed"
            />
            <div className="text-[11px] text-slate-400 text-right font-mono-tabular">
              {currentAnswer.length} / 3,000
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {activeQuestion.options.map((opt) => {
              const selected = currentAnswer === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() =>
                    setAnswers((prev) => ({ ...prev, [activeQuestion.id]: opt }))
                  }
                  className={`w-full text-left px-4 py-2.5 text-sm rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{language === 'am' ? 'ቀዳሚ' : 'Previous'}</span>
            </button>
            <button
              type="button"
              disabled={currentIndex >= questions.length - 1}
              onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
            >
              <span>{language === 'am' ? 'ቀጣይ' : 'Next'}</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleSubmitExam()}
            className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>{isSubmitting ? (language === 'am' ? 'በማረም ላይ...' : 'Grading...') : t.submitExamAction}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

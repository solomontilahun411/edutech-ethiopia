import type { ExamQuestion, LanguageCode } from '../types/academic';
import { extractBilingualKeywords } from './chunking';
import { pickLocalized } from './i18n';
import type { KeyValueStorage } from './offlineStudyPacks';

export type NormalizedQuestionType = 'mcq' | 'true_false' | 'short_answer';

export interface ExamQuestionGrade {
  questionId: string;
  type: NormalizedQuestionType;
  prompt: string;
  studentAnswer: string;
  correctAnswer: string;
  score: number;
  maxScore: number;
  isCorrect: boolean;
  feedback: string;
  gradedBy: 'deterministic' | 'gemini' | 'offline-heuristic';
}

export interface GradedExamReport {
  examId: string;
  examTitle: string;
  totalScore: number;
  maxScore: number;
  percentage: number;
  elapsedSeconds: number;
  gradedAt: string;
  gradedBy: 'deterministic' | 'hybrid-ai' | 'offline-heuristic';
  overallFeedback: string;
  questionResults: ExamQuestionGrade[];
}

export interface ExamSessionDraft {
  examId: string;
  uid: string;
  courseId: string;
  answers: Record<string, string>;
  flaggedIds: string[];
  remainingSeconds: number;
  durationSeconds: number;
  currentIndex: number;
  startedAt: string;
  updatedAt: string;
}

export interface QueuedOfflineExamAttempt {
  attemptId: string;
  uid: string;
  courseId: string;
  universityId: string;
  examId: string;
  examTitle: string;
  answers: Record<string, string>;
  questions: ExamQuestion[];
  report: GradedExamReport;
  needsAiReview: boolean;
  queuedAt: string;
}

export const OFFLINE_EXAM_QUEUE_KEY = 'edutech_ethiopia_exam_queue_v1';

function resolveStorage(storage?: KeyValueStorage | null): KeyValueStorage | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function normalizeQuestionType(
  rawType?: string,
  options?: string[],
): NormalizedQuestionType {
  const lower = (rawType || '').trim().toLowerCase();
  if (
    lower === 'short_answer' ||
    lower === 'short-answer' ||
    lower === 'open' ||
    lower === 'essay' ||
    (Array.isArray(options) && options.length === 0)
  ) {
    return 'short_answer';
  }
  if (lower === 'true_false' || lower === 'true-false' || lower === 'boolean') {
    return 'true_false';
  }
  return 'mcq';
}

export function computeDefaultDurationSeconds(
  questionCount: number,
  timeLimitMinutes?: number,
): number {
  if (typeof timeLimitMinutes === 'number' && Number.isFinite(timeLimitMinutes) && timeLimitMinutes > 0) {
    return Math.max(60, Math.min(180 * 60, Math.round(timeLimitMinutes * 60)));
  }
  const safeCount = Math.max(1, Math.min(100, Math.round(questionCount || 4)));
  return Math.max(180, safeCount * 90);
}

export function formatCountdownSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function scoreObjectiveQuestions(
  questions: ExamQuestion[],
  answers: Record<string, string>,
  language: LanguageCode = 'en',
): {
  results: ExamQuestionGrade[];
  hasShortAnswer: boolean;
} {
  let hasShortAnswer = false;
  const results: ExamQuestionGrade[] = questions.map((q) => {
    const qType = normalizeQuestionType(q.type, q.options);
    const studentAnswer = (answers[q.id] ?? '').trim();

    if (qType === 'short_answer') {
      hasShortAnswer = true;
      return {
        questionId: q.id,
        type: 'short_answer',
        prompt: q.prompt,
        studentAnswer,
        correctAnswer: q.correctAnswer,
        score: 0,
        maxScore: 1,
        isCorrect: false,
        feedback: q.explanation || '',
        gradedBy: 'offline-heuristic',
      };
    }

    const isCorrect =
      studentAnswer.length > 0 &&
      studentAnswer.toLowerCase() === (q.correctAnswer || '').trim().toLowerCase();
    const feedback = q.explanation
      ? q.explanation
      : isCorrect
        ? pickLocalized(language, {
            en: 'Correct response.',
            am: 'ትክክለኛ መልስ።',
            om: 'Deebii sirrii.',
            ti: 'ቅኑዕ መልሲ።',
          })
        : pickLocalized(language, {
            en: `Expected answer: ${q.correctAnswer}`,
            am: `ትክክለኛው መልስ "${q.correctAnswer}" ነው።`,
            om: `Deebiin sirriin "${q.correctAnswer}" dha.`,
            ti: `ቅኑዕ መልሲ "${q.correctAnswer}" እዩ።`,
          });

    return {
      questionId: q.id,
      type: qType,
      prompt: q.prompt,
      studentAnswer,
      correctAnswer: q.correctAnswer,
      score: isCorrect ? 1 : 0,
      maxScore: 1,
      isCorrect,
      feedback,
      gradedBy: 'deterministic',
    };
  });

  return { results, hasShortAnswer };
}

export function gradeExamLocally(params: {
  examId: string;
  examTitle: string;
  questions: ExamQuestion[];
  answers: Record<string, string>;
  elapsedSeconds: number;
  language?: LanguageCode;
  gradedAt?: string;
}): { report: GradedExamReport; hasShortAnswer: boolean } {
  const lang: LanguageCode = params.language || 'en';
  const { results, hasShortAnswer } = scoreObjectiveQuestions(params.questions, params.answers, lang);

  const enrichedResults = results.map((item, idx) => {
    if (item.type !== 'short_answer') return item;
    const q = params.questions[idx];
    const studentRaw = item.studentAnswer;
    if (!studentRaw) {
      return {
        ...item,
        score: 0,
        isCorrect: false,
        feedback: pickLocalized(lang, {
          en: 'No response submitted. Briefly explain the core concept and reference key terms.',
          am: 'ምንም መልስ አልተጻፈም። ዋናውን ጽንሰ-ሀሳብ በአጭሩ ያብራሩ።',
          om: 'Deebiin hin kennamne. Yaad-rimee ijoo gabaabinaan ibsi.',
          ti: 'መልሲ ኣይተዋህበን። ነቲ ቀንዲ ሓሳብ ብሓጺሩ ኣብርህ።',
        }),
        gradedBy: 'offline-heuristic' as const,
      };
    }

    const expectedTokens = extractBilingualKeywords(`${q.correctAnswer} ${q.explanation}`, 12);
    const studentLower = studentRaw.toLowerCase();
    const matchedCount = expectedTokens.filter((tok) => studentLower.includes(tok)).length;
    const ratio = expectedTokens.length > 0 ? matchedCount / Math.min(4, expectedTokens.length) : 0.5;
    const clampedScore = Number(Math.max(0.2, Math.min(1, ratio)).toFixed(2));
    const passed = clampedScore >= 0.6;

    return {
      ...item,
      score: clampedScore,
      isCorrect: passed,
      feedback: pickLocalized(lang, {
        en: `Offline keyword rubric (${Math.round(clampedScore * 100)}%): ${q.explanation || q.correctAnswer}`,
        am: `ከመስመር ውጭ ግምገማ (${Math.round(clampedScore * 100)}%)፡ ${q.explanation || q.correctAnswer}`,
        om: `Madaallii toora ala (${Math.round(clampedScore * 100)}%): ${q.explanation || q.correctAnswer}`,
        ti: `ግምገማ ብዘይ ኢንተርኔት (${Math.round(clampedScore * 100)}%)፡ ${q.explanation || q.correctAnswer}`,
      }),
      gradedBy: 'offline-heuristic' as const,
    };
  });

  const totalScore = Number(
    enrichedResults.reduce((sum, r) => sum + r.score, 0).toFixed(2),
  );
  const maxScore = Math.max(1, enrichedResults.length);
  const percentage = Math.round((totalScore / maxScore) * 100);

  const overallFeedback =
    percentage >= 80
      ? pickLocalized(lang, {
          en: 'Strong mastery! You demonstrated solid command of the core course concepts.',
          am: 'እጅግ በጣም ጥሩ ውጤት! የኮርሱን ዋና ዋና ጽንሰ-ሀሳቦች በሚገባ ተረድተዋል።',
          om: 'Bu’aa baay’ee gaarii! Yaad-rimeewwan ijoo koorsii kanaa sirriitti hubatteetta.',
          ti: 'ኣዝዩ ጽቡቕ ውጽኢት! ቀንዲ ሓሳባት እዚ ኮርስ ብግቡእ ተረዲእካ።',
        })
      : percentage >= 55
        ? pickLocalized(lang, {
            en: 'Good progress. Review the explanations for missed items against your lecture notes.',
            am: 'ጥሩ ጅምር ነው። የሳቱዋቸውን ጥያቄዎች ማብራሪያ ከኮርሱ ሰነዶች ጋር ይከልሱ።',
            om: 'Guddina gaarii. Ibsa gaaffiiwwan dogoggortee barreeffama koorsii waliin irra deebi’i.',
            ti: 'ጽቡቕ ጅማሮ። መግለጺታት ዝተጋገኻዮም ሕቶታት ምስ ሰነዳት ኮርስካ ከልስ።',
          })
        : pickLocalized(lang, {
            en: 'Needs further review. Use the course AI Tutor to walk through the missed concepts step by step.',
            am: 'ተጨማሪ ክለሳ ያስፈልጋል። AI አስጠኚውን በመጠቀም ዋና ዋና ነጥቦችን ይጠይቁ።',
            om: 'Irra deebii dabalataa barbaachisa. Barsiisaa AI fayyadamuun qabxiiwwan ijoo gaafadhu.',
            ti: 'ተወሳኺ ክልሰ የድሊ። AI መምህር ተጠቒምካ ቀንዲ ነጥብታት ሕተት።',
          });

  return {
    hasShortAnswer,
    report: {
      examId: params.examId,
      examTitle: params.examTitle,
      totalScore,
      maxScore,
      percentage,
      elapsedSeconds: Math.max(0, Math.round(params.elapsedSeconds)),
      gradedAt: params.gradedAt || new Date().toISOString(),
      gradedBy: hasShortAnswer ? 'offline-heuristic' : 'deterministic',
      overallFeedback,
      questionResults: enrichedResults,
    },
  };
}

export function getExamDraftStorageKey(uid: string, examId: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeExam = examId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `edutech_exam_draft_v1_${safeUid}_${safeExam}`;
}

export function loadExamSessionDraft(
  uid: string,
  examId: string,
  storage?: KeyValueStorage | null,
): ExamSessionDraft | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(getExamDraftStorageKey(uid, examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || !('answers' in parsed)) return null;
    return parsed as ExamSessionDraft;
  } catch {
    return null;
  }
}

export function saveExamSessionDraft(
  draft: ExamSessionDraft,
  storage?: KeyValueStorage | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(getExamDraftStorageKey(draft.uid, draft.examId), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearExamSessionDraft(
  uid: string,
  examId: string,
  storage?: KeyValueStorage | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(getExamDraftStorageKey(uid, examId));
  } catch {
    // Ignore
  }
}

export function loadPendingOfflineExamAttempts(
  uid?: string,
  storage?: KeyValueStorage | null,
): QueuedOfflineExamAttempt[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(OFFLINE_EXAM_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is QueuedOfflineExamAttempt =>
          Boolean(item && typeof item === 'object' && 'attemptId' in item && 'courseId' in item),
      )
      .filter((item) => !uid || item.uid === uid);
  } catch {
    return [];
  }
}

export function enqueueOfflineExamAttempt(
  attempt: QueuedOfflineExamAttempt,
  storage?: KeyValueStorage | null,
): QueuedOfflineExamAttempt[] {
  const store = resolveStorage(storage);
  const existing = loadPendingOfflineExamAttempts(undefined, store).filter(
    (item) => item.attemptId !== attempt.attemptId,
  );
  const next = [attempt, ...existing].slice(0, 25);
  if (store) {
    try {
      store.setItem(OFFLINE_EXAM_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return attempt.uid ? next.filter((item) => item.uid === attempt.uid) : next;
}

export function removePendingOfflineExamAttempt(
  attemptId: string,
  storage?: KeyValueStorage | null,
): QueuedOfflineExamAttempt[] {
  const store = resolveStorage(storage);
  const next = loadPendingOfflineExamAttempts(undefined, store).filter(
    (item) => item.attemptId !== attemptId,
  );
  if (store) {
    try {
      store.setItem(OFFLINE_EXAM_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  return next;
}

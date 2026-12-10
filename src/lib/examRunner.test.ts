import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamQuestion } from '../types/academic';
import type { KeyValueStorage } from './offlineStudyPacks';
import {
  clearExamSessionDraft,
  computeDefaultDurationSeconds,
  enqueueOfflineExamAttempt,
  formatCountdownSeconds,
  gradeExamLocally,
  loadExamSessionDraft,
  loadPendingOfflineExamAttempts,
  normalizeQuestionType,
  removePendingOfflineExamAttempt,
  saveExamSessionDraft,
} from './examRunner';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const SAMPLE_QUESTIONS: ExamQuestion[] = [
  {
    id: 'q1',
    type: 'mcq',
    prompt: 'Which data structure does Dijkstra use for O((V+E) log V)?',
    options: ['Stack', 'Min-Priority Queue', 'Linked List', 'Hash Set'],
    correctAnswer: 'Min-Priority Queue',
    explanation: 'A binary min-heap extracts the minimum tentative distance vertex efficiently.',
  },
  {
    id: 'q2',
    type: 'true_false',
    prompt: 'Dijkstra handles negative-weight edges correctly.',
    options: ['True', 'False'],
    correctAnswer: 'False',
    explanation: 'Use Bellman-Ford when negative edge weights exist.',
  },
  {
    id: 'q3',
    type: 'short_answer',
    prompt: 'Explain why edge relaxation requires non-negative edge weights.',
    options: [],
    correctAnswer: 'Once popped from min-heap, greedy final distance cannot shrink via negative cycles.',
    explanation: 'Greedy optimality assumes cumulative path cost monotonically increases.',
  },
];

test('normalizeQuestionType, timer calculation, and countdown formatting work reliably', () => {
  assert.equal(normalizeQuestionType('mcq', ['A', 'B']), 'mcq');
  assert.equal(normalizeQuestionType('true_false', ['True', 'False']), 'true_false');
  assert.equal(normalizeQuestionType('short_answer', []), 'short_answer');
  assert.equal(normalizeQuestionType('custom', []), 'short_answer');

  assert.equal(computeDefaultDurationSeconds(4), 360);
  assert.equal(computeDefaultDurationSeconds(4, 15), 900);
  assert.equal(formatCountdownSeconds(125), '02:05');
  assert.equal(formatCountdownSeconds(-5), '00:00');
});

test('gradeExamLocally scores MCQ, True/False, and offline short-answer rubric accurately', () => {
  const { hasShortAnswer, report } = gradeExamLocally({
    examId: 'exam_algo_1',
    examTitle: 'Graph Algorithms Diagnostic',
    questions: SAMPLE_QUESTIONS,
    answers: {
      q1: 'Min-Priority Queue',
      q2: 'False',
      q3: 'Because greedy min-heap path cost cannot shrink when weights are non-negative.',
    },
    elapsedSeconds: 140,
    language: 'en',
  });

  assert.equal(hasShortAnswer, true);
  assert.equal(report.maxScore, 3);
  assert.equal(report.questionResults[0].isCorrect, true);
  assert.equal(report.questionResults[1].isCorrect, true);
  assert.ok(report.questionResults[2].score >= 0.5);
  assert.ok(report.percentage >= 80);
});

test('exam session draft and offline attempt queue persist safely across reloads', () => {
  const storage = createMemoryStorage();

  saveExamSessionDraft(
    {
      examId: 'exam_1',
      uid: 'stu_1',
      courseId: 'course_aau_algo',
      answers: { q1: 'Min-Priority Queue' },
      flaggedIds: ['q2'],
      remainingSeconds: 240,
      durationSeconds: 360,
      currentIndex: 1,
      startedAt: '2026-12-14T10:00:00Z',
      updatedAt: '2026-12-14T10:02:00Z',
    },
    storage,
  );

  const restored = loadExamSessionDraft('stu_1', 'exam_1', storage);
  assert.ok(restored);
  assert.equal(restored.answers.q1, 'Min-Priority Queue');
  assert.deepEqual(restored.flaggedIds, ['q2']);

  clearExamSessionDraft('stu_1', 'exam_1', storage);
  assert.equal(loadExamSessionDraft('stu_1', 'exam_1', storage), null);

  const { report } = gradeExamLocally({
    examId: 'exam_1',
    examTitle: 'Offline Exam',
    questions: SAMPLE_QUESTIONS.slice(0, 2),
    answers: { q1: 'Min-Priority Queue', q2: 'False' },
    elapsedSeconds: 80,
  });

  enqueueOfflineExamAttempt(
    {
      attemptId: 'att_1',
      uid: 'stu_1',
      courseId: 'course_aau_algo',
      universityId: 'univ_aau',
      examId: 'exam_1',
      examTitle: 'Offline Exam',
      answers: { q1: 'Min-Priority Queue', q2: 'False' },
      questions: SAMPLE_QUESTIONS.slice(0, 2),
      report,
      needsAiReview: false,
      queuedAt: '2026-12-14T10:05:00Z',
    },
    storage,
  );

  const pending = loadPendingOfflineExamAttempts('stu_1', storage);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].attemptId, 'att_1');

  removePendingOfflineExamAttempt('att_1', storage);
  assert.equal(loadPendingOfflineExamAttempts('stu_1', storage).length, 0);
});

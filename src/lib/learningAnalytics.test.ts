import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLearningAnalyticsSummary,
  countUnreadNotifications,
  extractCreatedTimestampMs,
  generateStudyRecommendations,
  sortNotificationsByPriority,
} from './learningAnalytics';
import {
  SEED_AI_USAGE,
  SEED_ASSIGNMENTS,
  SEED_COURSES,
  SEED_LEARNING_PROGRESS,
  SEED_NOTIFICATIONS,
  SEED_PREVIEW_ENROLLMENTS,
  SEED_SUBMISSIONS,
} from './seedData';
import type { NotificationRecord } from '../types/academic';

test('extractCreatedTimestampMs handles ISO strings, numbers, and Firestore-like timestamps', () => {
  const isoMs = extractCreatedTimestampMs('2026-12-10T14:20:00.000Z');
  assert.equal(isoMs, Date.parse('2026-12-10T14:20:00.000Z'));
  assert.equal(extractCreatedTimestampMs(1700000000000), 1700000000000);
  assert.equal(extractCreatedTimestampMs({ seconds: 1700000000 }), 1700000000 * 1000);
  assert.equal(extractCreatedTimestampMs({ toMillis: () => 123456789 }), 123456789);
  assert.equal(extractCreatedTimestampMs('invalid-date'), 0);
  assert.equal(extractCreatedTimestampMs(undefined), 0);
});

test('sortNotificationsByPriority places unread before read and orders newest first', () => {
  const items: NotificationRecord[] = [
    {
      id: 'n_old_read',
      recipientUid: 'u1',
      title: 'Old Read',
      body: 'Read body',
      type: 'system',
      isRead: true,
      createdAt: '2026-12-09T08:00:00.000Z',
    },
    {
      id: 'n_old_unread',
      recipientUid: 'u1',
      title: 'Older Unread',
      body: 'Unread body',
      type: 'assignment',
      isRead: false,
      createdAt: '2026-12-08T10:00:00.000Z',
    },
    {
      id: 'n_new_unread',
      recipientUid: 'u1',
      title: 'Newest Unread',
      body: 'Newest unread body',
      type: 'grade',
      isRead: false,
      createdAt: '2026-12-10T12:00:00.000Z',
    },
  ];

  const sorted = sortNotificationsByPriority(items);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['n_new_unread', 'n_old_unread', 'n_old_read'],
  );
  assert.equal(countUnreadNotifications(items), 2);
});

test('computeLearningAnalyticsSummary aggregates mastery, coursework, exams, and AI tokens', () => {
  const summary = computeLearningAnalyticsSummary({
    studentUid: 'preview_guest',
    courses: SEED_COURSES,
    enrollments: SEED_PREVIEW_ENROLLMENTS,
    learningProgress: SEED_LEARNING_PROGRESS,
    assignments: SEED_ASSIGNMENTS,
    submissions: SEED_SUBMISSIONS,
    aiUsage: SEED_AI_USAGE,
    language: 'en',
  });

  assert.equal(summary.enrolledCourseCount, 2);
  assert.equal(summary.averageMasteryScore, 71); // round((84 + 58) / 2)
  assert.equal(summary.totalCompletedModules, 6);
  assert.equal(summary.totalExamsTaken, 2);
  assert.equal(summary.pendingAssignmentsCount, 2); // assign_cosc3021_lab1 and assign_wucs301_bcnf
  assert.equal(summary.submittedAssignmentsCount, 1); // assign_cosc3021_hw2
  assert.equal(summary.gradedSubmissionsCount, 1);
  assert.equal(summary.averageAssignmentPercent, 92); // 46 / 50 = 92%
  assert.equal(summary.totalAiSessions, 3);
  assert.equal(summary.totalEstimatedTokens, 3550);
  // Breakdowns sorted lowest mastery first
  assert.equal(summary.courseBreakdowns[0].courseId, 'course_wu_cs301');
  assert.equal(summary.courseBreakdowns[1].courseId, 'course_cosc_3021');
});

test('generateStudyRecommendations prioritizes pending assignments, low mastery, zero exams, and supports Amharic', () => {
  const enRecs = generateStudyRecommendations({
    studentUid: 'preview_guest',
    courses: SEED_COURSES,
    enrollments: SEED_PREVIEW_ENROLLMENTS,
    learningProgress: SEED_LEARNING_PROGRESS,
    assignments: SEED_ASSIGNMENTS,
    submissions: SEED_SUBMISSIONS,
    aiUsage: SEED_AI_USAGE,
    language: 'en',
  });

  assert.equal(enRecs.length, 3);
  assert.equal(enRecs[0].priority, 'high');
  assert.equal(enRecs[0].actionTab, 'assignments');
  assert.equal(enRecs[1].priority, 'high');
  assert.equal(enRecs[1].actionTab, 'assignments');
  assert.equal(enRecs[2].priority, 'medium');
  assert.equal(enRecs[2].actionTab, 'tutor');
  assert.equal(enRecs[2].courseId, 'course_wu_cs301');

  const amRecs = generateStudyRecommendations({
    studentUid: 'preview_guest',
    courses: SEED_COURSES,
    enrollments: SEED_PREVIEW_ENROLLMENTS,
    learningProgress: SEED_LEARNING_PROGRESS,
    assignments: SEED_ASSIGNMENTS,
    submissions: SEED_SUBMISSIONS,
    aiUsage: SEED_AI_USAGE,
    language: 'am',
  });
  assert.ok(amRecs[0].title.includes('ያልተላከ የቤት ሥራ'));
  assert.ok(amRecs[2].title.includes('AI አስጠኚ'));
});

test('generateStudyRecommendations emits diagnostic exam and cold-start recommendations cleanly', () => {
  // Student with 0 pending assignments, mastery >= 65, and 0 exams taken -> exam recommendation
  const examRecs = generateStudyRecommendations({
    studentUid: 'student_exam_only',
    courses: SEED_COURSES,
    enrollments: [
      {
        id: 'e1',
        studentUid: 'student_exam_only',
        studentEmail: 'test@et',
        studentName: 'Test Student',
        courseId: 'course_uog_med205',
        universityId: 'univ_uog',
        status: 'active',
        progressPercent: 70,
      },
    ],
    learningProgress: [
      {
        id: 'lp1',
        studentUid: 'student_exam_only',
        courseId: 'course_uog_med205',
        universityId: 'univ_uog',
        masteryScore: 72,
        completedModules: 3,
        examsTaken: 0,
      },
    ],
    assignments: [],
    submissions: [],
    aiUsage: [],
    language: 'en',
  });
  assert.equal(examRecs.length, 1);
  assert.equal(examRecs[0].actionTab, 'exam');

  // New student with 0 enrollments -> starter course recommendation
  const starterRecs = generateStudyRecommendations({
    studentUid: 'brand_new_student',
    courses: SEED_COURSES,
    enrollments: [],
    learningProgress: [],
    assignments: [],
    submissions: [],
    aiUsage: [],
    language: 'en',
  });
  assert.equal(starterRecs.length, 1);
  assert.equal(starterRecs[0].actionTab, 'materials');
  assert.equal(starterRecs[0].priority, 'low');

  // Verify seed notifications unread count is consistent
  assert.equal(countUnreadNotifications(SEED_NOTIFICATIONS), 2);
});

import type {
  AiUsageRecord,
  Assignment,
  Course,
  Enrollment,
  LanguageCode,
  LearningProgress,
  NotificationRecord,
  Submission,
} from '../types/academic';

export interface CourseAnalyticsBreakdown {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  masteryScore: number;
  completedModules: number;
  examsTaken: number;
  publishedAssignments: number;
  submittedAssignments: number;
  gradedAveragePercent: number | null;
  aiSessions: number;
}

export interface LearningAnalyticsSummary {
  enrolledCourseCount: number;
  averageMasteryScore: number;
  totalCompletedModules: number;
  totalExamsTaken: number;
  pendingAssignmentsCount: number;
  submittedAssignmentsCount: number;
  gradedSubmissionsCount: number;
  averageAssignmentPercent: number | null;
  totalAiSessions: number;
  totalEstimatedTokens: number;
  courseBreakdowns: CourseAnalyticsBreakdown[];
}

export interface StudyRecommendation {
  id: string;
  courseId: string;
  courseCode: string;
  priority: 'high' | 'medium' | 'low';
  actionTab: 'assignments' | 'tutor' | 'exam' | 'materials';
  title: string;
  reason: string;
  ctaLabel: string;
}

export function extractCreatedTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'object') {
    const record = value as { seconds?: number; toMillis?: () => number };
    if (typeof record.toMillis === 'function') {
      return record.toMillis();
    }
    if (typeof record.seconds === 'number') {
      return record.seconds * 1000;
    }
  }
  return 0;
}

export function sortNotificationsByPriority(notifications: NotificationRecord[]): NotificationRecord[] {
  return [...notifications].sort((a, b) => {
    if (a.isRead !== b.isRead) {
      return a.isRead ? 1 : -1;
    }
    return extractCreatedTimestampMs(b.createdAt) - extractCreatedTimestampMs(a.createdAt);
  });
}

export function countUnreadNotifications(notifications: NotificationRecord[]): number {
  return notifications.reduce((acc, n) => acc + (n.isRead ? 0 : 1), 0);
}

export function computeLearningAnalyticsSummary(params: {
  studentUid: string;
  courses: Course[];
  enrollments: Enrollment[];
  learningProgress: LearningProgress[];
  assignments: Assignment[];
  submissions: Submission[];
  aiUsage: AiUsageRecord[];
  language?: LanguageCode;
}): LearningAnalyticsSummary {
  const {
    studentUid,
    courses,
    enrollments,
    learningProgress,
    assignments,
    submissions,
    aiUsage,
    language = 'en',
  } = params;

  const activeEnrollments = enrollments.filter(
    (e) => e.studentUid === studentUid && e.status !== 'dropped',
  );
  const enrolledCourseSet = new Set(activeEnrollments.map((e) => e.courseId));
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const progressMap = new Map(
    learningProgress
      .filter((lp) => lp.studentUid === studentUid)
      .map((lp) => [lp.courseId, lp]),
  );
  const mySubmissions = submissions.filter((s) => s.studentUid === studentUid);
  const submissionByAssignment = new Map(mySubmissions.map((s) => [s.assignmentId, s]));
  const myAiUsage = aiUsage.filter((u) => u.userUid === studentUid);

  const assignmentMap = new Map(assignments.map((a) => [a.id, a]));
  const gradedPercentages: number[] = [];
  for (const sub of mySubmissions) {
    if (sub.status === 'graded' && typeof sub.score === 'number') {
      const parent = assignmentMap.get(sub.assignmentId);
      const maxPts = Math.max(1, parent?.maxPoints ?? 100);
      gradedPercentages.push(Math.min(100, Math.round((sub.score / maxPts) * 100)));
    }
  }

  let pendingAssignmentsCount = 0;
  let submittedAssignmentsCount = 0;

  const breakdowns: CourseAnalyticsBreakdown[] = [];
  for (const enroll of activeEnrollments) {
    const course = courseMap.get(enroll.courseId);
    const lp = progressMap.get(enroll.courseId);
    const courseAssignments = assignments.filter(
      (a) => a.courseId === enroll.courseId && a.status === 'published',
    );

    let courseSubmitted = 0;
    const courseGradedPcts: number[] = [];
    for (const assign of courseAssignments) {
      const sub = submissionByAssignment.get(assign.id);
      if (sub) {
        courseSubmitted += 1;
        if (sub.status === 'graded' && typeof sub.score === 'number') {
          courseGradedPcts.push(Math.min(100, Math.round((sub.score / Math.max(1, assign.maxPoints)) * 100)));
        }
      } else {
        pendingAssignmentsCount += 1;
      }
    }
    submittedAssignmentsCount += courseSubmitted;

    const courseAiSessions = myAiUsage.filter((u) => u.courseId === enroll.courseId).length;
    const baseMastery =
      lp?.masteryScore ??
      (courseGradedPcts.length > 0
        ? Math.round(courseGradedPcts.reduce((a, b) => a + b, 0) / courseGradedPcts.length)
        : enroll.progressPercent);

    breakdowns.push({
      courseId: enroll.courseId,
      courseCode: course?.code || enroll.courseId,
      courseTitle:
        language === 'am' && course?.titleAm
          ? course.titleAm
          : course?.title || enroll.courseId,
      masteryScore: Math.max(0, Math.min(100, Math.round(baseMastery))),
      completedModules: lp?.completedModules ?? 0,
      examsTaken: lp?.examsTaken ?? 0,
      publishedAssignments: courseAssignments.length,
      submittedAssignments: courseSubmitted,
      gradedAveragePercent:
        courseGradedPcts.length > 0
          ? Math.round(courseGradedPcts.reduce((a, b) => a + b, 0) / courseGradedPcts.length)
          : null,
      aiSessions: courseAiSessions,
    });
  }

  breakdowns.sort((a, b) => a.masteryScore - b.masteryScore);

  const avgMastery =
    breakdowns.length > 0
      ? Math.round(breakdowns.reduce((sum, item) => sum + item.masteryScore, 0) / breakdowns.length)
      : 0;

  const totalCompletedModules = Array.from(progressMap.values())
    .filter((lp) => enrolledCourseSet.size === 0 || enrolledCourseSet.has(lp.courseId))
    .reduce((sum, lp) => sum + lp.completedModules, 0);

  const totalExamsTaken = Array.from(progressMap.values())
    .filter((lp) => enrolledCourseSet.size === 0 || enrolledCourseSet.has(lp.courseId))
    .reduce((sum, lp) => sum + lp.examsTaken, 0);

  const totalEstimatedTokens = myAiUsage.reduce((sum, item) => sum + item.estimatedTokens, 0);

  return {
    enrolledCourseCount: activeEnrollments.length,
    averageMasteryScore: avgMastery,
    totalCompletedModules,
    totalExamsTaken,
    pendingAssignmentsCount,
    submittedAssignmentsCount,
    gradedSubmissionsCount: gradedPercentages.length,
    averageAssignmentPercent:
      gradedPercentages.length > 0
        ? Math.round(gradedPercentages.reduce((a, b) => a + b, 0) / gradedPercentages.length)
        : null,
    totalAiSessions: myAiUsage.length,
    totalEstimatedTokens,
    courseBreakdowns: breakdowns,
  };
}

export function generateStudyRecommendations(params: {
  studentUid: string;
  courses: Course[];
  enrollments: Enrollment[];
  learningProgress: LearningProgress[];
  assignments: Assignment[];
  submissions: Submission[];
  aiUsage: AiUsageRecord[];
  language: LanguageCode;
}): StudyRecommendation[] {
  const { studentUid, courses, enrollments, assignments, submissions, language } = params;
  const isAm = language === 'am';
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const enrolledIds = new Set(
    enrollments.filter((e) => e.studentUid === studentUid && e.status !== 'dropped').map((e) => e.courseId),
  );
  const submittedIds = new Set(
    submissions.filter((s) => s.studentUid === studentUid).map((s) => s.assignmentId),
  );

  const recommendations: StudyRecommendation[] = [];

  // 1. Urgent pending published assignments in enrolled courses
  const pendingAssignments = assignments
    .filter((a) => enrolledIds.has(a.courseId) && a.status === 'published' && !submittedIds.has(a.id))
    .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));

  for (const assign of pendingAssignments.slice(0, 2)) {
    const course = courseMap.get(assign.courseId);
    if (!course) continue;
    const courseTitle = isAm && course.titleAm ? course.titleAm : course.title;
    const assignTitle = isAm && assign.titleAm ? assign.titleAm : assign.title;
    recommendations.push({
      id: `rec_assign_${assign.id}`,
      courseId: course.id,
      courseCode: course.code,
      priority: 'high',
      actionTab: 'assignments',
      title: isAm
        ? `ያልተላከ የቤት ሥራ: ${assignTitle}`
        : `Complete pending coursework: ${assignTitle}`,
      reason: isAm
        ? `${course.code} (${courseTitle}) · የማስረከቢያ ቀን: ${assign.dueDateIso} (${assign.maxPoints} ነጥብ)`
        : `${course.code} (${courseTitle}) · Due ${assign.dueDateIso} · Worth ${assign.maxPoints} pts.`,
      ctaLabel: isAm ? 'ሥራውን ላክ' : 'Open Assignment',
    });
  }

  // 2. Low mastery or zero-exam enrolled courses
  const summary = computeLearningAnalyticsSummary(params);
  for (const item of summary.courseBreakdowns) {
    if (recommendations.length >= 4) break;
    if (item.masteryScore < 65) {
      recommendations.push({
        id: `rec_tutor_${item.courseId}`,
        courseId: item.courseId,
        courseCode: item.courseCode,
        priority: 'medium',
        actionTab: 'tutor',
        title: isAm
          ? `በ${item.courseCode} የAI አስጠኚ ክለሳ ያድርጉ`
          : `Reinforce ${item.courseCode} foundations with AI Tutor`,
        reason: isAm
          ? `አሁን ያለው ብቃት ${item.masteryScore}% ነው። ዋና ፅንሰ-ሐሳቦችን ከመምህሩ ማስታወሻ ጋር ይከልሱ።`
          : `Current mastery in ${item.courseTitle} is ${item.masteryScore}%. Review grounded lecture notes with the AI Tutor.`,
        ctaLabel: isAm ? 'AI አስጠኚ ክፈት' : 'Launch AI Tutor',
      });
    } else if (item.examsTaken === 0) {
      recommendations.push({
        id: `rec_exam_${item.courseId}`,
        courseId: item.courseId,
        courseCode: item.courseCode,
        priority: 'medium',
        actionTab: 'exam',
        title: isAm
          ? `በ${item.courseCode} የልምምድ ፈተና ይውሰዱ`
          : `Take a diagnostic practice exam for ${item.courseCode}`,
        reason: isAm
          ? `በ${item.courseTitle} እስካሁን የልምምድ ፈተና አልወሰዱም፤ እውቀትዎን በፈተና ያረጋግጡ።`
          : `You haven't taken a practice exam in ${item.courseTitle} yet—benchmark readiness and update your mastery score.`,
        ctaLabel: isAm ? 'ፈተና ጀምር' : 'Start Practice Exam',
      });
    }
  }

  // 3. If user has no enrollments yet, recommend starting with a flagship published course
  if (enrolledIds.size === 0 && courses.length > 0) {
    const starter = courses[0];
    recommendations.push({
      id: `rec_start_${starter.id}`,
      courseId: starter.id,
      courseCode: starter.code,
      priority: 'low',
      actionTab: 'materials',
      title: isAm
        ? `ትምህርትዎን በ${starter.code} ይጀምሩ`
        : `Begin your academic track with ${starter.code}`,
      reason: isAm
        ? `${starter.titleAm || starter.title} — በኮርሱ ተመዝግበው የAI አስጠኚና ፈተናዎችን ይክፈቱ።`
        : `Enroll in ${starter.title} to unlock grounded lecture notes, assignments, and bilingual tutoring.`,
      ctaLabel: isAm ? 'ኮርሱን ክፈት' : 'Explore Course',
    });
  }

  return recommendations.slice(0, 4);
}

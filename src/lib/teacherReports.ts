import type { Assignment, Course, Examination, LanguageCode, Submission, University } from '../types/academic';

export type TeacherArtifactType = 'syllabus' | 'lesson_plan' | 'rubric';

export interface SyllabusWeekItem {
  week: number;
  topic: string;
  objectives: string[];
  activities: string[];
  readingRef?: string;
}

export interface RubricCriterionLevel {
  label: string;
  points: number;
  description: string;
}

export interface RubricCriterionItem {
  criterion: string;
  weightPercent: number;
  levels: RubricCriterionLevel[];
}

export interface TeacherAssistantOutput {
  artifactType: TeacherArtifactType;
  title: string;
  overview: string;
  learningOutcomes: string[];
  sections: SyllabusWeekItem[];
  rubricCriteria: RubricCriterionItem[];
  citations: string[];
  retrievalMode?: 'semantic-hybrid' | 'lexical';
}

export interface CourseGradebookRow {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  universityCode: string;
  studentUid: string;
  studentName: string;
  assignmentId: string;
  assignmentTitle: string;
  dueDateIso: string;
  status: 'submitted' | 'graded';
  score: number | null;
  maxPoints: number;
  percentage: number | null;
  feedback: string;
}

export interface CourseGradebookSummary {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  assignmentsCount: number;
  submissionsCount: number;
  gradedCount: number;
  pendingCount: number;
  averagePercent: number | null;
  highestPercent: number | null;
  lowestPercent: number | null;
  publishedExamsCount: number;
  draftExamsCount: number;
}

export function isValidTeacherArtifactType(value: unknown): value is TeacherArtifactType {
  return value === 'syllabus' || value === 'lesson_plan' || value === 'rubric';
}

export function validateTeacherAssistantInput(input: {
  courseId: string;
  artifactType: string;
  topic: string;
  duration: string;
  criteriaCount?: number;
}): { ok: true; value: { courseId: string; artifactType: TeacherArtifactType; topic: string; duration: string; criteriaCount: number } } | { ok: false; error: string } {
  const courseId = input.courseId.trim();
  if (!courseId) {
    return { ok: false, error: 'Please select a course first.' };
  }
  if (!isValidTeacherArtifactType(input.artifactType)) {
    return { ok: false, error: 'Please choose a valid resource type (syllabus, lesson plan, or rubric).' };
  }
  const topic = input.topic.trim().slice(0, 260);
  const duration = input.duration.trim().slice(0, 60) || (input.artifactType === 'lesson_plan' ? '90 minutes' : '14 weeks');
  const rawCriteria = Number(input.criteriaCount);
  const criteriaCount = Number.isFinite(rawCriteria)
    ? Math.min(Math.max(Math.round(rawCriteria), 2), 8)
    : 4;

  return {
    ok: true,
    value: {
      courseId,
      artifactType: input.artifactType,
      topic,
      duration,
      criteriaCount,
    },
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and applies RFC 4180 CSV quoting.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",]/.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCourseGradebookRows(params: {
  courses: Course[];
  universities: University[];
  assignments: Assignment[];
  submissions: Submission[];
  courseIdFilter?: string;
}): CourseGradebookRow[] {
  const filterId = params.courseIdFilter && params.courseIdFilter !== 'all' ? params.courseIdFilter : null;
  const courseMap = new Map(params.courses.map((c) => [c.id, c]));
  const univMap = new Map(params.universities.map((u) => [u.id, u]));
  const assignMap = new Map(params.assignments.map((a) => [a.id, a]));

  const rows: CourseGradebookRow[] = [];
  for (const sub of params.submissions) {
    if (filterId && sub.courseId !== filterId) continue;
    const assign = assignMap.get(sub.assignmentId);
    const course = courseMap.get(sub.courseId);
    if (!assign || !course) continue;
    const univ = univMap.get(course.universityId);
    const hasScore = sub.status === 'graded' && typeof sub.score === 'number' && Number.isFinite(sub.score);
    const maxPoints = assign.maxPoints > 0 ? assign.maxPoints : 100;
    const percentage = hasScore ? Math.round(((sub.score as number) / maxPoints) * 100) : null;

    rows.push({
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      universityCode: univ?.code || 'ETH',
      studentUid: sub.studentUid,
      studentName: sub.studentName || 'Student',
      assignmentId: assign.id,
      assignmentTitle: assign.title,
      dueDateIso: assign.dueDateIso,
      status: sub.status,
      score: hasScore ? (sub.score as number) : null,
      maxPoints,
      percentage,
      feedback: sub.feedback || '',
    });
  }

  return rows.sort((a, b) => {
    const cCmp = a.courseCode.localeCompare(b.courseCode);
    if (cCmp !== 0) return cCmp;
    const aCmp = a.assignmentTitle.localeCompare(b.assignmentTitle);
    if (aCmp !== 0) return aCmp;
    return a.studentName.localeCompare(b.studentName);
  });
}

export function computeCourseGradebookSummary(params: {
  courses: Course[];
  assignments: Assignment[];
  submissions: Submission[];
  examinations: Examination[];
  courseIdFilter?: string;
}): CourseGradebookSummary[] {
  const filterId = params.courseIdFilter && params.courseIdFilter !== 'all' ? params.courseIdFilter : null;
  const targetCourses = filterId ? params.courses.filter((c) => c.id === filterId) : params.courses;

  return targetCourses.map((course) => {
    const courseAssigns = params.assignments.filter((a) => a.courseId === course.id);
    const assignMap = new Map(courseAssigns.map((a) => [a.id, a]));
    const courseSubs = params.submissions.filter((s) => s.courseId === course.id && assignMap.has(s.assignmentId));
    const gradedPercents: number[] = [];
    let pendingCount = 0;

    for (const sub of courseSubs) {
      if (sub.status === 'graded' && typeof sub.score === 'number' && Number.isFinite(sub.score)) {
        const maxPoints = Math.max(1, assignMap.get(sub.assignmentId)?.maxPoints ?? 100);
        gradedPercents.push(Math.round((sub.score / maxPoints) * 100));
      } else {
        pendingCount += 1;
      }
    }

    const averagePercent =
      gradedPercents.length > 0
        ? Math.round(gradedPercents.reduce((sum, p) => sum + p, 0) / gradedPercents.length)
        : null;
    const highestPercent = gradedPercents.length > 0 ? Math.max(...gradedPercents) : null;
    const lowestPercent = gradedPercents.length > 0 ? Math.min(...gradedPercents) : null;

    const courseExams = params.examinations.filter((e) => e.courseId === course.id);
    const publishedExamsCount = courseExams.filter((e) => e.status === 'published').length;
    const draftExamsCount = courseExams.filter((e) => e.status !== 'published').length;

    return {
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      assignmentsCount: courseAssigns.length,
      submissionsCount: courseSubs.length,
      gradedCount: gradedPercents.length,
      pendingCount,
      averagePercent,
      highestPercent,
      lowestPercent,
      publishedExamsCount,
      draftExamsCount,
    };
  });
}

/**
 * Generates a UTF-8 BOM-prefixed CSV so Excel and Google Sheets render Amharic Ge'ez text cleanly.
 */
export function buildGradesCsvReport(rows: CourseGradebookRow[]): string {
  const header = [
    'University',
    'Course Code',
    'Course Title',
    'Assignment',
    'Due Date',
    'Student Name',
    'Status',
    'Score',
    'Max Points',
    'Percentage (%)',
    'Instructor Feedback',
  ];
  const lines = [header.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.universityCode,
        row.courseCode,
        row.courseTitle,
        row.assignmentTitle,
        row.dueDateIso,
        row.studentName,
        row.status,
        row.score ?? '',
        row.maxPoints,
        row.percentage ?? '',
        row.feedback,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildExamsSummaryCsvReport(params: {
  courses: Course[];
  examinations: Examination[];
  courseIdFilter?: string;
}): string {
  const filterId = params.courseIdFilter && params.courseIdFilter !== 'all' ? params.courseIdFilter : null;
  const courseMap = new Map(params.courses.map((c) => [c.id, c]));
  const filteredExams = filterId
    ? params.examinations.filter((e) => e.courseId === filterId)
    : params.examinations;

  const header = [
    'Course Code',
    'Course Title',
    'Exam Title',
    'Status',
    'Difficulty',
    'Language',
    'Question Count',
    'Question Types',
  ];
  const lines = [header.map(escapeCsvCell).join(',')];

  for (const exam of filteredExams) {
    const course = courseMap.get(exam.courseId);
    const typeCounts = new Map<string, number>();
    for (const q of exam.questions) {
      const key = q.type || 'mcq';
      typeCounts.set(key, (typeCounts.get(key) ?? 0) + 1);
    }
    const typesSummary = Array.from(typeCounts.entries())
      .map(([type, count]) => `${type}:${count}`)
      .join('; ');

    lines.push(
      [
        course?.code || exam.courseId,
        course?.title || '',
        exam.title,
        exam.status,
        exam.difficulty,
        exam.language,
        exam.questions.length,
        typesSummary,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildTeacherArtifactMarkdown(
  artifact: TeacherAssistantOutput,
  course: Pick<Course, 'code' | 'title'>,
  language: LanguageCode,
): string {
  const lines: string[] = [
    `# ${artifact.title}`,
    '',
    `**Course:** ${course.code} — ${course.title}`,
    `**Type:** ${artifact.artifactType.replace('_', ' ')}`,
    `**Language:** ${
      language === 'am'
        ? 'Amharic (አማርኛ)'
        : language === 'om'
          ? 'Afaan Oromoo'
          : language === 'ti'
            ? 'Tigrinya (ትግርኛ)'
            : 'English'
    }`,
    '',
    '## Overview',
    artifact.overview,
    '',
  ];

  if (artifact.learningOutcomes.length > 0) {
    lines.push('## Learning Outcomes');
    for (const outcome of artifact.learningOutcomes) {
      lines.push(`- ${outcome}`);
    }
    lines.push('');
  }

  if (artifact.sections.length > 0) {
    lines.push(artifact.artifactType === 'lesson_plan' ? '## Lesson Segments' : '## Weekly Schedule');
    for (const sec of artifact.sections) {
      lines.push(`### ${artifact.artifactType === 'lesson_plan' ? 'Segment' : 'Week'} ${sec.week}: ${sec.topic}`);
      if (sec.objectives.length > 0) {
        lines.push('**Objectives:**');
        for (const obj of sec.objectives) lines.push(`- ${obj}`);
      }
      if (sec.activities.length > 0) {
        lines.push('**Activities / Assessments:**');
        for (const act of sec.activities) lines.push(`- ${act}`);
      }
      if (sec.readingRef) {
        lines.push(`**Reference:** ${sec.readingRef}`);
      }
      lines.push('');
    }
  }

  if (artifact.rubricCriteria.length > 0) {
    lines.push('## Grading Rubric Matrix');
    lines.push('');
    for (const item of artifact.rubricCriteria) {
      lines.push(`### ${item.criterion} (${item.weightPercent}%)`);
      lines.push('| Performance Level | Points | Descriptor |');
      lines.push('| --- | ---: | --- |');
      for (const lvl of item.levels) {
        lines.push(`| ${lvl.label} | ${lvl.points} | ${lvl.description.replace(/\|/g, '/')} |`);
      }
      lines.push('');
    }
  }

  if (artifact.citations.length > 0) {
    lines.push('## Grounded Course References');
    for (const cite of artifact.citations) {
      lines.push(`- ${cite}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function makeSafeFileSlug(input: string, fallback = 'report'): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

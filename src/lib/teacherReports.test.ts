import assert from 'node:assert/strict';
import test from 'node:test';
import type { Assignment, Course, Examination, Submission, University } from '../types/academic';
import {
  buildCourseGradebookRows,
  buildExamsSummaryCsvReport,
  buildGradesCsvReport,
  buildTeacherArtifactMarkdown,
  computeCourseGradebookSummary,
  escapeCsvCell,
  makeSafeFileSlug,
  validateTeacherAssistantInput,
} from './teacherReports';

const SAMPLE_UNIVS: University[] = [
  {
    id: 'univ_aau',
    name: 'Addis Ababa University',
    code: 'AAU',
    region: 'Addis Ababa',
    city: 'Addis Ababa',
    status: 'active',
    createdBy: 'admin_1',
  },
];

const SAMPLE_COURSES: Course[] = [
  {
    id: 'course_algo',
    universityId: 'univ_aau',
    departmentId: 'dept_cs',
    code: 'COSC 3021',
    title: 'Data Structures & Algorithms',
    credits: 4,
    semester: 'Year III · Sem I',
    instructorUid: 'tea_1',
    instructorName: 'Dr. Dawit',
    status: 'published',
  },
  {
    id: 'course_db',
    universityId: 'univ_aau',
    departmentId: 'dept_cs',
    code: 'CSIT 3012',
    title: 'Database Systems',
    credits: 4,
    semester: 'Year III · Sem I',
    instructorUid: 'tea_1',
    instructorName: 'Dr. Seid',
    status: 'published',
  },
];

const SAMPLE_ASSIGNMENTS: Assignment[] = [
  {
    id: 'assign_1',
    courseId: 'course_algo',
    universityId: 'univ_aau',
    teacherUid: 'tea_1',
    title: 'Graph Traversal Lab',
    instructions: 'Implement BFS and DFS.',
    dueDateIso: '2026-12-20',
    maxPoints: 20,
    status: 'published',
  },
  {
    id: 'assign_2',
    courseId: 'course_db',
    universityId: 'univ_aau',
    teacherUid: 'tea_1',
    title: 'BCNF Normalization',
    instructions: 'Normalize schema.',
    dueDateIso: '2026-12-22',
    maxPoints: 50,
    status: 'published',
  },
];

const SAMPLE_SUBMISSIONS: Submission[] = [
  {
    id: 'sub_1',
    assignmentId: 'assign_1',
    courseId: 'course_algo',
    universityId: 'univ_aau',
    studentUid: 'stu_1',
    studentName: 'Abebe Bekele',
    content: 'Completed lab.',
    score: 18,
    feedback: 'Clear complexity analysis, well done.',
    status: 'graded',
  },
  {
    id: 'sub_2',
    assignmentId: 'assign_1',
    courseId: 'course_algo',
    universityId: 'univ_aau',
    studentUid: 'stu_2',
    studentName: '=SUM(1,2) Malicious',
    content: 'Pending submission.',
    status: 'submitted',
  },
  {
    id: 'sub_3',
    assignmentId: 'assign_2',
    courseId: 'course_db',
    universityId: 'univ_aau',
    studentUid: 'stu_1',
    studentName: 'Abebe Bekele',
    content: 'Schema attached.',
    score: 40,
    feedback: 'Good decomposition.',
    status: 'graded',
  },
];

const SAMPLE_EXAMS: Examination[] = [
  {
    id: 'exam_1',
    courseId: 'course_algo',
    universityId: 'univ_aau',
    title: 'Midterm Algorithms Check',
    difficulty: 'intermediate',
    language: 'am',
    status: 'published',
    createdByUid: 'tea_1',
    questions: [
      { id: 'q1', type: 'mcq', prompt: 'P1', options: ['A', 'B'], correctAnswer: 'A', explanation: 'E1' },
      { id: 'q2', type: 'short_answer', prompt: 'P2', options: [], correctAnswer: 'Ans', explanation: 'E2' },
    ],
  },
  {
    id: 'exam_2',
    courseId: 'course_algo',
    universityId: 'univ_aau',
    title: 'Final Draft Review',
    difficulty: 'advanced',
    language: 'en',
    status: 'draft',
    createdByUid: 'tea_1',
    questions: [
      { id: 'q3', type: 'true_false', prompt: 'P3', options: ['True', 'False'], correctAnswer: 'True', explanation: 'E3' },
    ],
  },
];

test('escapeCsvCell neutralizes spreadsheet formula prefixes and quotes RFC 4180 delimiters', () => {
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('Hello, "World"\nLine 2'), '"Hello, ""World"" Line 2"');
  assert.equal(escapeCsvCell(null), '');
});

test('buildCourseGradebookRows and computeCourseGradebookSummary respect course scoping and compute stats accurately', () => {
  const rows = buildCourseGradebookRows({
    courses: SAMPLE_COURSES,
    universities: SAMPLE_UNIVS,
    assignments: SAMPLE_ASSIGNMENTS,
    submissions: SAMPLE_SUBMISSIONS,
    courseIdFilter: 'course_algo',
  });
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.studentUid === 'stu_1')?.percentage, 90);
  assert.equal(rows.find((r) => r.studentUid === 'stu_2')?.percentage, null);

  const summary = computeCourseGradebookSummary({
    courses: SAMPLE_COURSES,
    assignments: SAMPLE_ASSIGNMENTS,
    submissions: SAMPLE_SUBMISSIONS,
    examinations: SAMPLE_EXAMS,
    courseIdFilter: 'course_algo',
  });
  assert.equal(summary.length, 1);
  assert.equal(summary[0].submissionsCount, 2);
  assert.equal(summary[0].gradedCount, 1);
  assert.equal(summary[0].pendingCount, 1);
  assert.equal(summary[0].averagePercent, 90);
  assert.equal(summary[0].publishedExamsCount, 1);
  assert.equal(summary[0].draftExamsCount, 1);
});

test('buildGradesCsvReport and buildExamsSummaryCsvReport emit UTF-8 BOM and sanitize formula cells', () => {
  const rows = buildCourseGradebookRows({
    courses: SAMPLE_COURSES,
    universities: SAMPLE_UNIVS,
    assignments: SAMPLE_ASSIGNMENTS,
    submissions: SAMPLE_SUBMISSIONS,
    courseIdFilter: 'course_algo',
  });
  const csv = buildGradesCsvReport(rows);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes("'=SUM(1,2) Malicious"), true);
  assert.equal(csv.includes('90'), true);

  const examCsv = buildExamsSummaryCsvReport({
    courses: SAMPLE_COURSES,
    examinations: SAMPLE_EXAMS,
    courseIdFilter: 'course_algo',
  });
  assert.equal(examCsv.startsWith('\uFEFF'), true);
  assert.equal(examCsv.includes('mcq:1; short_answer:1'), true);
  assert.equal(examCsv.includes('Midterm Algorithms Check'), true);
});

test('buildTeacherArtifactMarkdown formats rubric tables and syllabus schedules cleanly', () => {
  const md = buildTeacherArtifactMarkdown(
    {
      artifactType: 'rubric',
      title: 'Lab Grading Rubric',
      overview: 'Evaluates graph traversal correctness.',
      learningOutcomes: ['Analyze Big-O complexity'],
      sections: [],
      rubricCriteria: [
        {
          criterion: 'Algorithmic Correctness',
          weightPercent: 60,
          levels: [
            { label: 'Excellent', points: 60, description: 'Handles cyclic | disconnected graphs' },
            { label: 'Needs Work', points: 20, description: 'Fails edge cases' },
          ],
        },
      ],
      citations: ['Lecture 4 [Page 12]'],
    },
    { code: 'COSC 3021', title: 'Data Structures & Algorithms' },
    'en',
  );
  assert.equal(md.includes('# Lab Grading Rubric'), true);
  assert.equal(md.includes('| Performance Level | Points | Descriptor |'), true);
  assert.equal(md.includes('Handles cyclic / disconnected graphs'), true);
  assert.equal(md.includes('Lecture 4 [Page 12]'), true);
});

test('validateTeacherAssistantInput and makeSafeFileSlug enforce bounds and safe filenames', () => {
  const bad = validateTeacherAssistantInput({
    courseId: '',
    artifactType: 'syllabus',
    topic: 'Graphs',
    duration: '14 weeks',
  });
  assert.equal(bad.ok, false);

  const clamped = validateTeacherAssistantInput({
    courseId: 'course_algo',
    artifactType: 'rubric',
    topic: 'Lab 2',
    duration: '',
    criteriaCount: 99,
  });
  assert.equal(clamped.ok, true);
  if (clamped.ok) {
    assert.equal(clamped.value.criteriaCount, 8);
    assert.equal(clamped.value.duration, '14 weeks');
  }

  assert.equal(makeSafeFileSlug('COSC 3021: Grades / 2026!'), 'cosc-3021-grades-2026');
  assert.equal(makeSafeFileSlug('አማርኛ', 'grades-report'), 'grades-report');
});

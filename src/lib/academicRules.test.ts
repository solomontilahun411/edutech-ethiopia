import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageCourses,
  canManageInstitutions,
  canViewAuditLogs,
  filterCourses,
  filterDepartments,
  filterExaminationsForQueue,
  formatEnrollmentId,
  normalizeUniversityCode,
  retrieveRelevantMaterials,
  sanitizeMaterialPayload,
  validateAssignmentInput,
  validateCourseInput,
  validateDepartmentInput,
  validateExamQuestionEdit,
  validateExaminationUpdate,
  validateGradeInput,
  validateMaterialInput,
  validateSubmissionInput,
  validateUniversityInput,
} from './academicRules';
import type { Course, Department, Examination, LearningMaterial } from '../types/academic';

test('normalizeUniversityCode enforces uppercase alphanumeric format', () => {
  assert.equal(normalizeUniversityCode(' aau-main 01 '), 'AAU-MAIN_01');
  assert.equal(normalizeUniversityCode('astu!@#'), 'ASTU');
});

test('validateUniversityInput validates required fields cleanly', () => {
  const bad = validateUniversityInput({ name: 'A', code: '!', region: '', city: '' });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.code);

  const good = validateUniversityInput({
    name: 'Addis Ababa University',
    code: 'AAU',
    region: 'Addis Ababa',
    city: 'Addis Ababa',
  });
  assert.equal(good.valid, true);
});

test('validateDepartmentInput and validateCourseInput enforce integrity', () => {
  assert.equal(validateDepartmentInput({ universityId: '', name: 'CS', code: 'CS' }).valid, false);
  assert.equal(validateDepartmentInput({ universityId: 'aau', name: 'Computer Science', code: 'CS' }).valid, true);

  const badCourse = validateCourseInput({
    universityId: 'aau',
    departmentId: 'cs',
    code: 'CS101',
    title: 'Algorithms',
    credits: 20,
    semester: 'Year 2 Sem I',
  });
  assert.equal(badCourse.valid, false);
  assert.ok(badCourse.errors.credits);
});

test('RBAC permission helpers enforce role boundaries', () => {
  assert.equal(canManageInstitutions('student'), false);
  assert.equal(canManageInstitutions('teacher'), false);
  assert.equal(canManageInstitutions('admin'), true);
  assert.equal(canManageInstitutions('super_admin'), true);

  assert.equal(canManageCourses('student'), false);
  assert.equal(canManageCourses('teacher'), true);
  assert.equal(canViewAuditLogs('admin'), false);
  assert.equal(canViewAuditLogs('super_admin'), true);
});

test('filterDepartments filters by college, university, and bilingual search', () => {
  const departments: Department[] = [
    {
      id: 'd_cs',
      universityId: 'univ_wu',
      college: 'College of Informatics',
      collegeAm: 'የኢንፎርማቲክስ ኮሌጅ',
      name: 'Computer Science',
      nameAm: 'ኮምፒውተር ሳይንስ',
      code: 'COSC',
      status: 'active',
      createdBy: 'system',
    },
    {
      id: 'd_bio',
      universityId: 'univ_uog',
      college: 'College of Natural & Computational Sciences',
      collegeAm: 'የተፈጥሮ እና ኮምፒውቴሽናል ሳይንስ ኮሌጅ',
      name: 'Biology',
      nameAm: 'ባዮሎጂ',
      code: 'BIOL',
      status: 'active',
      createdBy: 'system',
    },
  ];

  assert.equal(filterDepartments({ departments, college: 'College of Informatics' }).length, 1);
  assert.equal(filterDepartments({ departments, search: 'ባዮሎጂ' }).length, 1);
  assert.equal(filterDepartments({ departments, universityId: 'univ_wu' }).length, 1);
});

test('filterCourses supports English, Amharic Ge-ez script, and college filtering', () => {
  const courses: Course[] = [
    {
      id: 'c1',
      universityId: 'u_aau',
      departmentId: 'd_cs',
      code: 'COSC3021',
      title: 'Data Structures and Algorithms',
      titleAm: 'የውሂብ መዋቅር እና አልጎሪዝም',
      credits: 4,
      semester: '2026 Sem I',
      instructorUid: 't1',
      instructorName: 'Dr. Abebe Bikila',
      status: 'published',
    },
    {
      id: 'c2',
      universityId: 'u_ju',
      departmentId: 'd_med',
      code: 'MED201',
      title: 'Human Anatomy',
      titleAm: 'የሰውነት አናቶሚ',
      credits: 5,
      semester: '2026 Sem I',
      instructorUid: 't2',
      instructorName: 'Dr. Tigist Hailu',
      status: 'published',
    },
  ];
  const deptCollegeMap = new Map<string, string>([
    ['d_cs', 'College of Informatics'],
    ['d_med', 'College of Medicine & Health Sciences'],
  ]);

  assert.equal(filterCourses({ courses, search: 'አልጎሪዝም' }).length, 1);
  assert.equal(filterCourses({ courses, universityId: 'u_ju' }).length, 1);
  assert.equal(
    filterCourses({
      courses,
      college: 'College of Medicine & Health Sciences',
      departmentCollegeMap: deptCollegeMap,
    }).length,
    1,
  );
  assert.equal(formatEnrollmentId('uid-1', 'c1'), 'uid-1_c1');
});

test('retrieveRelevantMaterials isolates strictly by courseId', () => {
  const materials: LearningMaterial[] = [
    {
      id: 'm1',
      courseId: 'c1',
      universityId: 'u_aau',
      title: 'Binary Trees Lecture',
      type: 'lecture_note',
      contentText: 'Binary search trees maintain sorted order.',
      pageCount: 12,
      authorUid: 't1',
    },
    {
      id: 'm2',
      courseId: 'c2',
      universityId: 'u_ju',
      title: 'Confidential Exam Key',
      type: 'reading',
      contentText: 'Binary trees secret question answer.',
      pageCount: 2,
      authorUid: 't2',
    },
  ];

  const retrieved = retrieveRelevantMaterials({
    query: 'binary trees',
    materials,
    courseId: 'c1',
  });
  assert.equal(retrieved.length, 1);
  assert.equal(retrieved[0].id, 'm1');
});

test('validateMaterialInput and sanitizeMaterialPayload enforce Firestore bounds', () => {
  const invalid = validateMaterialInput({
    courseId: 'c1',
    title: 'A',
    type: 'lecture_note',
    contentText: '',
    pageCount: 0,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.contentText);
  assert.ok(invalid.errors.pageCount);

  const sanitized = sanitizeMaterialPayload({
    courseId: ' c1 ',
    universityId: ' u_aau ',
    title: '  Graph Algorithms Lecture 5  ',
    titleAm: '  የግራፍ አልጎሪዝም ክፍል 5  ',
    type: 'lecture_note',
    contentText: `Dijkstra shortest path\u0000 ${'x'.repeat(16000)}`,
    pageCount: 999,
  });

  assert.equal(sanitized.courseId, 'c1');
  assert.equal(sanitized.universityId, 'u_aau');
  assert.equal(sanitized.title, 'Graph Algorithms Lecture 5');
  assert.equal(sanitized.titleAm, 'የግራፍ አልጎሪዝም ክፍል 5');
  assert.equal(sanitized.contentText.length, 15000);
  assert.equal(sanitized.pageCount, 500);

  const valid = validateMaterialInput(sanitized);
  assert.equal(valid.valid, true);
});

test('validateAssignmentInput, validateSubmissionInput, and validateGradeInput enforce coursework constraints', () => {
  const badAssign = validateAssignmentInput({
    courseId: '',
    title: 'A',
    instructions: 'x',
    dueDateIso: 'bad',
    maxPoints: 2000,
    status: 'invalid',
  });
  assert.equal(badAssign.valid, false);
  assert.ok(badAssign.errors.courseId);
  assert.ok(badAssign.errors.title);
  assert.ok(badAssign.errors.instructions);
  assert.ok(badAssign.errors.dueDateIso);
  assert.ok(badAssign.errors.maxPoints);
  assert.ok(badAssign.errors.status);

  const goodAssign = validateAssignmentInput({
    courseId: 'course_cosc_3021',
    title: 'AVL Tree Balancing Lab',
    titleAm: 'የAVL ዛፍ ማመጣጠን',
    instructions: 'Trace single and double rotations across 5 keys.',
    dueDateIso: '2026-12-28',
    maxPoints: 100,
    status: 'published',
  });
  assert.equal(goodAssign.valid, true);

  assert.equal(validateSubmissionInput({ assignmentId: 'a1', content: '   ' }).valid, false);
  assert.equal(validateSubmissionInput({ assignmentId: 'a1', content: 'Balanced tree proof.' }).valid, true);

  const badGrade = validateGradeInput({ score: 105, maxPoints: 100, feedback: 'Over max' });
  assert.equal(badGrade.valid, false);
  assert.ok(badGrade.errors.score);

  assert.equal(validateGradeInput({ score: 46, maxPoints: 50, feedback: 'Well derived.' }).valid, true);
});

test('preview coursework and notification seed collections link to valid seeded courses', async () => {
  const {
    SEED_ASSIGNMENTS,
    SEED_COURSES,
    SEED_LEARNING_PROGRESS,
    SEED_NOTIFICATIONS,
    SEED_PREVIEW_ENROLLMENTS,
    SEED_SUBMISSIONS,
  } = await import('./seedData');

  const courseIds = new Set(SEED_COURSES.map((c) => c.id));
  const assignmentIds = new Set(SEED_ASSIGNMENTS.map((a) => a.id));

  assert.ok(SEED_ASSIGNMENTS.length >= 4);
  for (const a of SEED_ASSIGNMENTS) {
    assert.ok(courseIds.has(a.courseId), `Missing course for assignment ${a.id}`);
    assert.equal(
      validateAssignmentInput({
        courseId: a.courseId,
        title: a.title,
        titleAm: a.titleAm,
        instructions: a.instructions,
        dueDateIso: a.dueDateIso,
        maxPoints: a.maxPoints,
        status: a.status,
      }).valid,
      true,
    );
  }

  for (const s of SEED_SUBMISSIONS) {
    assert.ok(assignmentIds.has(s.assignmentId), `Missing assignment for submission ${s.id}`);
    assert.ok(courseIds.has(s.courseId), `Missing course for submission ${s.id}`);
  }

  for (const lp of SEED_LEARNING_PROGRESS) {
    assert.ok(courseIds.has(lp.courseId), `Missing course for learning progress ${lp.id}`);
  }
  assert.ok(SEED_PREVIEW_ENROLLMENTS.length >= 2);
  assert.ok(SEED_NOTIFICATIONS.some((n) => !n.isRead));
});

test('campus visuals map cleanly to unique seeded universities', async () => {
  const { existsSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { SEED_UNIVERSITIES } = await import('./seedData');
  const { UNIVERSITY_CAMPUS_IMAGES, getUniversityCampusVisual } = await import('./campusImages');

  const ids = new Set(SEED_UNIVERSITIES.map((u) => u.id));
  const codes = new Set(SEED_UNIVERSITIES.map((u) => u.code));
  assert.equal(ids.size, SEED_UNIVERSITIES.length);
  assert.equal(codes.size, SEED_UNIVERSITIES.length);

  for (const [code, visual] of Object.entries(UNIVERSITY_CAMPUS_IMAGES)) {
    assert.ok(codes.has(code), `Missing seeded university for campus image code ${code}`);
    const diskPath = visual.src.startsWith('/assets/')
      ? resolve(process.cwd(), 'public', visual.src.slice(1))
      : resolve(process.cwd(), visual.src.slice(1));
    assert.ok(existsSync(diskPath), `Missing campus asset on disk: ${diskPath}`);
  }

  const withPhotos = SEED_UNIVERSITIES.filter((u) => Boolean(getUniversityCampusVisual(u)));
  assert.ok(withPhotos.length >= 20, `Expected at least 20 photo-mapped universities, got ${withPhotos.length}`);
});

test('validateExamQuestionEdit, validateExaminationUpdate, and filterExaminationsForQueue enforce approval gates', () => {
  const badQ = validateExamQuestionEdit({
    id: 'q1',
    type: 'mcq',
    prompt: 'Hi',
    options: ['Only one'],
    correctAnswer: 'Missing',
    explanation: '',
  });
  assert.equal(badQ.valid, false);
  assert.ok(badQ.errors.prompt);
  assert.ok(badQ.errors.options);
  assert.ok(badQ.errors.correctAnswer);

  const validQ = {
    id: 'q1',
    type: 'mcq',
    prompt: 'What is the time complexity of Dijkstra with a binary heap?',
    options: ['O((V + E) log V)', 'O(V^3)', 'O(1)', 'O(log V)'],
    correctAnswer: 'O((V + E) log V)',
    explanation: 'Priority queue extract-min and relax operations dominate.',
  };
  assert.equal(validateExamQuestionEdit(validQ).valid, true);

  assert.equal(
    validateExaminationUpdate({
      title: 'Midterm Assessment',
      questions: [validQ],
      status: 'approved',
    }).valid,
    true,
  );
  assert.equal(
    validateExaminationUpdate({
      title: 'X',
      questions: [],
      status: 'bad_status',
    }).valid,
    false,
  );

  const exams: Examination[] = [
    {
      id: 'e_draft',
      courseId: 'c1',
      universityId: 'u_aau',
      title: 'Draft Midterm',
      difficulty: 'intermediate',
      language: 'en',
      status: 'draft',
      createdByUid: 't1',
      questions: [validQ],
    },
    {
      id: 'e_approved',
      courseId: 'c1',
      universityId: 'u_aau',
      title: 'Approved Quiz',
      difficulty: 'introductory',
      language: 'en',
      status: 'approved',
      createdByUid: 't1',
      questions: [validQ],
    },
    {
      id: 'e_pub',
      courseId: 'c1',
      universityId: 'u_aau',
      title: 'Published Practice',
      difficulty: 'advanced',
      language: 'en',
      status: 'published',
      createdByUid: 't1',
      questions: [validQ],
    },
  ];

  // Students only ever see published exams regardless of filter
  assert.deepEqual(
    filterExaminationsForQueue({ examinations: exams, role: 'student', statusFilter: 'all' }).map((e) => e.id),
    ['e_pub'],
  );
  // Teachers see draft/approved/published in their queue
  assert.deepEqual(
    filterExaminationsForQueue({ examinations: exams, role: 'teacher', statusFilter: 'draft' }).map((e) => e.id),
    ['e_draft'],
  );
  assert.equal(filterExaminationsForQueue({ examinations: exams, role: 'admin', statusFilter: 'all' }).length, 3);
});



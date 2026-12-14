import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApiApp, type ApiAppDeps } from './app';
import type { DecodedFirebaseUser, StoredProfileMeta } from './security';
import { AsyncTaskQueue } from './taskQueue';
import type { Assignment, AuditLogEntry, Course, LearningMaterial, NotificationRecord, Submission } from '../types/academic';

const MOCK_USERS: Record<string, { decoded: DecodedFirebaseUser; meta: StoredProfileMeta }> = {
  'token-student-enrolled': {
    decoded: { uid: 'stu_1', email: 'stu1@aau.edu.et', emailVerified: true },
    meta: { role: 'student', universityId: 'univ_aau', status: 'active' },
  },
  'token-student-unenrolled': {
    decoded: { uid: 'stu_2', email: 'stu2@aau.edu.et', emailVerified: true },
    meta: { role: 'student', universityId: 'univ_aau', status: 'active' },
  },
  'token-teacher-aau': {
    decoded: { uid: 'tea_aau', email: 'tea@aau.edu.et', emailVerified: true },
    meta: { role: 'teacher', universityId: 'univ_aau', status: 'active' },
  },
  'token-teacher-ju': {
    decoded: { uid: 'tea_ju', email: 'tea@ju.edu.et', emailVerified: true },
    meta: { role: 'teacher', universityId: 'univ_ju', status: 'active' },
  },
  'token-super-admin': {
    decoded: { uid: 'super_1', email: 'solomontilahun411@gmail.com', emailVerified: true },
    meta: { role: 'super_admin', universityId: '', status: 'active' },
  },
};

const MOCK_COURSES: Record<string, Pick<Course, 'id' | 'universityId' | 'code' | 'title'>> = {
  course_aau_algo: {
    id: 'course_aau_algo',
    universityId: 'univ_aau',
    code: 'COSC3021',
    title: 'Data Structures & Algorithms',
  },
};

const MOCK_ASSIGNMENT: Assignment = {
  id: 'assign_1',
  courseId: 'course_aau_algo',
  universityId: 'univ_aau',
  teacherUid: 'tea_aau',
  title: 'Dijkstra Lab 1',
  instructions: 'Implement shortest paths using priority queues.',
  dueDateIso: '2026-12-20T23:59:00Z',
  maxPoints: 100,
  status: 'published',
};

const MOCK_SUBMISSION: Submission = {
  id: 'assign_1_stu_1',
  assignmentId: 'assign_1',
  courseId: 'course_aau_algo',
  universityId: 'univ_aau',
  studentUid: 'stu_1',
  studentName: 'Student One',
  content: 'Submitted lab report and time complexity analysis.',
  status: 'submitted',
};

const MOCK_MATERIALS: LearningMaterial[] = [
  {
    id: 'mat_1',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    title: 'Graph Algorithms Notes',
    type: 'lecture_note',
    contentText: 'Dijkstra shortest paths.',
    pageCount: 5,
    authorUid: 'tea_aau',
  },
];

const MOCK_NOTIFICATIONS: NotificationRecord[] = [
  {
    id: 'notif_1',
    recipientUid: 'stu_1',
    universityId: 'univ_aau',
    title: 'Assignment Published',
    body: 'Dijkstra Lab 1 is ready.',
    type: 'assignment',
    isRead: false,
  },
];

const MOCK_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'log_1',
    actorUid: 'super_1',
    actorEmail: 'solomontilahun411@gmail.com',
    actorRole: 'super_admin',
    action: 'SEED_ETHIOPIAN_CATALOG',
    targetType: 'platform',
    targetId: 'catalog',
    details: 'Seeded catalog',
  },
];

async function withModularTestServer(
  overrides: Partial<ApiAppDeps>,
  run: (baseUrl: string, taskQueue: AsyncTaskQueue) => Promise<void>,
): Promise<void> {
  const taskQueue = overrides.taskQueue ?? new AsyncTaskQueue(100);
  const app = createApiApp({
    taskQueue,
    verifyIdToken: async (token) => {
      const entry = MOCK_USERS[token];
      if (!entry) throw new Error('Invalid token');
      return entry.decoded;
    },
    fetchUserMeta: async (uid) => {
      const entry = Object.values(MOCK_USERS).find((u) => u.decoded.uid === uid);
      if (!entry) throw new Error('User not found');
      return entry.meta;
    },
    fetchCourse: async (courseId) => MOCK_COURSES[courseId] ?? null,
    checkEnrollment: async (uid, courseId) => uid === 'stu_1' && courseId === 'course_aau_algo',
    fetchCourseMaterials: async () => MOCK_MATERIALS,
    listCourseAssignments: async () => [MOCK_ASSIGNMENT],
    getAssignment: async (id) => (id === 'assign_1' ? MOCK_ASSIGNMENT : null),
    createAssignment: async (_caller, _course, _payload) => ({ id: 'assign_created_1' }),
    submitAssignment: async (caller, assignment) => ({ id: `${assignment.id}_${caller.uid}` }),
    getSubmission: async (id) => (id === MOCK_SUBMISSION.id ? MOCK_SUBMISSION : null),
    gradeSubmission: async () => ({ ok: true, status: 200 }),
    listNotifications: async (uid) => MOCK_NOTIFICATIONS.filter((n) => n.recipientUid === uid),
    markNotificationRead: async () => ({ ok: true, status: 200 }),
    listAuditLogs: async () => MOCK_AUDIT_LOGS,
    createEnrollment: async (caller, course) => ({ id: `${caller.uid}_${course.id}` }),
    listMyEnrollments: async (uid) =>
      uid === 'stu_1'
        ? [
            {
              id: 'stu_1_course_aau_algo',
              studentUid: 'stu_1',
              studentEmail: 'stu1@aau.edu.et',
              studentName: 'Student One',
              courseId: 'course_aau_algo',
              universityId: 'univ_aau',
              status: 'active',
              progressPercent: 40,
            },
          ]
        : [],
    ...overrides,
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${addr.port}`, taskQueue);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('catalog endpoints require auth, support filtering, and enforce enrollment creation', async () => {
  await withModularTestServer({}, async (baseUrl) => {
    const unauth = await fetch(`${baseUrl}/api/catalog/universities`);
    assert.equal(unauth.status, 401);

    const univs = await fetch(`${baseUrl}/api/catalog/universities`, {
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(univs.status, 200);
    const univJson = (await univs.json()) as { count: number };
    assert.ok(univJson.count >= 1);

    const badDeptFilter = await fetch(`${baseUrl}/api/catalog/departments?universityId=../bad`, {
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(badDeptFilter.status, 400);

    const enroll = await fetch(`${baseUrl}/api/catalog/enrollments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student-unenrolled',
      },
      body: JSON.stringify({ courseId: 'course_aau_algo', studentName: 'Abebe Kebede' }),
    });
    assert.equal(enroll.status, 201);
    const enrollData = (await enroll.json()) as { id: string; status: string };
    assert.equal(enrollData.id, 'stu_2_course_aau_algo');
    assert.equal(enrollData.status, 'active');
  });
});

test('academic coursework, grading, notifications, audit logs, and task queue enforce tenant RBAC', async () => {
  await withModularTestServer({}, async (baseUrl, taskQueue) => {
    // Unenrolled student blocked from course materials and assignments
    const unenrolledMats = await fetch(`${baseUrl}/api/courses/course_aau_algo/materials`, {
      headers: { Authorization: 'Bearer token-student-unenrolled' },
    });
    assert.equal(unenrolledMats.status, 403);

    const unenrolledAssign = await fetch(`${baseUrl}/api/courses/course_aau_algo/assignments`, {
      headers: { Authorization: 'Bearer token-student-unenrolled' },
    });
    assert.equal(unenrolledAssign.status, 403);

    // Enrolled student reads materials, assignments, and submits work
    const enrolledAssign = await fetch(`${baseUrl}/api/courses/course_aau_algo/assignments`, {
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(enrolledAssign.status, 200);

    const studentSubmit = await fetch(`${baseUrl}/api/assignments/assign_1/submissions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student-enrolled',
      },
      body: JSON.stringify({ content: 'My completed Dijkstra implementation.' }),
    });
    assert.equal(studentSubmit.status, 201);

    // Student blocked from creating assignments or grading submissions
    const studentCreateAssign = await fetch(`${baseUrl}/api/courses/course_aau_algo/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student-enrolled',
      },
      body: JSON.stringify({
        title: 'Unauthorized Lab',
        instructions: 'Nope',
        dueDateIso: '2026-12-25T00:00:00Z',
        maxPoints: 50,
      }),
    });
    assert.equal(studentCreateAssign.status, 403);

    // Cross-university teacher blocked from creating assignment or grading
    const crossTeacherGrade = await fetch(`${baseUrl}/api/submissions/assign_1_stu_1/grade`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-teacher-ju',
      },
      body: JSON.stringify({ score: 90, feedback: 'Good' }),
    });
    assert.equal(crossTeacherGrade.status, 403);

    // Same-university teacher creates assignment and grades submission
    const aauTeacherCreate = await fetch(`${baseUrl}/api/courses/course_aau_algo/assignments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-teacher-aau',
      },
      body: JSON.stringify({
        title: 'Graph Coloring Homework',
        instructions: 'Prove greedy bound.',
        dueDateIso: '2026-12-30T23:59:00Z',
        maxPoints: 100,
        status: 'published',
      }),
    });
    assert.equal(aauTeacherCreate.status, 201);

    const aauTeacherGrade = await fetch(`${baseUrl}/api/submissions/assign_1_stu_1/grade`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-teacher-aau',
      },
      body: JSON.stringify({ score: 95, feedback: 'Clean complexity proof.' }),
    });
    assert.equal(aauTeacherGrade.status, 200);

    // Notifications read & mark read
    const notifs = await fetch(`${baseUrl}/api/notifications/me`, {
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(notifs.status, 200);

    const markRead = await fetch(`${baseUrl}/api/notifications/notif_1/read`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(markRead.status, 200);

    // Audit logs strictly super_admin only
    const teacherAudit = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: { Authorization: 'Bearer token-teacher-aau' },
    });
    assert.equal(teacherAudit.status, 403);

    const superAudit = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: { Authorization: 'Bearer token-super-admin' },
    });
    assert.equal(superAudit.status, 200);

    // Background task owner isolation
    const task = taskQueue.enqueue('stu_1', 'pdf_index', async () => ({ indexed: true }));
    const ownerCheck = await fetch(`${baseUrl}/api/tasks/${task.id}`, {
      headers: { Authorization: 'Bearer token-student-enrolled' },
    });
    assert.equal(ownerCheck.status, 200);

    const otherUserCheck = await fetch(`${baseUrl}/api/tasks/${task.id}`, {
      headers: { Authorization: 'Bearer token-student-unenrolled' },
    });
    assert.equal(otherUserCheck.status, 403);
  });
});

test('semantic search and AI tutor use hybrid vector ranking while enforcing course isolation', async () => {
  await withModularTestServer(
    {
      embedTexts: async (texts) => texts.map((_, idx) => (idx === 0 ? [1, 0] : [0.95, 0.05])),
      runTutorAi: async (input) => ({
        answer: `Grounded answer for ${input.courseCode}`,
        agentUsed: 'AI Tutor Agent',
        citations: ['Graph Algorithms Notes [Page 1]'],
        evaluationStatus: 'verified',
        followUpPrompts: ['Next question?'],
      }),
    },
    async (baseUrl) => {
      const deniedSearch = await fetch(`${baseUrl}/api/ai/semantic-search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-student-unenrolled',
        },
        body: JSON.stringify({ courseId: 'course_aau_algo', query: 'shortest path routing' }),
      });
      assert.equal(deniedSearch.status, 403);

      const allowedSearch = await fetch(`${baseUrl}/api/ai/semantic-search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-student-enrolled',
        },
        body: JSON.stringify({ courseId: 'course_aau_algo', query: 'shortest path routing', limit: 3 }),
      });
      assert.equal(allowedSearch.status, 200);
      const searchJson = (await allowedSearch.json()) as {
        retrievalMode: string;
        passages: { title: string; retrievalMode: string }[];
      };
      assert.equal(searchJson.retrievalMode, 'semantic-hybrid');
      assert.ok(searchJson.passages.length >= 1);
      assert.equal(searchJson.passages[0].retrievalMode, 'semantic-hybrid');

      const tutorRes = await fetch(`${baseUrl}/api/ai/tutor`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-student-enrolled',
        },
        body: JSON.stringify({
          courseId: 'course_aau_algo',
          message: 'Give me a practice quiz on shortest path routing',
          language: 'en',
          checkpointState: {
            threadId: 'stu_1_course_aau_algo',
            courseId: 'course_aau_algo',
            currentStep: 'explain',
            activeAgent: 'AI Tutor Agent',
            coveredConcepts: ['Greedy Relaxation'],
            turnCount: 1,
          },
        }),
      });
      assert.equal(tutorRes.status, 200);
      const tutorJson = (await tutorRes.json()) as {
        retrievalMode: string;
        groundedPassages: { title: string }[];
        checkpointState?: { currentStep: string; turnCount: number; coveredConcepts: string[] };
      };
      assert.equal(tutorJson.retrievalMode, 'semantic-hybrid');
      assert.ok(tutorJson.groundedPassages.length >= 1);
      assert.equal(tutorJson.checkpointState?.currentStep, 'practice');
      assert.equal(tutorJson.checkpointState?.turnCount, 2);
      assert.ok(tutorJson.checkpointState?.coveredConcepts.includes('Greedy Relaxation'));
    },
  );
});

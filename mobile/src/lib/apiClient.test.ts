import assert from 'node:assert/strict';
import test from 'node:test';
import { createEduTechApiClient, EduTechApiError, normalizeBaseUrl } from './apiClient';

test('normalizeBaseUrl strips trailing slashes and falls back when empty', () => {
  assert.equal(normalizeBaseUrl('https://edutech-ethiopia.onrender.com///'), 'https://edutech-ethiopia.onrender.com');
  assert.equal(normalizeBaseUrl('   '), 'https://edutech-ethiopia.onrender.com');
});

test('getHealth calls public /api/health without requiring Bearer auth', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = createEduTechApiClient({
    baseUrl: 'https://example.org/',
    getIdToken: async () => null,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ ok: true, service: 'edutech-ethiopia', timestamp: '2026-12-16T00:00:00Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const health = await client.getHealth();
  assert.equal(health.ok, true);
  assert.equal(calls[0]?.url, 'https://example.org/api/health');
  const headers = (calls[0]?.init?.headers || {}) as Record<string, string>;
  assert.equal(headers.Authorization, undefined);
});

test('protected catalog and assignment calls attach Bearer token and query parameters', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = createEduTechApiClient({
    baseUrl: 'https://edutech-ethiopia.onrender.com',
    getIdToken: async () => 'firebase-id-token-123',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.includes('/api/catalog/courses')) {
        return new Response(
          JSON.stringify({
            courses: [
              {
                id: 'course_cosc3021',
                universityId: 'uni_aau',
                departmentId: 'dept_cs',
                code: 'COSC 3021',
                title: 'Distributed Systems',
                credits: 3,
                semester: 'Semester I',
                instructorName: 'Dr. Abebe',
                status: 'published',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ assignments: [] }), { status: 200 });
    },
  });

  const courses = await client.listCourses({ universityId: 'uni_aau', departmentId: 'dept_cs' });
  assert.equal(courses.length, 1);
  assert.equal(courses[0].code, 'COSC 3021');
  assert.equal(
    calls[0]?.url,
    'https://edutech-ethiopia.onrender.com/api/catalog/courses?universityId=uni_aau&departmentId=dept_cs',
  );
  assert.equal(
    ((calls[0]?.init?.headers || {}) as Record<string, string>).Authorization,
    'Bearer firebase-id-token-123',
  );

  await client.listCourseAssignments('course/with space');
  assert.equal(
    calls[1]?.url,
    'https://edutech-ethiopia.onrender.com/api/courses/course%2Fwith%20space/assignments',
  );
});

test('AI tutor, exam generation, and grading send typed payloads and surface retryable errors', async () => {
  const client = createEduTechApiClient({
    baseUrl: 'https://edutech-ethiopia.onrender.com',
    getIdToken: async () => 'token-abc',
    fetchImpl: async (url) => {
      if (url.endsWith('/api/ai/tutor')) {
        return new Response(
          JSON.stringify({
            answer: 'Raft elects a leader using randomized election timeouts.',
            agentUsed: 'tutor',
            citations: ['Lecture 4 [Page 12]'],
            evaluationStatus: 'verified',
            followUpPrompts: ['How does Raft handle split votes?'],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/ai/grade-exam')) {
        return new Response(
          JSON.stringify({ error: 'Rate limit exceeded', retryable: true }),
          { status: 429 },
        );
      }
      return new Response(
        JSON.stringify({
          title: 'Distributed Systems Check',
          questions: [
            {
              id: 'q1',
              type: 'mcq',
              prompt: 'What prevents split votes in Raft?',
              options: ['Randomized election timeouts', 'Fixed timers'],
              correctAnswer: 'Randomized election timeouts',
              explanation: 'Random timers reduce simultaneous candidate collisions.',
            },
          ],
        }),
        { status: 200 },
      );
    },
  });

  const tutorRes = await client.askTutor({
    courseId: 'course_cosc3021',
    language: 'en',
    message: 'Explain Raft leader election.',
  });
  assert.equal(tutorRes.evaluationStatus, 'verified');
  assert.equal(tutorRes.citations[0], 'Lecture 4 [Page 12]');

  const examRes = await client.generateExam({
    courseId: 'course_cosc3021',
    difficulty: 'intermediate',
    language: 'en',
    count: 2,
  });
  assert.equal(examRes.questions.length, 1);

  await assert.rejects(
    () =>
      client.gradeExam({
        courseId: 'course_cosc3021',
        language: 'en',
        questions: examRes.questions,
        answers: { q1: 'Randomized election timeouts' },
      }),
    (err: unknown) =>
      err instanceof EduTechApiError &&
      err.status === 429 &&
      err.retryable === true &&
      err.message === 'Rate limit exceeded',
  );
});

test('missing Firebase ID token throws 401 EduTechApiError before hitting network', async () => {
  let fetchCalled = false;
  const client = createEduTechApiClient({
    getIdToken: async () => null,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });

  await assert.rejects(
    () => client.listUniversities(),
    (err: unknown) => err instanceof EduTechApiError && err.status === 401,
  );
  assert.equal(fetchCalled, false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment, Course, Examination, LearningMaterial } from '../types/academic';
import {
  buildOfflineStudyPack,
  exportStudyPackMarkdown,
  getOfflineStudyPack,
  loadOfflineStudyPacks,
  removeOfflineStudyPack,
  saveOfflineStudyPack,
  type KeyValueStorage,
} from './offlineStudyPacks';

function createMemoryStorage(): KeyValueStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

const SAMPLE_COURSE: Course = {
  id: 'course_aau_algo',
  universityId: 'univ_aau',
  departmentId: 'dept_aau_cs',
  code: 'COSC3021',
  title: 'Data Structures & Algorithms',
  titleAm: 'የዳታ መዋቅሮች እና አልጎሪዝሞች',
  credits: 4,
  semester: 'Year II · Sem I',
  instructorUid: 'tea_1',
  instructorName: 'Dr. Dawit Bekele',
  status: 'published',
};

const SAMPLE_MATERIALS: LearningMaterial[] = [
  {
    id: 'mat_1',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    title: 'Dijkstra Shortest Paths',
    type: 'lecture_note',
    contentText: 'Greedy relaxation on non-negative edge weights.',
    pageCount: 6,
    authorUid: 'tea_1',
  },
  {
    id: 'mat_other',
    courseId: 'course_ju_med',
    universityId: 'univ_ju',
    title: 'Other Course Note',
    type: 'lecture_note',
    contentText: 'Should never be cached for COSC3021.',
    pageCount: 2,
    authorUid: 'tea_2',
  },
];

const SAMPLE_ASSIGNMENTS: Assignment[] = [
  {
    id: 'a_pub',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    teacherUid: 'tea_1',
    title: 'Lab 1',
    instructions: 'Implement BFS and Dijkstra.',
    dueDateIso: '2026-12-28',
    maxPoints: 100,
    status: 'published',
  },
  {
    id: 'a_draft',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    teacherUid: 'tea_1',
    title: 'Unreleased Midterm Lab',
    instructions: 'Hidden draft.',
    dueDateIso: '2026-12-30',
    maxPoints: 50,
    status: 'draft',
  },
];

const SAMPLE_EXAMS: Examination[] = [
  {
    id: 'ex_pub',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    title: 'Published Graph Quiz',
    difficulty: 'intermediate',
    language: 'en',
    status: 'published',
    createdByUid: 'tea_1',
    questions: [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'What edge weight constraint does Dijkstra require?',
        options: ['Non-negative', 'Negative allowed'],
        correctAnswer: 'Non-negative',
        explanation: 'Greedy choice breaks with negative weights.',
      },
    ],
  },
  {
    id: 'ex_draft',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    title: 'Secret Instructor Final Draft',
    difficulty: 'advanced',
    language: 'en',
    status: 'draft',
    createdByUid: 'tea_1',
    questions: [],
  },
];

test('buildOfflineStudyPack enforces course scoping and student published-only isolation', () => {
  const studentPack = buildOfflineStudyPack({
    course: SAMPLE_COURSE,
    universityName: 'Addis Ababa University',
    materials: SAMPLE_MATERIALS,
    assignments: SAMPLE_ASSIGNMENTS,
    examinations: SAMPLE_EXAMS,
    role: 'student',
    savedAt: '2026-12-14T09:00:00Z',
  });

  assert.equal(studentPack.materials.length, 1);
  assert.equal(studentPack.materials[0].id, 'mat_1');
  assert.equal(studentPack.assignments.length, 1);
  assert.equal(studentPack.assignments[0].id, 'a_pub');
  assert.equal(studentPack.examinations.length, 1);
  assert.equal(studentPack.examinations[0].id, 'ex_pub');
  assert.ok(studentPack.estimatedBytes > 100);

  const teacherPack = buildOfflineStudyPack({
    course: SAMPLE_COURSE,
    universityName: 'Addis Ababa University',
    materials: SAMPLE_MATERIALS,
    assignments: SAMPLE_ASSIGNMENTS,
    examinations: SAMPLE_EXAMS,
    role: 'teacher',
    savedAt: '2026-12-14T09:00:00Z',
  });
  assert.equal(teacherPack.examinations.length, 2);
});

test('offlineStudyPacks persists, loads, and removes packs cleanly', () => {
  const storage = createMemoryStorage();
  const pack = buildOfflineStudyPack({
    course: SAMPLE_COURSE,
    universityName: 'Addis Ababa University',
    materials: SAMPLE_MATERIALS,
    assignments: SAMPLE_ASSIGNMENTS,
    examinations: SAMPLE_EXAMS,
    role: 'student',
    savedAt: '2026-12-14T09:00:00Z',
  });

  saveOfflineStudyPack(pack, storage);
  assert.equal(loadOfflineStudyPacks(storage).length, 1);
  assert.equal(getOfflineStudyPack('course_aau_algo', storage)?.courseCode, 'COSC3021');

  const md = exportStudyPackMarkdown(pack, 'am');
  assert.match(md, /COSC3021/);
  assert.match(md, /Dijkstra Shortest Paths/);
  assert.match(md, /Published Graph Quiz/);

  const remaining = removeOfflineStudyPack('course_aau_algo', storage);
  assert.equal(remaining.length, 0);
  assert.equal(getOfflineStudyPack('course_aau_algo', storage), null);
});

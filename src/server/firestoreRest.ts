import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { SEED_COURSES, SEED_DEPARTMENTS, SEED_MATERIALS, SEED_UNIVERSITIES } from '../lib/seedData';
import type {
  Assignment,
  AuditLogEntry,
  Course,
  Department,
  Enrollment,
  LearningMaterial,
  MaterialChunk,
  NotificationRecord,
  Submission,
  University,
  UserRole,
} from '../types/academic';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  isValidResourceId,
  type AuthenticatedCaller,
  type DecodedFirebaseUser,
  type StoredProfileMeta,
} from './security';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);

const FIRESTORE_PROJECT_BASE = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/${FIRESTORE_PROJECT_BASE}`;

export interface FirestoreValue {
  stringValue?: string;
  integerValue?: string | number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
}

export interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

function readStringField(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function readOptionalStringField(fields: Record<string, FirestoreValue> | undefined, key: string): string | undefined {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function readIntField(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = 0): number {
  const raw = fields?.[key]?.integerValue;
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readOptionalIntField(fields: Record<string, FirestoreValue> | undefined, key: string): number | undefined {
  const raw = fields?.[key]?.integerValue;
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readBoolField(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = false): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

function readStringArrayField(fields: Record<string, FirestoreValue> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => (typeof v.stringValue === 'string' ? v.stringValue : '')).filter(Boolean);
}

function readTimestampField(fields: Record<string, FirestoreValue> | undefined, key: string): string | undefined {
  const val = fields?.[key]?.timestampValue;
  return typeof val === 'string' ? val : undefined;
}

async function runStructuredQuery(
  collectionId: string,
  idToken: string,
  options?: {
    filters?: { fieldPath: string; value: FirestoreValue }[];
    limitCount?: number;
  },
): Promise<FirestoreDocument[]> {
  const filters = options?.filters ?? [];
  const where =
    filters.length === 1
      ? {
          fieldFilter: {
            field: { fieldPath: filters[0].fieldPath },
            op: 'EQUAL',
            value: filters[0].value,
          },
        }
      : filters.length > 1
        ? {
            compositeFilter: {
              op: 'AND',
              filters: filters.map((f) => ({
                fieldFilter: {
                  field: { fieldPath: f.fieldPath },
                  op: 'EQUAL',
                  value: f.value,
                },
              })),
            },
          }
        : undefined;

  const res = await fetch(`${FIRESTORE_DOC_BASE}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        ...(where ? { where } : {}),
        limit: options?.limitCount ?? 100,
      },
    }),
  });

  if (!res.ok) {
    return [];
  }
  const rows = (await res.json()) as { document?: FirestoreDocument }[];
  return rows.filter((r) => Boolean(r.document?.fields)).map((r) => r.document!);
}

async function commitServerTimestampWrite(params: {
  collectionId: string;
  docId: string;
  fields: Record<string, FirestoreValue>;
  serverTimeFields: string[];
  idToken: string;
  mode: 'create' | 'update';
  updateMaskFields?: string[];
}): Promise<{ ok: boolean; status: number; errorMessage?: string }> {
  if (!isValidResourceId(params.docId)) {
    return { ok: false, status: 400, errorMessage: 'Invalid document identifier.' };
  }

  const write: Record<string, unknown> = {
    update: {
      name: `${FIRESTORE_PROJECT_BASE}/${params.collectionId}/${params.docId}`,
      fields: params.fields,
    },
    currentDocument: { exists: params.mode === 'update' },
    updateTransforms: params.serverTimeFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    })),
  };

  if (params.mode === 'update' && params.updateMaskFields && params.updateMaskFields.length > 0) {
    write.updateMask = { fieldPaths: params.updateMaskFields };
  }

  const res = await fetch(`${FIRESTORE_DOC_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: [write] }),
  });

  if (res.ok) {
    return { ok: true, status: 200 };
  }

  let errorMessage = 'Firestore write rejected.';
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body?.error?.message) {
      errorMessage = body.error.message;
    }
  } catch {
    // Non-JSON error
  }
  return { ok: false, status: res.status, errorMessage };
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedFirebaseUser> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email || '',
    emailVerified: Boolean(decoded.email_verified),
  };
}

export async function fetchUserProfileMetaWithToken(
  uid: string,
  email: string,
  idToken: string,
): Promise<StoredProfileMeta> {
  const isBootstrappedSuper = email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL;
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/users/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) {
      return {
        role: isBootstrappedSuper ? 'super_admin' : 'student',
        universityId: '',
        status: 'active',
      };
    }
    const doc = (await res.json()) as FirestoreDocument;
    const rawRole = readStringField(doc.fields, 'role') as UserRole;
    const rawStatus = readStringField(doc.fields, 'status') as StoredProfileMeta['status'];
    const role: UserRole =
      rawRole === 'super_admin' || rawRole === 'admin' || rawRole === 'teacher' || rawRole === 'student'
        ? rawRole
        : isBootstrappedSuper
          ? 'super_admin'
          : 'student';
    const status: StoredProfileMeta['status'] =
      rawStatus === 'suspended' || rawStatus === 'pending' ? rawStatus : 'active';
    return {
      role: isBootstrappedSuper ? 'super_admin' : role,
      universityId: readStringField(doc.fields, 'universityId'),
      status,
    };
  } catch {
    return {
      role: isBootstrappedSuper ? 'super_admin' : 'student',
      universityId: '',
      status: 'active',
    };
  }
}

export async function listUniversitiesWithToken(idToken: string): Promise<University[]> {
  try {
    const docs = await runStructuredQuery('universities', idToken, { limitCount: 100 });
    if (docs.length > 0) {
      return docs.map((d) => ({
        id: d.name.split('/').pop() || '',
        name: readStringField(d.fields, 'name'),
        nameAm: readOptionalStringField(d.fields, 'nameAm'),
        code: readStringField(d.fields, 'code'),
        region: readStringField(d.fields, 'region'),
        city: readStringField(d.fields, 'city'),
        website: readOptionalStringField(d.fields, 'website'),
        status: (readStringField(d.fields, 'status') || 'active') as University['status'],
        createdBy: readStringField(d.fields, 'createdBy'),
      }));
    }
  } catch {
    // Fallback to read-only catalog
  }
  return SEED_UNIVERSITIES;
}

export async function listDepartmentsWithToken(idToken: string, universityId?: string): Promise<Department[]> {
  try {
    const docs = await runStructuredQuery('departments', idToken, {
      filters: universityId ? [{ fieldPath: 'universityId', value: { stringValue: universityId } }] : [],
      limitCount: 250,
    });
    if (docs.length > 0) {
      return docs.map((d) => ({
        id: d.name.split('/').pop() || '',
        universityId: readStringField(d.fields, 'universityId'),
        college: readOptionalStringField(d.fields, 'college'),
        collegeAm: readOptionalStringField(d.fields, 'collegeAm'),
        name: readStringField(d.fields, 'name'),
        nameAm: readOptionalStringField(d.fields, 'nameAm'),
        code: readStringField(d.fields, 'code'),
        headName: readOptionalStringField(d.fields, 'headName'),
        status: (readStringField(d.fields, 'status') || 'active') as Department['status'],
        createdBy: readStringField(d.fields, 'createdBy'),
      }));
    }
  } catch {
    // Fallback to read-only catalog
  }
  return universityId
    ? SEED_DEPARTMENTS.filter((d) => d.universityId === universityId)
    : SEED_DEPARTMENTS;
}

export async function listCoursesWithToken(
  idToken: string,
  filters?: { universityId?: string; departmentId?: string },
): Promise<Course[]> {
  try {
    const queryFilters: { fieldPath: string; value: FirestoreValue }[] = [];
    if (filters?.universityId) {
      queryFilters.push({ fieldPath: 'universityId', value: { stringValue: filters.universityId } });
    }
    const docs = await runStructuredQuery('courses', idToken, {
      filters: queryFilters,
      limitCount: 200,
    });
    if (docs.length > 0) {
      const mapped = docs.map((d) => ({
        id: d.name.split('/').pop() || '',
        universityId: readStringField(d.fields, 'universityId'),
        departmentId: readStringField(d.fields, 'departmentId'),
        code: readStringField(d.fields, 'code'),
        title: readStringField(d.fields, 'title'),
        titleAm: readOptionalStringField(d.fields, 'titleAm'),
        description: readOptionalStringField(d.fields, 'description'),
        descriptionAm: readOptionalStringField(d.fields, 'descriptionAm'),
        credits: Math.max(1, readIntField(d.fields, 'credits', 3)),
        semester: readStringField(d.fields, 'semester'),
        instructorUid: readStringField(d.fields, 'instructorUid'),
        instructorName: readStringField(d.fields, 'instructorName'),
        status: (readStringField(d.fields, 'status') || 'published') as Course['status'],
      }));
      return filters?.departmentId
        ? mapped.filter((c) => c.departmentId === filters.departmentId)
        : mapped;
    }
  } catch {
    // Fallback to read-only catalog
  }
  return SEED_COURSES.filter((c) => {
    if (filters?.universityId && c.universityId !== filters.universityId) return false;
    if (filters?.departmentId && c.departmentId !== filters.departmentId) return false;
    return true;
  });
}

export async function fetchCourseWithToken(
  courseId: string,
  idToken: string,
): Promise<Pick<Course, 'id' | 'universityId' | 'code' | 'title'> | null> {
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/courses/${encodeURIComponent(courseId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.ok) {
      const doc = (await res.json()) as FirestoreDocument;
      const universityId = readStringField(doc.fields, 'universityId');
      if (universityId) {
        return {
          id: courseId,
          universityId,
          code: readStringField(doc.fields, 'code'),
          title: readStringField(doc.fields, 'title'),
        };
      }
    }
  } catch {
    // Fall through to bundled catalog check if unseeded
  }

  const seeded = SEED_COURSES.find((c) => c.id === courseId);
  if (!seeded) return null;
  return {
    id: seeded.id,
    universityId: seeded.universityId,
    code: seeded.code,
    title: seeded.title,
  };
}

export async function checkStudentEnrollmentWithToken(
  uid: string,
  courseId: string,
  idToken: string,
): Promise<boolean> {
  const enrollmentId = `${uid}_${courseId}`;
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/enrollments/${encodeURIComponent(enrollmentId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return false;
    const doc = (await res.json()) as FirestoreDocument;
    return readStringField(doc.fields, 'status') === 'active';
  } catch {
    return false;
  }
}

export async function listMyEnrollmentsWithToken(uid: string, idToken: string): Promise<Enrollment[]> {
  const docs = await runStructuredQuery('enrollments', idToken, {
    filters: [{ fieldPath: 'studentUid', value: { stringValue: uid } }],
    limitCount: 100,
  });
  return docs.map((d) => ({
    id: d.name.split('/').pop() || '',
    studentUid: readStringField(d.fields, 'studentUid'),
    studentEmail: readStringField(d.fields, 'studentEmail'),
    studentName: readStringField(d.fields, 'studentName'),
    courseId: readStringField(d.fields, 'courseId'),
    universityId: readStringField(d.fields, 'universityId'),
    status: (readStringField(d.fields, 'status') || 'active') as Enrollment['status'],
    progressPercent: readIntField(d.fields, 'progressPercent', 0),
  }));
}

export async function createEnrollmentWithToken(
  caller: AuthenticatedCaller,
  course: Pick<Course, 'id' | 'universityId'>,
  studentName: string,
): Promise<{ id: string } | { error: string; status: number }> {
  const id = `${caller.uid}_${course.id}`;
  const res = await commitServerTimestampWrite({
    collectionId: 'enrollments',
    docId: id,
    mode: 'create',
    idToken: caller.idToken,
    serverTimeFields: ['enrolledAt', 'updatedAt'],
    fields: {
      studentUid: { stringValue: caller.uid },
      studentEmail: { stringValue: caller.email },
      studentName: { stringValue: studentName.slice(0, 120) || caller.email.split('@')[0] },
      courseId: { stringValue: course.id },
      universityId: { stringValue: course.universityId },
      status: { stringValue: 'active' },
      progressPercent: { integerValue: 0 },
    },
  });
  if (!res.ok) {
    return { error: res.errorMessage || 'Unable to enroll in course.', status: res.status };
  }
  return { id };
}

export async function fetchAuthorizedCourseMaterialsWithToken(
  courseId: string,
  idToken: string,
): Promise<LearningMaterial[]> {
  try {
    const docs = await runStructuredQuery('materials', idToken, {
      filters: [{ fieldPath: 'courseId', value: { stringValue: courseId } }],
      limitCount: 25,
    });
    if (docs.length > 0) {
      return docs.map((d) => ({
        id: d.name.split('/').pop() || '',
        courseId: readStringField(d.fields, 'courseId'),
        universityId: readStringField(d.fields, 'universityId'),
        title: readStringField(d.fields, 'title'),
        titleAm: readStringField(d.fields, 'titleAm'),
        type: (readStringField(d.fields, 'type') || 'lecture_note') as LearningMaterial['type'],
        contentText: readStringField(d.fields, 'contentText'),
        pageCount: Math.max(1, readIntField(d.fields, 'pageCount', 1)),
        authorUid: readStringField(d.fields, 'authorUid'),
      }));
    }
  } catch {
    // Fall back to read-only seed materials for unseeded catalog courses
  }

  return SEED_MATERIALS.filter((m) => m.courseId === courseId);
}

export async function fetchAuthorizedCourseChunksWithToken(
  courseId: string,
  idToken: string,
): Promise<MaterialChunk[]> {
  try {
    const docs = await runStructuredQuery('materialChunks', idToken, {
      filters: [{ fieldPath: 'courseId', value: { stringValue: courseId } }],
      limitCount: 60,
    });
    return docs.map((d) => ({
      id: d.name.split('/').pop() || '',
      materialId: readStringField(d.fields, 'materialId'),
      courseId: readStringField(d.fields, 'courseId'),
      universityId: readStringField(d.fields, 'universityId'),
      chunkIndex: Math.max(0, readIntField(d.fields, 'chunkIndex', 0)),
      pageNumber: Math.max(1, readIntField(d.fields, 'pageNumber', 1)),
      content: readStringField(d.fields, 'content'),
      keywords: readStringArrayField(d.fields, 'keywords'),
      authorUid: readStringField(d.fields, 'authorUid'),
    }));
  } catch {
    return [];
  }
}

export async function listCourseAssignmentsWithToken(
  courseId: string,
  caller: AuthenticatedCaller,
): Promise<Assignment[]> {
  const filters: { fieldPath: string; value: FirestoreValue }[] = [
    { fieldPath: 'courseId', value: { stringValue: courseId } },
  ];
  if (caller.role === 'student') {
    filters.push({ fieldPath: 'status', value: { stringValue: 'published' } });
  }
  const docs = await runStructuredQuery('assignments', caller.idToken, { filters, limitCount: 50 });
  return docs.map((d) => ({
    id: d.name.split('/').pop() || '',
    courseId: readStringField(d.fields, 'courseId'),
    universityId: readStringField(d.fields, 'universityId'),
    teacherUid: readStringField(d.fields, 'teacherUid'),
    title: readStringField(d.fields, 'title'),
    titleAm: readOptionalStringField(d.fields, 'titleAm'),
    instructions: readStringField(d.fields, 'instructions'),
    dueDateIso: readStringField(d.fields, 'dueDateIso'),
    maxPoints: Math.max(1, readIntField(d.fields, 'maxPoints', 100)),
    status: (readStringField(d.fields, 'status') || 'published') as Assignment['status'],
  }));
}

export async function getAssignmentWithToken(assignmentId: string, idToken: string): Promise<Assignment | null> {
  if (!isValidResourceId(assignmentId)) return null;
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/assignments/${encodeURIComponent(assignmentId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return null;
    const d = (await res.json()) as FirestoreDocument;
    return {
      id: assignmentId,
      courseId: readStringField(d.fields, 'courseId'),
      universityId: readStringField(d.fields, 'universityId'),
      teacherUid: readStringField(d.fields, 'teacherUid'),
      title: readStringField(d.fields, 'title'),
      titleAm: readOptionalStringField(d.fields, 'titleAm'),
      instructions: readStringField(d.fields, 'instructions'),
      dueDateIso: readStringField(d.fields, 'dueDateIso'),
      maxPoints: Math.max(1, readIntField(d.fields, 'maxPoints', 100)),
      status: (readStringField(d.fields, 'status') || 'published') as Assignment['status'],
    };
  } catch {
    return null;
  }
}

export async function createAssignmentWithToken(
  caller: AuthenticatedCaller,
  course: Pick<Course, 'id' | 'universityId'>,
  payload: {
    title: string;
    titleAm?: string;
    instructions: string;
    dueDateIso: string;
    maxPoints: number;
    status: Assignment['status'];
  },
): Promise<{ id: string } | { error: string; status: number }> {
  const id = `assign_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const fields: Record<string, FirestoreValue> = {
    courseId: { stringValue: course.id },
    universityId: { stringValue: course.universityId },
    teacherUid: { stringValue: caller.uid },
    title: { stringValue: payload.title.slice(0, 180) },
    instructions: { stringValue: payload.instructions.slice(0, 5000) },
    dueDateIso: { stringValue: payload.dueDateIso.slice(0, 40) },
    maxPoints: { integerValue: Math.max(1, Math.min(1000, Math.round(payload.maxPoints))) },
    status: { stringValue: payload.status },
  };
  if (payload.titleAm) {
    fields.titleAm = { stringValue: payload.titleAm.slice(0, 180) };
  }

  const res = await commitServerTimestampWrite({
    collectionId: 'assignments',
    docId: id,
    mode: 'create',
    idToken: caller.idToken,
    serverTimeFields: ['createdAt', 'updatedAt'],
    fields,
  });
  if (!res.ok) {
    return { error: res.errorMessage || 'Unable to create assignment.', status: res.status };
  }
  return { id };
}

export async function submitAssignmentWithToken(
  caller: AuthenticatedCaller,
  assignment: Assignment,
  studentName: string,
  content: string,
): Promise<{ id: string } | { error: string; status: number }> {
  const id = `${assignment.id}_${caller.uid}`;
  const res = await commitServerTimestampWrite({
    collectionId: 'submissions',
    docId: id,
    mode: 'create',
    idToken: caller.idToken,
    serverTimeFields: ['submittedAt', 'updatedAt'],
    fields: {
      assignmentId: { stringValue: assignment.id },
      courseId: { stringValue: assignment.courseId },
      universityId: { stringValue: assignment.universityId },
      studentUid: { stringValue: caller.uid },
      studentName: { stringValue: studentName.slice(0, 120) || caller.email.split('@')[0] },
      content: { stringValue: content.slice(0, 10000) },
      status: { stringValue: 'submitted' },
    },
  });
  if (!res.ok) {
    return { error: res.errorMessage || 'Unable to submit coursework.', status: res.status };
  }
  return { id };
}

export async function getSubmissionWithToken(submissionId: string, idToken: string): Promise<Submission | null> {
  if (!isValidResourceId(submissionId)) return null;
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}/submissions/${encodeURIComponent(submissionId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return null;
    const d = (await res.json()) as FirestoreDocument;
    return {
      id: submissionId,
      assignmentId: readStringField(d.fields, 'assignmentId'),
      courseId: readStringField(d.fields, 'courseId'),
      universityId: readStringField(d.fields, 'universityId'),
      studentUid: readStringField(d.fields, 'studentUid'),
      studentName: readStringField(d.fields, 'studentName'),
      content: readStringField(d.fields, 'content'),
      score: readOptionalIntField(d.fields, 'score'),
      feedback: readOptionalStringField(d.fields, 'feedback'),
      gradedByUid: readOptionalStringField(d.fields, 'gradedByUid'),
      status: (readStringField(d.fields, 'status') || 'submitted') as Submission['status'],
    };
  } catch {
    return null;
  }
}

export async function gradeSubmissionWithToken(
  caller: AuthenticatedCaller,
  submissionId: string,
  score: number,
  feedback: string,
): Promise<{ ok: boolean; status: number; errorMessage?: string }> {
  return commitServerTimestampWrite({
    collectionId: 'submissions',
    docId: submissionId,
    mode: 'update',
    idToken: caller.idToken,
    serverTimeFields: ['updatedAt'],
    updateMaskFields: ['score', 'feedback', 'gradedByUid', 'status'],
    fields: {
      score: { integerValue: Math.max(0, Math.min(1000, Math.round(score))) },
      feedback: { stringValue: feedback.slice(0, 2000) },
      gradedByUid: { stringValue: caller.uid },
      status: { stringValue: 'graded' },
    },
  });
}

export async function listUserNotificationsWithToken(uid: string, idToken: string): Promise<NotificationRecord[]> {
  const docs = await runStructuredQuery('notifications', idToken, {
    filters: [{ fieldPath: 'recipientUid', value: { stringValue: uid } }],
    limitCount: 30,
  });
  return docs.map((d) => ({
    id: d.name.split('/').pop() || '',
    recipientUid: readStringField(d.fields, 'recipientUid'),
    universityId: readOptionalStringField(d.fields, 'universityId'),
    title: readStringField(d.fields, 'title'),
    body: readStringField(d.fields, 'body'),
    type: (readStringField(d.fields, 'type') || 'system') as NotificationRecord['type'],
    isRead: readBoolField(d.fields, 'isRead', false),
    createdAt: readTimestampField(d.fields, 'createdAt'),
  }));
}

export async function markNotificationReadWithToken(
  notificationId: string,
  idToken: string,
): Promise<{ ok: boolean; status: number; errorMessage?: string }> {
  if (!isValidResourceId(notificationId)) {
    return { ok: false, status: 400, errorMessage: 'Invalid notification identifier.' };
  }
  const write = {
    update: {
      name: `${FIRESTORE_PROJECT_BASE}/notifications/${notificationId}`,
      fields: { isRead: { booleanValue: true } },
    },
    updateMask: { fieldPaths: ['isRead'] },
    currentDocument: { exists: true },
  };
  const res = await fetch(`${FIRESTORE_DOC_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: [write] }),
  });
  if (res.ok) return { ok: true, status: 200 };
  return { ok: false, status: res.status, errorMessage: 'Unable to update notification.' };
}

export async function listAuditLogsWithToken(idToken: string): Promise<AuditLogEntry[]> {
  const docs = await runStructuredQuery('auditLogs', idToken, { limitCount: 50 });
  return docs.map((d) => ({
    id: d.name.split('/').pop() || '',
    actorUid: readStringField(d.fields, 'actorUid'),
    actorEmail: readStringField(d.fields, 'actorEmail'),
    actorRole: readStringField(d.fields, 'actorRole'),
    action: readStringField(d.fields, 'action'),
    targetType: readStringField(d.fields, 'targetType'),
    targetId: readStringField(d.fields, 'targetId'),
    details: readStringField(d.fields, 'details'),
    createdAt: readTimestampField(d.fields, 'createdAt'),
  }));
}

import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { SEED_COURSES, SEED_MATERIALS } from '../lib/seedData';
import type { Course, LearningMaterial, MaterialChunk, UserRole } from '../types/academic';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  type DecodedFirebaseUser,
  type StoredProfileMeta,
} from './security';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);

const FIRESTORE_DOC_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string | number;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreValue[] };
}

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

function readStringField(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function readIntField(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = 0): number {
  const raw = fields?.[key]?.integerValue;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readStringArrayField(fields: Record<string, FirestoreValue> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => (typeof v.stringValue === 'string' ? v.stringValue : '')).filter(Boolean);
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

export async function fetchAuthorizedCourseMaterialsWithToken(
  courseId: string,
  idToken: string,
): Promise<LearningMaterial[]> {
  try {
    const res = await fetch(`${FIRESTORE_DOC_BASE}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'materials' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'courseId' },
              op: 'EQUAL',
              value: { stringValue: courseId },
            },
          },
          limit: 20,
        },
      }),
    });

    if (res.ok) {
      const rows = (await res.json()) as { document?: FirestoreDocument }[];
      const docs = rows
        .filter((r) => Boolean(r.document?.fields))
        .map((r) => {
          const d = r.document!;
          const id = d.name.split('/').pop() || '';
          return {
            id,
            courseId: readStringField(d.fields, 'courseId'),
            universityId: readStringField(d.fields, 'universityId'),
            title: readStringField(d.fields, 'title'),
            titleAm: readStringField(d.fields, 'titleAm'),
            type: (readStringField(d.fields, 'type') || 'lecture_note') as LearningMaterial['type'],
            contentText: readStringField(d.fields, 'contentText'),
            pageCount: Math.max(1, readIntField(d.fields, 'pageCount', 1)),
            authorUid: readStringField(d.fields, 'authorUid'),
          };
        });
      if (docs.length > 0) return docs;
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
    const res = await fetch(`${FIRESTORE_DOC_BASE}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'materialChunks' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'courseId' },
              op: 'EQUAL',
              value: { stringValue: courseId },
            },
          },
          limit: 60,
        },
      }),
    });

    if (!res.ok) return [];
    const rows = (await res.json()) as { document?: FirestoreDocument }[];
    return rows
      .filter((r) => Boolean(r.document?.fields))
      .map((r) => {
        const d = r.document!;
        const id = d.name.split('/').pop() || '';
        return {
          id,
          materialId: readStringField(d.fields, 'materialId'),
          courseId: readStringField(d.fields, 'courseId'),
          universityId: readStringField(d.fields, 'universityId'),
          chunkIndex: Math.max(0, readIntField(d.fields, 'chunkIndex', 0)),
          pageNumber: Math.max(1, readIntField(d.fields, 'pageNumber', 1)),
          content: readStringField(d.fields, 'content'),
          keywords: readStringArrayField(d.fields, 'keywords'),
          authorUid: readStringField(d.fields, 'authorUid'),
        };
      });
  } catch {
    return [];
  }
}

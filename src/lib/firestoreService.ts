import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { SEED_COURSES, SEED_DEPARTMENTS, SEED_MATERIALS, SEED_UNIVERSITIES } from './seedData';
import type {
  AuditLogEntry,
  Course,
  Department,
  Enrollment,
  LanguageCode,
  LearningMaterial,
  University,
  UserProfile,
  UserRole,
} from '../types/academic';
import { formatEnrollmentId, sanitizeMaterialPayload } from './academicRules';

const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'solomontilahun411@gmail.com';

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  try {
    const ref = doc(db, 'users', firebaseUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const email = firebaseUser.email || 'user@edutech.et';
    const isSuper = email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL;
    const newProfile: UserProfile = {
      uid: firebaseUser.uid,
      email,
      displayName: firebaseUser.displayName || email.split('@')[0],
      role: isSuper ? 'super_admin' : 'student',
      preferredLanguage: 'en',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOwnAcademicProfile(
  uid: string,
  updates: {
    displayName: string;
    universityId?: string;
    departmentId?: string;
    preferredLanguage: LanguageCode;
    requestedRole?: 'student' | 'teacher' | 'admin';
  },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, 120),
      universityId: updates.universityId || '',
      departmentId: updates.departmentId || '',
      preferredLanguage: updates.preferredLanguage,
      ...(updates.requestedRole ? { requestedRole: updates.requestedRole } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUniversities(): Promise<University[]> {
  try {
    const q = query(collection(db, 'universities'), orderBy('name'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<University, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'universities');
  }
}

export async function listDepartments(): Promise<Department[]> {
  try {
    const q = query(collection(db, 'departments'), orderBy('name'), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Department, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'departments');
  }
}

export async function listCourses(): Promise<Course[]> {
  try {
    const q = query(collection(db, 'courses'), orderBy('code'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Course, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'courses');
  }
}

export async function listMaterialsForUser(
  actor: Pick<UserProfile, 'role' | 'universityId'>,
  enrolledCourseIds: string[],
): Promise<LearningMaterial[]> {
  try {
    if (actor.role === 'super_admin') {
      const q = query(collection(db, 'materials'), limit(200));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearningMaterial, 'id'>) }));
    }

    if ((actor.role === 'teacher' || actor.role === 'admin') && actor.universityId) {
      const q = query(
        collection(db, 'materials'),
        where('universityId', '==', actor.universityId),
        limit(200),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearningMaterial, 'id'>) }));
    }

    const uniqueCourseIds = Array.from(new Set(enrolledCourseIds.filter(Boolean)));
    if (uniqueCourseIds.length === 0) {
      return [];
    }

    const results: LearningMaterial[] = [];
    for (let i = 0; i < uniqueCourseIds.length; i += 10) {
      const batchIds = uniqueCourseIds.slice(i, i + 10);
      const q = query(
        collection(db, 'materials'),
        where('courseId', 'in', batchIds),
        limit(100),
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        results.push({ id: d.id, ...(d.data() as Omit<LearningMaterial, 'id'>) });
      }
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'materials');
  }
}

export async function listStudentEnrollments(studentUid: string): Promise<Enrollment[]> {
  try {
    const q = query(
      collection(db, 'enrollments'),
      where('studentUid', '==', studentUid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enrollment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'enrollments');
  }
}

export async function listUsersForAdmin(
  actor: Pick<UserProfile, 'role' | 'universityId'>,
): Promise<UserProfile[]> {
  try {
    if (actor.role === 'super_admin') {
      const q = query(collection(db, 'users'), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as UserProfile);
    }

    if (actor.role === 'admin' && actor.universityId) {
      const q = query(
        collection(db, 'users'),
        where('universityId', '==', actor.universityId),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as UserProfile);
    }

    return [];
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function listAuditLogsForSuperAdmin(): Promise<AuditLogEntry[]> {
  try {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function recordAuditLog(entry: {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      ...entry,
      details: entry.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function createUniversityRecord(
  actor: UserProfile,
  payload: Omit<University, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = `univ_${payload.code.toLowerCase()}_${Date.now().toString(36)}`;
  try {
    await setDoc(doc(db, 'universities', id), {
      ...payload,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_UNIVERSITY',
      targetType: 'university',
      targetId: id,
      details: `Created university ${payload.name} (${payload.code})`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `universities/${id}`);
  }
}

export async function createDepartmentRecord(
  actor: UserProfile,
  payload: Omit<Department, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = `dept_${payload.code.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36)}`;
  try {
    await setDoc(doc(db, 'departments', id), {
      ...payload,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_DEPARTMENT',
      targetType: 'department',
      targetId: id,
      details: `Created department ${payload.name} (${payload.code})`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `departments/${id}`);
  }
}

export async function createCourseRecord(
  actor: UserProfile,
  payload: Omit<Course, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = `course_${payload.code.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now().toString(36)}`;
  try {
    await setDoc(doc(db, 'courses', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_COURSE',
      targetType: 'course',
      targetId: id,
      details: `Created course ${payload.code} - ${payload.title}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `courses/${id}`);
  }
}

export async function enrollStudentInCourse(
  student: UserProfile,
  course: Course,
): Promise<string> {
  const id = formatEnrollmentId(student.uid, course.id);
  try {
    await setDoc(doc(db, 'enrollments', id), {
      studentUid: student.uid,
      studentEmail: student.email,
      studentName: student.displayName,
      courseId: course.id,
      universityId: course.universityId,
      status: 'active',
      progressPercent: 0,
      enrolledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `enrollments/${id}`);
  }
}

export async function updateUserRoleByAdmin(
  actor: UserProfile,
  targetUid: string,
  newRole: UserRole,
  status: 'active' | 'pending' | 'suspended',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role: newRole,
      status,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'UPDATE_USER_ROLE',
      targetType: 'user',
      targetId: targetUid,
      details: `Updated user role to ${newRole} (${status})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function deleteDepartmentRecord(actor: UserProfile, departmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'departments', departmentId));
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'DELETE_DEPARTMENT',
      targetType: 'department',
      targetId: departmentId,
      details: `Removed department ${departmentId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `departments/${departmentId}`);
  }
}

export async function createMaterialRecord(
  actor: UserProfile,
  payload: Omit<LearningMaterial, 'id' | 'authorUid' | 'createdAt'>,
): Promise<string> {
  const clean = sanitizeMaterialPayload(payload);
  const id = `mat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'materials', id), {
      courseId: clean.courseId,
      universityId: clean.universityId,
      title: clean.title,
      titleAm: clean.titleAm || '',
      type: clean.type,
      contentText: clean.contentText,
      pageCount: clean.pageCount,
      authorUid: actor.uid,
      createdAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_MATERIAL',
      targetType: 'material',
      targetId: id,
      details: `Uploaded ${clean.type} "${clean.title}" (${clean.pageCount} pages) for course ${clean.courseId}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `materials/${id}`);
  }
}

export async function deleteMaterialRecord(actor: UserProfile, materialId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'materials', materialId));
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'DELETE_MATERIAL',
      targetType: 'material',
      targetId: materialId,
      details: `Removed course material ${materialId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `materials/${materialId}`);
  }
}

export async function seedEthiopianCatalogToFirestore(actor: UserProfile): Promise<void> {
  try {
    const ops: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [];

    for (const u of SEED_UNIVERSITIES) {
      ops.push({
        ref: doc(db, 'universities', u.id),
        data: {
          name: u.name,
          nameAm: u.nameAm || '',
          code: u.code,
          region: u.region,
          city: u.city,
          website: u.website || '',
          status: u.status,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
    for (const d of SEED_DEPARTMENTS) {
      ops.push({
        ref: doc(db, 'departments', d.id),
        data: {
          universityId: d.universityId,
          college: d.college || '',
          collegeAm: d.collegeAm || '',
          name: d.name,
          nameAm: d.nameAm || '',
          code: d.code,
          headName: d.headName || '',
          status: d.status,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
    for (const c of SEED_COURSES) {
      ops.push({
        ref: doc(db, 'courses', c.id),
        data: {
          universityId: c.universityId,
          departmentId: c.departmentId,
          code: c.code,
          title: c.title,
          titleAm: c.titleAm || '',
          description: c.description || '',
          descriptionAm: c.descriptionAm || '',
          credits: c.credits,
          semester: c.semester,
          instructorUid: actor.uid,
          instructorName: c.instructorName,
          status: c.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
    for (const m of SEED_MATERIALS) {
      ops.push({
        ref: doc(db, 'materials', m.id),
        data: {
          courseId: m.courseId,
          universityId: m.universityId,
          title: m.title,
          titleAm: m.titleAm || '',
          type: m.type,
          contentText: m.contentText,
          pageCount: m.pageCount,
          authorUid: actor.uid,
          createdAt: serverTimestamp(),
        },
      });
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        batch.set(op.ref, op.data);
      }
      await batch.commit();
    }

    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'SEED_ETHIOPIAN_CATALOG',
      targetType: 'platform',
      targetId: 'catalog',
      details: `Seeded ${SEED_UNIVERSITIES.length} Ethiopian universities, ${SEED_DEPARTMENTS.length} departments, ${SEED_COURSES.length} courses, and ${SEED_MATERIALS.length} grounded materials.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed_catalog');
  }
}

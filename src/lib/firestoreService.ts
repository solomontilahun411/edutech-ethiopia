import {
  addDoc,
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
import { splitMaterialIntoChunks } from './chunking';
import { sortConversationsNewestFirst } from './conversationHistory';
import { SEED_COURSES, SEED_DEPARTMENTS, SEED_MATERIALS, SEED_UNIVERSITIES } from './seedData';
import type {
  AiUsageRecord,
  Assignment,
  AuditLogEntry,
  Conversation,
  Course,
  Department,
  Enrollment,
  Examination,
  LanguageCode,
  LearningMaterial,
  LearningProgress,
  MaterialChunk,
  NotificationRecord,
  Submission,
  TutorMessage,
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
    const batch = writeBatch(db);
    batch.set(doc(db, 'materials', id), {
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

    const chunks = splitMaterialIntoChunks({
      id,
      courseId: clean.courseId,
      universityId: clean.universityId,
      contentText: clean.contentText,
      pageCount: clean.pageCount,
      authorUid: actor.uid,
    });
    for (const chunk of chunks) {
      batch.set(doc(db, 'materialChunks', chunk.id), {
        materialId: chunk.materialId,
        courseId: chunk.courseId,
        universityId: chunk.universityId,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        content: chunk.content,
        keywords: chunk.keywords,
        authorUid: chunk.authorUid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_MATERIAL',
      targetType: 'material',
      targetId: id,
      details: `Uploaded ${clean.type} "${clean.title}" (${clean.pageCount} pages, ${chunks.length} chunks) for course ${clean.courseId}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `materials/${id}`);
  }
}

export async function deleteMaterialRecord(actor: UserProfile, materialId: string): Promise<void> {
  try {
    const chunkQuery = query(
      collection(db, 'materialChunks'),
      where('materialId', '==', materialId),
      limit(100),
    );
    const chunkSnap = await getDocs(chunkQuery);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'materials', materialId));
    for (const cDoc of chunkSnap.docs) {
      batch.delete(cDoc.ref);
    }
    await batch.commit();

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

export async function listCourseMaterialChunks(courseId: string): Promise<MaterialChunk[]> {
  try {
    const q = query(
      collection(db, 'materialChunks'),
      where('courseId', '==', courseId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MaterialChunk, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'materialChunks');
  }
}

export async function listCourseConversations(
  userUid: string,
  courseId: string,
): Promise<Conversation[]> {
  try {
    const q = query(
      collection(db, 'conversations'),
      where('userUid', '==', userUid),
      limit(25),
    );
    const snap = await getDocs(q);
    const matches = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
      .filter((c) => c.courseId === courseId);
    return sortConversationsNewestFirst(matches);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export async function createCourseConversation(params: {
  userUid: string;
  courseId: string;
  universityId: string;
  agentType: Conversation['agentType'];
  language: LanguageCode;
  title: string;
}): Promise<Conversation> {
  const id = `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanTitle = params.title.trim().slice(0, 160) || 'Course AI Tutor';
  try {
    await setDoc(doc(db, 'conversations', id), {
      userUid: params.userUid,
      courseId: params.courseId,
      universityId: params.universityId,
      agentType: params.agentType,
      language: params.language,
      title: cleanTitle,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return {
      id,
      userUid: params.userUid,
      courseId: params.courseId,
      universityId: params.universityId,
      agentType: params.agentType,
      language: params.language,
      title: cleanTitle,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${id}`);
  }
}

export async function updateCourseConversationMeta(
  conversationId: string,
  updates: {
    title?: string;
    language?: LanguageCode;
    agentType?: Conversation['agentType'];
  },
): Promise<void> {
  try {
    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.title === 'string' && updates.title.trim()) {
      patch.title = updates.title.trim().slice(0, 160);
    }
    if (updates.language) {
      patch.language = updates.language;
    }
    if (updates.agentType) {
      patch.agentType = updates.agentType;
    }
    await updateDoc(doc(db, 'conversations', conversationId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function deleteCourseConversation(conversationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `conversations/${conversationId}`);
  }
}

export async function ensureCourseConversation(params: {
  userUid: string;
  courseId: string;
  universityId: string;
  agentType: Conversation['agentType'];
  language: LanguageCode;
  title: string;
}): Promise<string> {
  const existing = await listCourseConversations(params.userUid, params.courseId);
  if (existing.length > 0) {
    return existing[0].id;
  }
  const created = await createCourseConversation(params);
  return created.id;
}

export async function listConversationMessages(conversationId: string): Promise<TutorMessage[]> {
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data() as {
        sender: 'user' | 'assistant';
        agentUsed?: string;
        content: string;
        citations?: string;
        evaluationStatus?: TutorMessage['evaluationStatus'];
      };
      return {
        id: d.id,
        sender: raw.sender,
        agentUsed: raw.agentUsed,
        content: raw.content,
        citations: raw.citations ? raw.citations.split(' | ').filter(Boolean) : [],
        evaluationStatus: raw.evaluationStatus,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `conversations/${conversationId}/messages`);
  }
}

export async function appendConversationMessage(
  conversationId: string,
  message: Omit<TutorMessage, 'id' | 'createdAt' | 'followUpPrompts'>,
): Promise<string> {
  const id = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'conversations', conversationId, 'messages', id), {
      sender: message.sender,
      ...(message.agentUsed ? { agentUsed: message.agentUsed.slice(0, 64) } : {}),
      content: message.content.slice(0, 12000),
      ...(message.citations && message.citations.length > 0
        ? { citations: message.citations.join(' | ').slice(0, 2000) }
        : {}),
      ...(message.evaluationStatus ? { evaluationStatus: message.evaluationStatus } : {}),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${conversationId}/messages/${id}`);
  }
}

export async function saveCourseExamination(
  actor: UserProfile,
  payload: {
    courseId: string;
    universityId: string;
    title: string;
    difficulty: Examination['difficulty'];
    language: LanguageCode;
    status?: Examination['status'];
    questions: Examination['questions'];
  },
): Promise<string> {
  const id = `exam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'exams', id), {
      courseId: payload.courseId,
      universityId: payload.universityId,
      title: payload.title.trim().slice(0, 180),
      difficulty: payload.difficulty,
      language: payload.language,
      status: payload.status ?? 'draft',
      createdByUid: actor.uid,
      questionsJson: JSON.stringify(payload.questions).slice(0, 30000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `exams/${id}`);
  }
}

function mapFirestoreExamDoc(
  id: string,
  raw: Omit<Examination, 'id' | 'questions'> & { questionsJson?: string },
): Examination {
  let questions: Examination['questions'] = [];
  try {
    questions = raw.questionsJson ? (JSON.parse(raw.questionsJson) as Examination['questions']) : [];
  } catch {
    questions = [];
  }
  return {
    id,
    courseId: raw.courseId,
    universityId: raw.universityId,
    title: raw.title,
    difficulty: raw.difficulty,
    language: raw.language,
    status: raw.status,
    createdByUid: raw.createdByUid,
    questions,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export async function listCourseExaminations(
  courseId: string,
  actor?: Pick<UserProfile, 'role' | 'universityId'>,
): Promise<Examination[]> {
  try {
    let q;
    if (actor?.role === 'super_admin') {
      q = query(collection(db, 'exams'), where('courseId', '==', courseId), limit(25));
    } else if ((actor?.role === 'teacher' || actor?.role === 'admin') && actor.universityId) {
      q = query(collection(db, 'exams'), where('universityId', '==', actor.universityId), limit(50));
    } else {
      q = query(
        collection(db, 'exams'),
        where('courseId', '==', courseId),
        where('status', '==', 'published'),
        limit(25),
      );
    }

    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapFirestoreExamDoc(d.id, d.data() as Omit<Examination, 'id' | 'questions'> & { questionsJson?: string }))
      .filter((exam) => exam.courseId === courseId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exams');
  }
}

export async function listExaminationsForUser(
  actor: Pick<UserProfile, 'role' | 'universityId'>,
  enrolledCourseIds: string[],
): Promise<Examination[]> {
  try {
    if (actor.role === 'super_admin') {
      const q = query(collection(db, 'exams'), limit(150));
      const snap = await getDocs(q);
      return snap.docs.map((d) =>
        mapFirestoreExamDoc(d.id, d.data() as Omit<Examination, 'id' | 'questions'> & { questionsJson?: string }),
      );
    }

    if ((actor.role === 'teacher' || actor.role === 'admin') && actor.universityId) {
      const q = query(
        collection(db, 'exams'),
        where('universityId', '==', actor.universityId),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) =>
        mapFirestoreExamDoc(d.id, d.data() as Omit<Examination, 'id' | 'questions'> & { questionsJson?: string }),
      );
    }

    const uniqueCourseIds = Array.from(new Set(enrolledCourseIds.filter(Boolean)));
    if (uniqueCourseIds.length === 0) return [];

    const results: Examination[] = [];
    for (let i = 0; i < uniqueCourseIds.length; i += 10) {
      const batchIds = uniqueCourseIds.slice(i, i + 10);
      const q = query(
        collection(db, 'exams'),
        where('courseId', 'in', batchIds),
        where('status', '==', 'published'),
        limit(60),
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        results.push(
          mapFirestoreExamDoc(d.id, d.data() as Omit<Examination, 'id' | 'questions'> & { questionsJson?: string }),
        );
      }
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exams');
  }
}

export async function updateExaminationRecord(
  actor: UserProfile,
  examId: string,
  updates: {
    title?: string;
    difficulty?: Examination['difficulty'];
    language?: LanguageCode;
    status?: Examination['status'];
    questions?: Examination['questions'];
  },
): Promise<void> {
  try {
    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.title === 'string') {
      patch.title = updates.title.trim().slice(0, 180);
    }
    if (updates.difficulty) {
      patch.difficulty = updates.difficulty;
    }
    if (updates.language) {
      patch.language = updates.language;
    }
    if (updates.status) {
      patch.status = updates.status;
    }
    if (Array.isArray(updates.questions)) {
      patch.questionsJson = JSON.stringify(updates.questions).slice(0, 30000);
    }

    await updateDoc(doc(db, 'exams', examId), patch);
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: updates.status ? 'UPDATE_EXAM_STATUS' : 'UPDATE_EXAM_QUESTIONS',
      targetType: 'exam',
      targetId: examId,
      details: updates.status
        ? `Transitioned examination ${examId} to status ${updates.status}`
        : `Edited examination questions/metadata for ${examId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `exams/${examId}`);
  }
}

export async function updateExaminationStatus(
  actor: UserProfile,
  examId: string,
  status: Examination['status'],
): Promise<void> {
  await updateExaminationRecord(actor, examId, { status });
}

export async function deleteExaminationRecord(
  actor: UserProfile,
  examId: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'exams', examId));
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'DELETE_EXAM',
      targetType: 'exam',
      targetId: examId,
      details: `Removed examination ${examId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exams/${examId}`);
  }
}

export async function listCourseAssignments(
  courseId: string,
  actor?: Pick<UserProfile, 'role' | 'universityId'>,
): Promise<Assignment[]> {
  try {
    let q;
    if (actor?.role === 'super_admin') {
      q = query(collection(db, 'assignments'), where('courseId', '==', courseId), limit(50));
    } else if ((actor?.role === 'teacher' || actor?.role === 'admin') && actor.universityId) {
      q = query(
        collection(db, 'assignments'),
        where('universityId', '==', actor.universityId),
        limit(100),
      );
    } else {
      q = query(
        collection(db, 'assignments'),
        where('courseId', '==', courseId),
        where('status', '==', 'published'),
        limit(50),
      );
    }
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }))
      .filter((a) => a.courseId === courseId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assignments');
  }
}

export async function listAssignmentsForUser(
  actor: Pick<UserProfile, 'role' | 'universityId'>,
  enrolledCourseIds: string[],
): Promise<Assignment[]> {
  try {
    if (actor.role === 'super_admin') {
      const q = query(collection(db, 'assignments'), limit(200));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }));
    }

    if ((actor.role === 'teacher' || actor.role === 'admin') && actor.universityId) {
      const q = query(
        collection(db, 'assignments'),
        where('universityId', '==', actor.universityId),
        limit(150),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }));
    }

    const uniqueCourseIds = Array.from(new Set(enrolledCourseIds.filter(Boolean)));
    if (uniqueCourseIds.length === 0) return [];

    const results: Assignment[] = [];
    for (let i = 0; i < uniqueCourseIds.length; i += 10) {
      const batchIds = uniqueCourseIds.slice(i, i + 10);
      const q = query(
        collection(db, 'assignments'),
        where('courseId', 'in', batchIds),
        where('status', '==', 'published'),
        limit(100),
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        results.push({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) });
      }
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'assignments');
  }
}

export async function createAssignmentRecord(
  actor: UserProfile,
  payload: Omit<Assignment, 'id' | 'teacherUid' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = `assign_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'assignments', id), {
      courseId: payload.courseId,
      universityId: payload.universityId,
      teacherUid: actor.uid,
      title: payload.title.trim().slice(0, 180),
      ...(payload.titleAm ? { titleAm: payload.titleAm.trim().slice(0, 180) } : {}),
      instructions: payload.instructions.trim().slice(0, 5000),
      dueDateIso: payload.dueDateIso.trim().slice(0, 40),
      maxPoints: Math.max(1, Math.min(1000, Math.round(payload.maxPoints || 100))),
      status: payload.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATE_ASSIGNMENT',
      targetType: 'assignment',
      targetId: id,
      details: `Created assignment "${payload.title.trim()}" (${payload.status}) for ${payload.courseId}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `assignments/${id}`);
  }
}

export async function submitAssignmentWork(
  student: UserProfile,
  assignment: Assignment,
  content: string,
): Promise<string> {
  const id = `${assignment.id}_${student.uid}`;
  const cleanContent = content.trim().slice(0, 10000);
  try {
    const subRef = doc(db, 'submissions', id);
    const existingSnap = await getDoc(subRef);
    if (existingSnap.exists()) {
      await updateDoc(subRef, {
        content: cleanContent,
        updatedAt: serverTimestamp(),
      });
      return id;
    }

    await setDoc(subRef, {
      assignmentId: assignment.id,
      courseId: assignment.courseId,
      universityId: assignment.universityId,
      studentUid: student.uid,
      studentName: student.displayName.slice(0, 120),
      content: cleanContent,
      status: 'submitted',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `submissions/${id}`);
  }
}

export async function gradeSubmissionRecord(
  teacher: UserProfile,
  submission: Submission,
  score: number,
  feedback: string,
  assignmentTitle?: string,
): Promise<void> {
  const safeScore = Math.max(0, Math.min(1000, Math.round(score)));
  const cleanFeedback = feedback.trim().slice(0, 2000);
  try {
    await updateDoc(doc(db, 'submissions', submission.id), {
      score: safeScore,
      feedback: cleanFeedback,
      gradedByUid: teacher.uid,
      status: 'graded',
      updatedAt: serverTimestamp(),
    });

    await createNotificationRecord({
      recipientUid: submission.studentUid,
      universityId: submission.universityId,
      title: `Assignment Graded${assignmentTitle ? `: ${assignmentTitle.slice(0, 80)}` : ''} (${safeScore} pts)`,
      body: cleanFeedback
        ? `Graded by ${teacher.displayName}: ${cleanFeedback.slice(0, 240)}`
        : `${teacher.displayName} posted your grade of ${safeScore} points.`,
      type: 'grade',
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${submission.id}`);
  }
}

export async function listAssignmentSubmissions(
  assignmentId: string,
  actor?: Pick<UserProfile, 'uid' | 'role' | 'universityId'>,
): Promise<Submission[]> {
  try {
    let q;
    if (actor?.role === 'super_admin') {
      q = query(collection(db, 'submissions'), where('assignmentId', '==', assignmentId), limit(100));
    } else if ((actor?.role === 'teacher' || actor?.role === 'admin') && actor.universityId) {
      q = query(
        collection(db, 'submissions'),
        where('universityId', '==', actor.universityId),
        limit(150),
      );
    } else if (actor?.uid) {
      q = query(
        collection(db, 'submissions'),
        where('studentUid', '==', actor.uid),
        limit(100),
      );
    } else {
      return [];
    }
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Submission, 'id'>) }))
      .filter((s) => s.assignmentId === assignmentId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'submissions');
  }
}

export async function listSubmissionsForUser(
  actor: Pick<UserProfile, 'uid' | 'role' | 'universityId'>,
): Promise<Submission[]> {
  try {
    let q;
    if (actor.role === 'super_admin') {
      q = query(collection(db, 'submissions'), limit(200));
    } else if ((actor.role === 'teacher' || actor.role === 'admin') && actor.universityId) {
      q = query(
        collection(db, 'submissions'),
        where('universityId', '==', actor.universityId),
        limit(200),
      );
    } else {
      q = query(
        collection(db, 'submissions'),
        where('studentUid', '==', actor.uid),
        limit(100),
      );
    }
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Submission, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'submissions');
  }
}

export async function createNotificationRecord(payload: {
  recipientUid: string;
  universityId?: string;
  title: string;
  body: string;
  type: NotificationRecord['type'];
}): Promise<string> {
  const id = `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      recipientUid: payload.recipientUid,
      ...(payload.universityId ? { universityId: payload.universityId } : {}),
      title: payload.title.trim().slice(0, 160),
      body: payload.body.trim().slice(0, 1000),
      type: payload.type,
      isRead: false,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function listUserNotifications(uid: string): Promise<NotificationRecord[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function getStudentLearningProgress(
  studentUid: string,
  courseId: string,
): Promise<LearningProgress | null> {
  const id = `${studentUid}_${courseId}`;
  try {
    const snap = await getDoc(doc(db, 'learningProgress', id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<LearningProgress, 'id'>) };
  } catch {
    return null;
  }
}

export async function listLearningProgressForUser(
  actor: Pick<UserProfile, 'uid' | 'role' | 'universityId'>,
): Promise<LearningProgress[]> {
  try {
    const q = query(
      collection(db, 'learningProgress'),
      where('studentUid', '==', actor.uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearningProgress, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'learningProgress');
  }
}

export async function upsertLearningProgress(
  studentUid: string,
  courseId: string,
  universityId: string,
  updates: Pick<LearningProgress, 'masteryScore' | 'completedModules' | 'examsTaken'>,
): Promise<void> {
  const id = `${studentUid}_${courseId}`;
  try {
    await setDoc(doc(db, 'learningProgress', id), {
      studentUid,
      courseId,
      universityId,
      masteryScore: Math.max(0, Math.min(100, Math.round(updates.masteryScore))),
      completedModules: Math.max(0, Math.min(500, Math.round(updates.completedModules))),
      examsTaken: Math.max(0, Math.min(500, Math.round(updates.examsTaken))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `learningProgress/${id}`);
  }
}

export async function recordAiUsageEvent(
  payload: Omit<AiUsageRecord, 'id' | 'createdAt'>,
): Promise<void> {
  try {
    await addDoc(collection(db, 'aiUsage'), {
      userUid: payload.userUid,
      ...(payload.universityId ? { universityId: payload.universityId } : {}),
      courseId: payload.courseId,
      agentType: payload.agentType.slice(0, 64),
      modelName: payload.modelName.slice(0, 64),
      estimatedTokens: Math.max(0, Math.min(1_000_000, Math.round(payload.estimatedTokens))),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'aiUsage');
  }
}

export async function listAiUsageForUser(
  actor: Pick<UserProfile, 'uid' | 'role' | 'universityId'>,
): Promise<AiUsageRecord[]> {
  try {
    const q = query(
      collection(db, 'aiUsage'),
      where('userUid', '==', actor.uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiUsageRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'aiUsage');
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
    const chunkOps: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [];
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
      const derivedChunks = splitMaterialIntoChunks({
        id: m.id,
        courseId: m.courseId,
        universityId: m.universityId,
        contentText: m.contentText,
        pageCount: m.pageCount,
        authorUid: actor.uid,
      });
      for (const chunk of derivedChunks) {
        chunkOps.push({
          ref: doc(db, 'materialChunks', chunk.id),
          data: {
            materialId: chunk.materialId,
            courseId: chunk.courseId,
            universityId: chunk.universityId,
            chunkIndex: chunk.chunkIndex,
            pageNumber: chunk.pageNumber,
            content: chunk.content,
            keywords: chunk.keywords,
            authorUid: chunk.authorUid,
            createdAt: serverTimestamp(),
          },
        });
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        batch.set(op.ref, op.data);
      }
      await batch.commit();
    }

    for (let i = 0; i < chunkOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of chunkOps.slice(i, i + 400)) {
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

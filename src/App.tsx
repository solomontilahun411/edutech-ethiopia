import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, logOut, signInWithGoogle, testConnection } from './lib/firebase';
import {
  createAssignmentRecord,
  createCourseRecord,
  createDepartmentRecord,
  createMaterialRecord,
  createNotificationRecord,
  createUniversityRecord,
  deleteDepartmentRecord,
  deleteExaminationRecord,
  deleteMaterialRecord,
  enrollStudentInCourse,
  ensureUserProfile,
  gradeSubmissionRecord,
  listAiUsageForUser,
  listAssignmentsForUser,
  listAuditLogsForSuperAdmin,
  listCourses,
  listDepartments,
  listExaminationsForUser,
  listLearningProgressForUser,
  listMaterialsForUser,
  listStudentEnrollments,
  listSubmissionsForUser,
  listUniversities,
  listUserNotifications,
  listUsersForAdmin,
  markNotificationRead,
  saveCourseExamination,
  seedEthiopianCatalogToFirestore,
  submitAssignmentWork,
  updateExaminationRecord,
  updateOwnAcademicProfile,
  updateUserRoleByAdmin,
} from './lib/firestoreService';
import { canManageCourses, sanitizeMaterialPayload } from './lib/academicRules';
import { countUnreadNotifications } from './lib/learningAnalytics';
import {
  SEED_AI_USAGE,
  SEED_ASSIGNMENTS,
  SEED_COURSES,
  SEED_DEPARTMENTS,
  SEED_EXAMINATIONS,
  SEED_LEARNING_PROGRESS,
  SEED_MATERIALS,
  SEED_NOTIFICATIONS,
  SEED_PREVIEW_ENROLLMENTS,
  SEED_SUBMISSIONS,
  SEED_UNIVERSITIES,
} from './lib/seedData';
import type {
  AiUsageRecord,
  Assignment,
  AuditLogEntry,
  Course,
  Department,
  Enrollment,
  Examination,
  LanguageCode,
  LearningMaterial,
  LearningProgress,
  NotificationRecord,
  Submission,
  University,
  UserProfile,
  UserRole,
} from './types/academic';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopNav } from './components/TopNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LandingView } from './components/LandingView';
import { WorkspacePortal, type WorkspaceTab } from './components/WorkspacePortal';
import { CourseWorkspaceModal } from './components/CourseWorkspaceModal';
import { ArchitectureDocsView } from './components/ArchitectureDocsView';
import {
  buildOfflineStudyPack,
  loadOfflineStudyPacks,
  removeOfflineStudyPack,
  saveOfflineStudyPack,
  type OfflineStudyPack,
} from './lib/offlineStudyPacks';

const PREVIEW_USER: UserProfile = {
  uid: 'preview_guest',
  email: 'guest@edutech.et',
  displayName: 'Academic Guest',
  role: 'student',
  preferredLanguage: 'en',
  status: 'active',
};

export default function App() {
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [darkMode, setDarkMode] = useState(false);
  const [activeScreen, setActiveScreen] = useState<'landing' | 'workspace' | 'architecture'>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1') {
      return 'workspace';
    }
    return 'landing';
  });

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile>(PREVIEW_USER);
  const [previewRole, setPreviewRole] = useState<UserRole>('admin');

  const [universities, setUniversities] = useState<University[]>(SEED_UNIVERSITIES);
  const [departments, setDepartments] = useState<Department[]>(SEED_DEPARTMENTS);
  const [courses, setCourses] = useState<Course[]>(SEED_COURSES);
  const [materials, setMaterials] = useState<LearningMaterial[]>(SEED_MATERIALS);
  const [enrollments, setEnrollments] = useState<Enrollment[]>(SEED_PREVIEW_ENROLLMENTS);
  const [assignments, setAssignments] = useState<Assignment[]>(SEED_ASSIGNMENTS);
  const [submissions, setSubmissions] = useState<Submission[]>(SEED_SUBMISSIONS);
  const [learningProgress, setLearningProgress] = useState<LearningProgress[]>(SEED_LEARNING_PROGRESS);
  const [examinations, setExaminations] = useState<Examination[]>(SEED_EXAMINATIONS);
  const [notifications, setNotifications] = useState<NotificationRecord[]>(SEED_NOTIFICATIONS);
  const [aiUsage, setAiUsage] = useState<AiUsageRecord[]>(SEED_AI_USAGE);
  const [usersList, setUsersList] = useState<UserProfile[]>([PREVIEW_USER]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [requestedWorkspaceTab, setRequestedWorkspaceTab] = useState<WorkspaceTab | undefined>(undefined);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseTab, setSelectedCourseTab] = useState<'tutor' | 'materials' | 'exam' | 'assignments'>('tutor');
  const [selectedExamId, setSelectedExamId] = useState<string | undefined>(undefined);
  const [offlinePacks, setOfflinePacks] = useState<OfflineStudyPack[]>(() => loadOfflineStudyPacks());
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const loadFirestoreCatalog = useCallback(async (profile: UserProfile) => {
    try {
      const [
        univRows,
        deptRows,
        courseRows,
        enrollRows,
        notifRows,
        progressRows,
        usageRows,
        submissionRows,
      ] = await Promise.all([
        listUniversities(),
        listDepartments(),
        listCourses(),
        listStudentEnrollments(profile.uid),
        listUserNotifications(profile.uid).catch(() => [] as NotificationRecord[]),
        listLearningProgressForUser(profile).catch(() => [] as LearningProgress[]),
        listAiUsageForUser(profile).catch(() => [] as AiUsageRecord[]),
        listSubmissionsForUser(profile).catch(() => [] as Submission[]),
      ]);

      if (univRows.length > 0) setUniversities(univRows);
      if (deptRows.length > 0) setDepartments(deptRows);
      if (courseRows.length > 0) setCourses(courseRows);
      setEnrollments(enrollRows);
      setNotifications(notifRows);
      setLearningProgress(progressRows);
      setAiUsage(usageRows);
      setSubmissions(submissionRows);

      const activeCourseIds = enrollRows
        .filter((e) => e.status === 'active')
        .map((e) => e.courseId);
      const [matRows, assignRows, examRows] = await Promise.all([
        listMaterialsForUser(profile, activeCourseIds),
        listAssignmentsForUser(profile, activeCourseIds).catch(() => [] as Assignment[]),
        listExaminationsForUser(profile, activeCourseIds).catch(() => [] as Examination[]),
      ]);
      if (courseRows.length > 0 || matRows.length > 0) {
        setMaterials(matRows);
      }
      setAssignments(assignRows);
      setExaminations(examRows);

      if (profile.role === 'admin' || profile.role === 'super_admin') {
        const users = await listUsersForAdmin(profile);
        setUsersList(users);
      } else {
        setUsersList([]);
      }
      if (profile.role === 'super_admin') {
        const logs = await listAuditLogsForSuperAdmin();
        setAuditLogs(logs);
      } else {
        setAuditLogs([]);
      }
    } catch (err) {
      console.error('Failed to load Firestore catalog:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          void testConnection();
          const profile = await ensureUserProfile({
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
          });
          setUserProfile(profile);
          if (profile.preferredLanguage === 'am' || profile.preferredLanguage === 'en') {
            setLanguage(profile.preferredLanguage);
          }
          await loadFirestoreCatalog(profile);
        } catch (err) {
          console.error('Profile sync error:', err);
          showToast('Signed in, but profile sync encountered an issue.', 'error');
        }
      } else {
        setUserProfile(PREVIEW_USER);
        setEnrollments(SEED_PREVIEW_ENROLLMENTS);
        setMaterials(SEED_MATERIALS);
        setAssignments(SEED_ASSIGNMENTS);
        setSubmissions(SEED_SUBMISSIONS);
        setLearningProgress(SEED_LEARNING_PROGRESS);
        setExaminations(SEED_EXAMINATIONS);
        setNotifications(SEED_NOTIFICATIONS);
        setAiUsage(SEED_AI_USAGE);
        setUsersList([PREVIEW_USER]);
        setAuditLogs([]);
      }
    });
    return () => unsub();
  }, [loadFirestoreCatalog, showToast]);

  const enrolledCourseIds = useMemo(
    () => new Set(enrollments.map((e) => e.courseId)),
    [enrollments],
  );
  const unreadNotificationsCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications],
  );

  const univMap = useMemo(() => new Map(universities.map((u) => [u.id, u])), [universities]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const effectiveRole: UserRole = firebaseUser ? userProfile.role : previewRole;
  const canManageMaterials = canManageCourses(effectiveRole);
  const canDeleteAllMaterials = effectiveRole === 'admin' || effectiveRole === 'super_admin';

  async function handleSignIn() {
    try {
      await signInWithGoogle();
      setActiveScreen('workspace');
      showToast('Signed in to EduTech Ethiopia.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled or failed.', 'error');
    }
  }

  async function handleSignOut() {
    await logOut();
    setActiveScreen('landing');
    showToast('Signed out.');
  }

  async function handleEnrollCourse(course: Course) {
    if (enrolledCourseIds.has(course.id)) return;
    if (firebaseUser) {
      try {
        const id = await enrollStudentInCourse(userProfile, course);
        setEnrollments((prev) => [
          ...prev,
          {
            id,
            studentUid: userProfile.uid,
            studentEmail: userProfile.email,
            studentName: userProfile.displayName,
            courseId: course.id,
            universityId: course.universityId,
            status: 'active',
            progressPercent: 0,
          },
        ]);
        const updatedEnrolledIds = Array.from(
          new Set([
            ...enrollments.filter((e) => e.status === 'active').map((e) => e.courseId),
            course.id,
          ]),
        );
        const [refreshedMaterials, refreshedAssignments, refreshedExams] = await Promise.all([
          listMaterialsForUser(userProfile, updatedEnrolledIds),
          listAssignmentsForUser(userProfile, updatedEnrolledIds).catch(() => assignments),
          listExaminationsForUser(userProfile, updatedEnrolledIds).catch(() => examinations),
        ]);
        if (refreshedMaterials.length > 0) {
          setMaterials(refreshedMaterials);
        }
        setAssignments(refreshedAssignments);
        setExaminations(refreshedExams);
        const notifId = await createNotificationRecord({
          recipientUid: userProfile.uid,
          universityId: course.universityId,
          title: `Enrolled in ${course.code}`,
          body: `You are now enrolled in ${course.title}. Explore grounded materials, assignments, and practice exams.`,
          type: 'system',
        }).catch(() => null);
        if (notifId) {
          setNotifications((prev) => [
            {
              id: notifId,
              recipientUid: userProfile.uid,
              universityId: course.universityId,
              title: `Enrolled in ${course.code}`,
              body: `You are now enrolled in ${course.title}. Explore grounded materials, assignments, and practice exams.`,
              type: 'system',
              isRead: false,
              createdAt: new Date().toISOString(),
            },
            ...prev,
          ]);
        }
        showToast(`Enrolled in ${course.code}.`);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Enrollment failed.', 'error');
      }
    } else {
      setEnrollments((prev) => [
        ...prev,
        {
          id: `${userProfile.uid}_${course.id}`,
          studentUid: userProfile.uid,
          studentEmail: userProfile.email,
          studentName: userProfile.displayName,
          courseId: course.id,
          universityId: course.universityId,
          status: 'active',
          progressPercent: 0,
        },
      ]);
      setNotifications((prev) => [
        {
          id: `notif_enroll_${Date.now().toString(36)}`,
          recipientUid: userProfile.uid,
          universityId: course.universityId,
          title: `Enrolled in ${course.code}`,
          body: `You are now enrolled in ${course.title} (Preview).`,
          type: 'system',
          isRead: false,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      showToast(`Enrolled in ${course.code} (Preview).`);
    }
  }

  async function handleCreateUniversity(
    payload: Omit<University, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  ) {
    if (firebaseUser) {
      const id = await createUniversityRecord(userProfile, payload);
      setUniversities((prev) => [...prev, { id, ...payload, createdBy: userProfile.uid }]);
      showToast(`Added ${payload.name}.`);
    } else {
      const id = `univ_${payload.code.toLowerCase()}_${Date.now().toString(36)}`;
      setUniversities((prev) => [...prev, { id, ...payload, createdBy: 'preview' }]);
      showToast(`Added ${payload.name} (Preview).`);
    }
  }

  async function handleCreateDepartment(
    payload: Omit<Department, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  ) {
    if (firebaseUser) {
      const id = await createDepartmentRecord(userProfile, payload);
      setDepartments((prev) => [...prev, { id, ...payload, createdBy: userProfile.uid }]);
      showToast(`Added department ${payload.name}.`);
    } else {
      const id = `dept_${Date.now().toString(36)}`;
      setDepartments((prev) => [...prev, { id, ...payload, createdBy: 'preview' }]);
      showToast(`Added department ${payload.name} (Preview).`);
    }
  }

  async function handleDeleteDepartment(departmentId: string) {
    if (firebaseUser) {
      await deleteDepartmentRecord(userProfile, departmentId);
    }
    setDepartments((prev) => prev.filter((d) => d.id !== departmentId));
    showToast('Department removed.');
  }

  async function handleCreateCourse(payload: Omit<Course, 'id' | 'createdAt' | 'updatedAt'>) {
    if (firebaseUser) {
      const id = await createCourseRecord(userProfile, payload);
      setCourses((prev) => [...prev, { id, ...payload }]);
      showToast(`Created course ${payload.code}.`);
    } else {
      const id = `course_${Date.now().toString(36)}`;
      setCourses((prev) => [...prev, { id, ...payload }]);
      showToast(`Created course ${payload.code} (Preview).`);
    }
  }

  async function handleCreateMaterial(
    payload: Omit<LearningMaterial, 'id' | 'authorUid' | 'createdAt'>,
  ) {
    const clean = sanitizeMaterialPayload(payload);
    if (firebaseUser) {
      const id = await createMaterialRecord(userProfile, clean);
      setMaterials((prev) => [{ id, ...clean, authorUid: userProfile.uid }, ...prev]);
      showToast(`Uploaded "${clean.title}".`);
    } else {
      const id = `mat_${Date.now().toString(36)}`;
      setMaterials((prev) => [{ id, ...clean, authorUid: userProfile.uid }, ...prev]);
      showToast(`Uploaded "${clean.title}" (Preview).`);
    }
  }

  async function handleDeleteMaterial(materialId: string) {
    if (firebaseUser) {
      await deleteMaterialRecord(userProfile, materialId);
    }
    setMaterials((prev) => prev.filter((m) => m.id !== materialId));
    showToast(firebaseUser ? 'Course material removed.' : 'Course material removed (Preview).');
  }

  async function handleCreateAssignment(
    payload: Omit<Assignment, 'id' | 'teacherUid' | 'createdAt' | 'updatedAt'>,
  ) {
    if (firebaseUser) {
      const id = await createAssignmentRecord(userProfile, payload);
      setAssignments((prev) => [
        {
          id,
          ...payload,
          teacherUid: userProfile.uid,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      showToast(`Published assignment "${payload.title}".`);
    } else {
      const id = `assign_${Date.now().toString(36)}`;
      setAssignments((prev) => [
        {
          id,
          ...payload,
          teacherUid: userProfile.uid,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      if (payload.status === 'published') {
        setNotifications((prev) => [
          {
            id: `notif_assign_${Date.now().toString(36)}`,
            recipientUid: userProfile.uid,
            universityId: payload.universityId,
            title: `New Coursework Published · ${payload.title}`,
            body: `Due ${payload.dueDateIso} (${payload.maxPoints} pts).`,
            type: 'assignment',
            isRead: false,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      showToast(`Saved assignment "${payload.title}" (Preview).`);
    }
  }

  async function handleSubmitAssignment(assignment: Assignment, content: string) {
    const cleanContent = content.trim();
    const nowIso = new Date().toISOString();
    const expectedId = `${assignment.id}_${userProfile.uid}`;

    if (firebaseUser) {
      const id = await submitAssignmentWork(userProfile, assignment, cleanContent);
      setSubmissions((prev) => {
        const exists = prev.some((s) => s.id === id);
        if (exists) {
          return prev.map((s) =>
            s.id === id ? { ...s, content: cleanContent, status: 'submitted', updatedAt: nowIso } : s,
          );
        }
        return [
          {
            id,
            assignmentId: assignment.id,
            courseId: assignment.courseId,
            universityId: assignment.universityId,
            studentUid: userProfile.uid,
            studentName: userProfile.displayName,
            content: cleanContent,
            status: 'submitted',
            submittedAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev,
        ];
      });
      showToast(`Submitted work for "${assignment.title}".`);
    } else {
      setSubmissions((prev) => {
        const exists = prev.some((s) => s.id === expectedId);
        if (exists) {
          return prev.map((s) =>
            s.id === expectedId ? { ...s, content: cleanContent, status: 'submitted', updatedAt: nowIso } : s,
          );
        }
        return [
          {
            id: expectedId,
            assignmentId: assignment.id,
            courseId: assignment.courseId,
            universityId: assignment.universityId,
            studentUid: userProfile.uid,
            studentName: userProfile.displayName,
            content: cleanContent,
            status: 'submitted',
            submittedAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev,
        ];
      });
      showToast(`Submitted work for "${assignment.title}" (Preview).`);
    }
  }

  async function handleGradeSubmission(
    submission: Submission,
    assignment: Assignment,
    score: number,
    feedback: string,
  ) {
    const cleanScore = Math.max(0, Math.min(assignment.maxPoints, Math.round(score)));
    const cleanFeedback = feedback.trim();
    const nowIso = new Date().toISOString();

    if (firebaseUser) {
      await gradeSubmissionRecord(userProfile, submission, cleanScore, cleanFeedback, assignment.title);
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === submission.id
            ? {
                ...s,
                score: cleanScore,
                feedback: cleanFeedback,
                gradedByUid: userProfile.uid,
                status: 'graded',
                updatedAt: nowIso,
              }
            : s,
        ),
      );
      showToast(`Graded ${submission.studentName} (${cleanScore}/${assignment.maxPoints}).`);
    } else {
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === submission.id
            ? {
                ...s,
                score: cleanScore,
                feedback: cleanFeedback,
                gradedByUid: userProfile.uid,
                status: 'graded',
                updatedAt: nowIso,
              }
            : s,
        ),
      );
      if (submission.studentUid === userProfile.uid) {
        setNotifications((prev) => [
          {
            id: `notif_grade_${Date.now().toString(36)}`,
            recipientUid: userProfile.uid,
            universityId: submission.universityId,
            title: `Assignment Graded: ${assignment.title} (${cleanScore}/${assignment.maxPoints})`,
            body: cleanFeedback || `Your grade of ${cleanScore} points has been posted.`,
            type: 'grade',
            isRead: false,
            createdAt: nowIso,
          },
          ...prev,
        ]);
      }
      showToast(`Graded ${submission.studentName} (${cleanScore}/${assignment.maxPoints}) (Preview).`);
    }
  }

  async function handleCreateExamination(payload: {
    courseId: string;
    universityId: string;
    title: string;
    difficulty: Examination['difficulty'];
    language: LanguageCode;
    status: Examination['status'];
    questions: Examination['questions'];
  }): Promise<Examination> {
    const nowIso = new Date().toISOString();
    const id = firebaseUser
      ? await saveCourseExamination(userProfile, payload)
      : `exam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const created: Examination = {
      id,
      courseId: payload.courseId,
      universityId: payload.universityId,
      title: payload.title.trim(),
      difficulty: payload.difficulty,
      language: payload.language,
      status: payload.status,
      createdByUid: userProfile.uid,
      questions: payload.questions,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setExaminations((prev) => [created, ...prev]);

    if (payload.status === 'published' && !firebaseUser) {
      setNotifications((prev) => [
        {
          id: `notif_exam_${Date.now().toString(36)}`,
          recipientUid: userProfile.uid,
          universityId: payload.universityId,
          title: `Examination Published · ${created.title}`,
          body: `${created.questions.length} verified questions are now open for student practice.`,
          type: 'exam',
          isRead: false,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    }

    const label =
      payload.status === 'published'
        ? `Published "${created.title}".`
        : payload.status === 'approved'
          ? `Approved "${created.title}".`
          : `Saved draft "${created.title}".`;
    showToast(firebaseUser ? label : `${label} (Preview)`);
    return created;
  }

  async function handleUpdateExamination(
    examId: string,
    updates: {
      title?: string;
      difficulty?: Examination['difficulty'];
      language?: LanguageCode;
      status?: Examination['status'];
      questions?: Examination['questions'];
    },
  ) {
    if (firebaseUser) {
      await updateExaminationRecord(userProfile, examId, updates);
    }
    const nowIso = new Date().toISOString();
    setExaminations((prev) =>
      prev.map((exam) =>
        exam.id === examId
          ? {
              ...exam,
              ...(typeof updates.title === 'string' ? { title: updates.title.trim() } : {}),
              ...(updates.difficulty ? { difficulty: updates.difficulty } : {}),
              ...(updates.language ? { language: updates.language } : {}),
              ...(updates.status ? { status: updates.status } : {}),
              ...(Array.isArray(updates.questions) ? { questions: updates.questions } : {}),
              updatedAt: nowIso,
            }
          : exam,
      ),
    );
    const statusText = updates.status
      ? updates.status === 'published'
        ? 'Published examination to enrolled students.'
        : updates.status === 'approved'
          ? 'Approved draft for publication.'
          : 'Returned examination to draft.'
      : 'Saved examination question edits.';
    showToast(firebaseUser ? statusText : `${statusText} (Preview)`);
  }

  async function handleDeleteExamination(examId: string) {
    if (firebaseUser) {
      await deleteExaminationRecord(userProfile, examId);
    }
    setExaminations((prev) => prev.filter((exam) => exam.id !== examId));
    showToast(firebaseUser ? 'Examination removed.' : 'Examination removed (Preview).');
  }

  async function handleMarkNotificationRead(notificationId: string) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n)),
    );
    if (firebaseUser) {
      await markNotificationRead(notificationId).catch(() => {});
    }
  }

  async function handleMarkAllNotificationsRead() {
    const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (firebaseUser) {
      await Promise.all(unreadIds.map((id) => markNotificationRead(id).catch(() => {})));
    }
    showToast(language === 'am' ? 'ሁሉም ማሳወቂያዎች እንደተነበቡ ምልክት ተደርጓል።' : 'Marked all notifications as read.');
  }

  async function handleSaveProfile(updates: {
    displayName: string;
    universityId?: string;
    departmentId?: string;
    preferredLanguage: LanguageCode;
    requestedRole?: 'student' | 'teacher' | 'admin';
  }) {
    if (firebaseUser) {
      await updateOwnAcademicProfile(userProfile.uid, updates);
    }
    setUserProfile((prev) => ({ ...prev, ...updates }));
    showToast('Academic profile saved.');
  }

  async function handleUpdateUserRole(
    uid: string,
    role: UserRole,
    status: 'active' | 'pending' | 'suspended',
  ) {
    if (firebaseUser) {
      await updateUserRoleByAdmin(userProfile, uid, role, status);
    }
    setUsersList((prev) => prev.map((u) => (u.uid === uid ? { ...u, role, status } : u)));
    showToast('Updated user role.');
  }

  async function handleSeedCatalog() {
    if (!firebaseUser) return;
    await seedEthiopianCatalogToFirestore(userProfile);
    await loadFirestoreCatalog(userProfile);
    showToast('Seeded Ethiopian universities, departments, and courses to Firestore.');
  }

  const offlinePackMap = useMemo(
    () => new Map(offlinePacks.map((p) => [p.courseId, p])),
    [offlinePacks],
  );

  function handleSaveOfflinePack(course: Course) {
    const univ = univMap.get(course.universityId);
    const dept = deptMap.get(course.departmentId);
    const pack = buildOfflineStudyPack({
      course,
      universityName: univ?.name || 'Ethiopian University',
      departmentName: dept?.name,
      materials,
      assignments,
      examinations,
      role: effectiveRole,
    });
    const updated = saveOfflineStudyPack(pack);
    setOfflinePacks(updated);
    showToast(
      language === 'am'
        ? `${course.code} ከመስመር ውጭ ለማጥናት ተቀምጧል።`
        : `Saved ${course.code} Offline Study Pack (${pack.materials.length} notes, ${pack.examinations.length} exams).`,
    );
  }

  function handleRemoveOfflinePack(courseId: string) {
    const updated = removeOfflineStudyPack(courseId);
    setOfflinePacks(updated);
    showToast(language === 'am' ? 'ከመስመር ውጭ የተቀመጠው ጥቅል ተሰርዟል።' : 'Removed Offline Study Pack.');
  }

  function handleOpenOfflinePack(pack: OfflineStudyPack) {
    const existingCourse = courses.find((c) => c.id === pack.courseId);
    const targetCourse: Course = existingCourse ?? {
      id: pack.courseId,
      universityId: '',
      departmentId: '',
      code: pack.courseCode,
      title: pack.courseTitle,
      titleAm: pack.courseTitleAm,
      credits: pack.credits,
      semester: pack.semester,
      instructorUid: '',
      instructorName: pack.instructorName,
      status: 'published',
    };
    setSelectedExamId(undefined);
    setSelectedCourseTab('materials');
    setSelectedCourse(targetCourse);
  }

  function handleNavigateLanding(sectionId?: string) {
    setActiveScreen('landing');
    if (sectionId) {
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col">
        <TopNav
          language={language}
          isAuthenticated={Boolean(firebaseUser)}
          activeScreen={activeScreen}
          unreadNotificationsCount={unreadNotificationsCount}
          onNavigateLanding={handleNavigateLanding}
          onOpenWorkspace={() => setActiveScreen('workspace')}
          onOpenNotifications={() => {
            setRequestedWorkspaceTab('notifications');
            setActiveScreen('workspace');
          }}
          onOpenArchitecture={() => setActiveScreen('architecture')}
          onPrimaryAuthAction={() => {
            if (firebaseUser) {
              setActiveScreen('workspace');
            } else {
              handleSignIn();
            }
          }}
        />
        <OfflineIndicator language={language} cachedPackCount={offlinePacks.length} />

        {activeScreen === 'landing' && (
          <LandingView
            language={language}
            darkMode={darkMode}
            universities={universities}
            departments={departments}
            courses={courses}
            enrolledCourseIds={enrolledCourseIds}
            isAuthenticated={Boolean(firebaseUser)}
            onChangeLanguage={setLanguage}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onSignIn={handleSignIn}
            onEnterWorkspace={() => setActiveScreen('workspace')}
            onOpenCourse={(course) => {
              setSelectedExamId(undefined);
              setSelectedCourseTab('tutor');
              setSelectedCourse(course);
            }}
            onEnrollCourse={handleEnrollCourse}
          />
        )}

        {activeScreen === 'workspace' && (
          <WorkspacePortal
            language={language}
            darkMode={darkMode}
            isSignedIn={Boolean(firebaseUser)}
            activeUser={userProfile}
            universities={universities}
            departments={departments}
            courses={courses}
            materials={materials}
            enrollments={enrollments}
            assignments={assignments}
            submissions={submissions}
            examinations={examinations}
            learningProgress={learningProgress}
            notifications={notifications}
            aiUsage={aiUsage}
            usersList={usersList}
            auditLogs={auditLogs}
            offlinePacks={offlinePacks}
            previewRole={previewRole}
            requestedTab={requestedWorkspaceTab}
            onClearRequestedTab={() => setRequestedWorkspaceTab(undefined)}
            onChangePreviewRole={setPreviewRole}
            onChangeLanguage={setLanguage}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onSaveProfile={handleSaveProfile}
            onCreateUniversity={handleCreateUniversity}
            onCreateDepartment={handleCreateDepartment}
            onDeleteDepartment={handleDeleteDepartment}
            onCreateCourse={handleCreateCourse}
            onEnrollCourse={handleEnrollCourse}
            onUpdateUserRole={handleUpdateUserRole}
            onUpdateExamination={handleUpdateExamination}
            onDeleteExamination={handleDeleteExamination}
            onSaveOfflinePack={handleSaveOfflinePack}
            onRemoveOfflinePack={handleRemoveOfflinePack}
            onOpenOfflinePack={handleOpenOfflinePack}
            onOpenCourse={(course, tab = 'tutor') => {
              setSelectedExamId(undefined);
              setSelectedCourseTab(tab);
              setSelectedCourse(course);
            }}
            onOpenExam={(course, examId) => {
              setSelectedExamId(examId);
              setSelectedCourseTab('exam');
              setSelectedCourse(course);
            }}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onSeedCatalog={handleSeedCatalog}
          />
        )}

        {activeScreen === 'architecture' && (
          <ArchitectureDocsView
            language={language}
            onBack={() => setActiveScreen('landing')}
          />
        )}

        {selectedCourse && (
          <CourseWorkspaceModal
            course={selectedCourse}
            university={univMap.get(selectedCourse.universityId)}
            department={deptMap.get(selectedCourse.departmentId)}
            materials={materials}
            assignments={assignments}
            submissions={submissions}
            examinations={examinations}
            offlinePack={offlinePackMap.get(selectedCourse.id) ?? null}
            language={language}
            isAuthenticated={Boolean(firebaseUser)}
            isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
            initialTab={selectedCourseTab}
            initialExamId={selectedExamId}
            canManageMaterials={canManageMaterials}
            canDeleteAllMaterials={canDeleteAllMaterials}
            currentUserUid={userProfile.uid}
            userProfile={userProfile}
            userRole={effectiveRole}
            onSignIn={handleSignIn}
            onCreateMaterial={handleCreateMaterial}
            onDeleteMaterial={handleDeleteMaterial}
            onCreateAssignment={handleCreateAssignment}
            onSubmitAssignment={handleSubmitAssignment}
            onGradeSubmission={handleGradeSubmission}
            onCreateExamination={handleCreateExamination}
            onUpdateExamination={handleUpdateExamination}
            onDeleteExamination={handleDeleteExamination}
            onSaveOfflinePack={handleSaveOfflinePack}
            onRemoveOfflinePack={handleRemoveOfflinePack}
            onProgressUpdated={(updated) => {
              setLearningProgress((prev) => {
                const rest = prev.filter((p) => p.id !== updated.id);
                return [updated, ...rest];
              });
            }}
            onEnroll={handleEnrollCourse}
            onClose={() => {
              setSelectedCourse(null);
              setSelectedExamId(undefined);
            }}
          />
        )}

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border text-xs font-medium shadow-sm ${
              toast.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}

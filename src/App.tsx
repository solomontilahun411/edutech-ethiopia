import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, logOut, signInWithGoogle, testConnection } from './lib/firebase';
import {
  createCourseRecord,
  createDepartmentRecord,
  createMaterialRecord,
  createUniversityRecord,
  deleteDepartmentRecord,
  deleteMaterialRecord,
  enrollStudentInCourse,
  ensureUserProfile,
  listAuditLogsForSuperAdmin,
  listCourses,
  listDepartments,
  listMaterialsForUser,
  listStudentEnrollments,
  listUniversities,
  listUsersForAdmin,
  seedEthiopianCatalogToFirestore,
  updateOwnAcademicProfile,
  updateUserRoleByAdmin,
} from './lib/firestoreService';
import { canManageCourses, sanitizeMaterialPayload } from './lib/academicRules';
import {
  SEED_COURSES,
  SEED_DEPARTMENTS,
  SEED_MATERIALS,
  SEED_UNIVERSITIES,
} from './lib/seedData';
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
} from './types/academic';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopNav } from './components/TopNav';
import { LandingView } from './components/LandingView';
import { WorkspacePortal } from './components/WorkspacePortal';
import { CourseWorkspaceModal } from './components/CourseWorkspaceModal';
import { ArchitectureDocsView } from './components/ArchitectureDocsView';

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
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([PREVIEW_USER]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [selectedCourseTab, setSelectedCourseTab] = useState<'tutor' | 'materials' | 'exam'>('tutor');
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
      const [univRows, deptRows, courseRows, enrollRows] = await Promise.all([
        listUniversities(),
        listDepartments(),
        listCourses(),
        listStudentEnrollments(profile.uid),
      ]);

      if (univRows.length > 0) setUniversities(univRows);
      if (deptRows.length > 0) setDepartments(deptRows);
      if (courseRows.length > 0) setCourses(courseRows);
      setEnrollments(enrollRows);

      const activeCourseIds = enrollRows
        .filter((e) => e.status === 'active')
        .map((e) => e.courseId);
      const matRows = await listMaterialsForUser(profile, activeCourseIds);
      if (courseRows.length > 0) {
        setMaterials(matRows);
      } else if (matRows.length > 0) {
        setMaterials(matRows);
      }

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
        setEnrollments([]);
        setMaterials(SEED_MATERIALS);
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
        const refreshedMaterials = await listMaterialsForUser(userProfile, updatedEnrolledIds);
        if (refreshedMaterials.length > 0) {
          setMaterials(refreshedMaterials);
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
          onNavigateLanding={handleNavigateLanding}
          onOpenWorkspace={() => setActiveScreen('workspace')}
          onOpenArchitecture={() => setActiveScreen('architecture')}
          onPrimaryAuthAction={() => {
            if (firebaseUser) {
              setActiveScreen('workspace');
            } else {
              handleSignIn();
            }
          }}
        />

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
            usersList={usersList}
            auditLogs={auditLogs}
            previewRole={previewRole}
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
            onOpenCourse={(course, tab = 'tutor') => {
              setSelectedCourseTab(tab);
              setSelectedCourse(course);
            }}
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
            language={language}
            isAuthenticated={Boolean(firebaseUser)}
            isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
            initialTab={selectedCourseTab}
            canManageMaterials={canManageMaterials}
            canDeleteAllMaterials={canDeleteAllMaterials}
            currentUserUid={userProfile.uid}
            userProfile={userProfile}
            userRole={effectiveRole}
            onSignIn={handleSignIn}
            onCreateMaterial={handleCreateMaterial}
            onDeleteMaterial={handleDeleteMaterial}
            onEnroll={handleEnrollCourse}
            onClose={() => setSelectedCourse(null)}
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

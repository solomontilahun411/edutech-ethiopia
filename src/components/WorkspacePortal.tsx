import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Compass,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Layers,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AiUsageRecord,
  Assignment,
  AuditLogEntry,
  Course,
  Department,
  Enrollment,
  ExamQuestion,
  Examination,
  LanguageCode,
  LearningMaterial,
  LearningProgress,
  NotificationRecord,
  Submission,
  University,
  UserProfile,
  UserRole,
} from '../types/academic';
import {
  canManageCourses,
  canManageInstitutions,
  canManageRoles,
  canViewAuditLogs,
  ETHIOPIAN_COLLEGES,
  filterCourses,
  filterDepartments,
  filterExaminationsForQueue,
  normalizeUniversityCode,
  validateCourseInput,
  validateDepartmentInput,
  validateExaminationUpdate,
  validateUniversityInput,
} from '../lib/academicRules';
import {
  computeLearningAnalyticsSummary,
  countUnreadNotifications,
  generateStudyRecommendations,
  sortNotificationsByPriority,
} from '../lib/learningAnalytics';
import { getCopy, LANGUAGES } from '../lib/i18n';
import { getUniversityCampusVisual } from '../lib/campusImages';
import {
  exportStudyPackMarkdown,
  formatPackSizeKb,
  type OfflineStudyPack,
} from '../lib/offlineStudyPacks';
import { TeacherToolsPanel } from './TeacherToolsPanel';
import { PWAInstallButton } from './PWAInstallButton';

export type WorkspaceTab =
  | 'overview'
  | 'universities'
  | 'departments'
  | 'courses'
  | 'assignments'
  | 'exams'
  | 'faculty_tools'
  | 'notifications'
  | 'users'
  | 'audit'
  | 'settings';

interface WorkspacePortalProps {
  language: LanguageCode;
  darkMode: boolean;
  isSignedIn: boolean;
  activeUser: UserProfile;
  universities: University[];
  departments: Department[];
  courses: Course[];
  materials: LearningMaterial[];
  enrollments: Enrollment[];
  assignments: Assignment[];
  submissions: Submission[];
  examinations: Examination[];
  learningProgress: LearningProgress[];
  notifications: NotificationRecord[];
  aiUsage: AiUsageRecord[];
  usersList: UserProfile[];
  auditLogs: AuditLogEntry[];
  offlinePacks?: OfflineStudyPack[];
  previewRole: UserRole;
  requestedTab?: WorkspaceTab;
  onClearRequestedTab?: () => void;
  onChangePreviewRole: (role: UserRole) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onToggleDarkMode: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveProfile: (updates: {
    displayName: string;
    universityId?: string;
    departmentId?: string;
    preferredLanguage: LanguageCode;
    requestedRole?: 'student' | 'teacher' | 'admin';
  }) => Promise<void>;
  onCreateUniversity: (payload: Omit<University, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onCreateDepartment: (payload: Omit<Department, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteDepartment: (departmentId: string) => Promise<void>;
  onCreateCourse: (payload: Omit<Course, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onEnrollCourse: (course: Course) => Promise<void>;
  onUpdateUserRole: (uid: string, role: UserRole, status: 'active' | 'pending' | 'suspended') => Promise<void>;
  onUpdateExamination: (
    examId: string,
    updates: {
      title?: string;
      difficulty?: Examination['difficulty'];
      language?: LanguageCode;
      status?: Examination['status'];
      questions?: ExamQuestion[];
    },
  ) => Promise<void>;
  onDeleteExamination: (examId: string) => Promise<void>;
  onSaveOfflinePack?: (course: Course) => void;
  onRemoveOfflinePack?: (courseId: string) => void;
  onOpenOfflinePack?: (pack: OfflineStudyPack) => void;
  onOpenCourse: (course: Course, tab?: 'tutor' | 'materials' | 'exam' | 'assignments') => void;
  onOpenExam: (course: Course, examId: string) => void;
  onMarkNotificationRead: (notificationId: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onSeedCatalog: () => Promise<void>;
}

export const WorkspacePortal: React.FC<WorkspacePortalProps> = ({
  language,
  darkMode,
  isSignedIn,
  activeUser,
  universities,
  departments,
  courses,
  materials,
  enrollments,
  assignments,
  submissions,
  examinations,
  learningProgress,
  notifications,
  aiUsage,
  usersList,
  auditLogs,
  offlinePacks = [],
  previewRole,
  requestedTab,
  onClearRequestedTab,
  onChangePreviewRole,
  onChangeLanguage,
  onToggleDarkMode,
  onSignIn,
  onSignOut,
  onSaveProfile,
  onCreateUniversity,
  onCreateDepartment,
  onDeleteDepartment,
  onCreateCourse,
  onEnrollCourse,
  onUpdateUserRole,
  onUpdateExamination,
  onDeleteExamination,
  onSaveOfflinePack,
  onRemoveOfflinePack,
  onOpenOfflinePack,
  onOpenCourse,
  onOpenExam,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSeedCatalog,
}) => {
  const t = getCopy(language);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [courseSearch, setCourseSearch] = useState('');
  const [univFilter, setUnivFilter] = useState('all');
  const [deptSearch, setDeptSearch] = useState('');
  const [deptUnivFilter, setDeptUnivFilter] = useState('all');
  const [deptCollegeFilter, setDeptCollegeFilter] = useState('all');
  const [assignStatusFilter, setAssignStatusFilter] = useState<'all' | 'pending' | 'submitted' | 'graded'>('all');
  const [examStatusFilter, setExamStatusFilter] = useState<'all' | 'draft' | 'approved' | 'published'>('all');
  const [examCourseFilter, setExamCourseFilter] = useState('all');
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [editExamTitle, setEditExamTitle] = useState('');
  const [editExamQuestions, setEditExamQuestions] = useState<ExamQuestion[]>([]);
  const [editExamError, setEditExamError] = useState<string | null>(null);
  const [busyExamId, setBusyExamId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [failedCampusImgs, setFailedCampusImgs] = useState<Record<string, boolean>>({});
  const [showAllOverviewCampuses, setShowAllOverviewCampuses] = useState(false);

  // University Form State
  const [uName, setUName] = useState('');
  const [uNameAm, setUNameAm] = useState('');
  const [uCode, setUCode] = useState('');
  const [uRegion, setURegion] = useState('');
  const [uCity, setUCity] = useState('');
  const [uWebsite, setUWebsite] = useState('');
  const [uErrors, setUErrors] = useState<Record<string, string>>({});

  // Department Form State
  const [dUnivId, setDUnivId] = useState(universities[0]?.id || '');
  const [dCollege, setDCollege] = useState<string>(ETHIOPIAN_COLLEGES[0].name);
  const [dName, setDName] = useState('');
  const [dNameAm, setDNameAm] = useState('');
  const [dCode, setDCode] = useState('');
  const [dHead, setDHead] = useState('');
  const [dErrors, setDErrors] = useState<Record<string, string>>({});

  // Course Form State
  const [cUnivId, setCUnivId] = useState(universities[0]?.id || '');
  const [cDeptId, setCDeptId] = useState(departments[0]?.id || '');
  const [cCode, setCCode] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cTitleAm, setCTitleAm] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cCredits, setCCredits] = useState(3);
  const [cSemester, setCSemester] = useState('Year II · Sem I');
  const [cErrors, setCErrors] = useState<Record<string, string>>({});

  // Profile Form State
  const [pName, setPName] = useState(activeUser.displayName || '');
  const [pUnivId, setPUnivId] = useState(activeUser.universityId || universities[0]?.id || '');
  const [pDeptId, setPDeptId] = useState(activeUser.departmentId || '');
  const [pRequestedRole, setPRequestedRole] = useState<'student' | 'teacher' | 'admin'>(
    activeUser.requestedRole || 'student',
  );

  useEffect(() => {
    setPName(activeUser.displayName || '');
    setPUnivId(activeUser.universityId || universities[0]?.id || '');
    setPDeptId(activeUser.departmentId || '');
    setPRequestedRole(activeUser.requestedRole || 'student');
  }, [
    activeUser.uid,
    activeUser.displayName,
    activeUser.universityId,
    activeUser.departmentId,
    activeUser.requestedRole,
    universities,
  ]);

  useEffect(() => {
    if (!dUnivId && universities[0]?.id) {
      setDUnivId(universities[0].id);
    }
    if (!cUnivId && universities[0]?.id) {
      setCUnivId(universities[0].id);
    }
  }, [universities, dUnivId, cUnivId]);

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
      onClearRequestedTab?.();
    }
  }, [requestedTab, onClearRequestedTab]);

  const effectiveRole: UserRole = isSignedIn ? activeUser.role : previewRole;

  const enrolledIds = useMemo(() => new Set(enrollments.map((e) => e.courseId)), [enrollments]);
  const offlinePackIds = useMemo(() => new Set(offlinePacks.map((p) => p.courseId)), [offlinePacks]);
  const univMap = useMemo(() => new Map(universities.map((u) => [u.id, u])), [universities]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  function handleDownloadPackMarkdown(pack: OfflineStudyPack) {
    const md = exportStudyPackMarkdown(pack, language);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${pack.courseCode.toLowerCase()}-study-pack.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const unreadNotificationsCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications],
  );
  const sortedNotifications = useMemo(
    () => sortNotificationsByPriority(notifications),
    [notifications],
  );

  const analyticsSummary = useMemo(
    () =>
      computeLearningAnalyticsSummary({
        studentUid: activeUser.uid,
        courses,
        enrollments,
        learningProgress,
        assignments,
        submissions,
        aiUsage,
        language,
      }),
    [activeUser.uid, courses, enrollments, learningProgress, assignments, submissions, aiUsage, language],
  );

  const studyRecommendations = useMemo(
    () =>
      generateStudyRecommendations({
        studentUid: activeUser.uid,
        courses,
        enrollments,
        learningProgress,
        assignments,
        submissions,
        aiUsage,
        language,
      }),
    [activeUser.uid, courses, enrollments, learningProgress, assignments, submissions, aiUsage, language],
  );

  const filteredDepartments = useMemo(
    () =>
      filterDepartments({
        departments,
        universityId: deptUnivFilter,
        college: deptCollegeFilter,
        search: deptSearch,
      }),
    [departments, deptUnivFilter, deptCollegeFilter, deptSearch],
  );

  const filteredCourses = useMemo(
    () => filterCourses({ courses, universityId: univFilter, search: courseSearch }),
    [courses, univFilter, courseSearch],
  );

  const visiblePortalAssignments = useMemo(() => {
    const canGrade = canManageCourses(effectiveRole);
    const list = canGrade
      ? assignments
      : assignments.filter((a) => a.status === 'published');
    return [...list]
      .filter((assign) => {
        if (assignStatusFilter === 'all') return true;
        const mySub = submissions.find(
          (s) => s.assignmentId === assign.id && s.studentUid === activeUser.uid,
        );
        const anySubmitted = submissions.some(
          (s) => s.assignmentId === assign.id && s.status === 'submitted',
        );
        if (canGrade) {
          if (assignStatusFilter === 'pending') return anySubmitted;
          if (assignStatusFilter === 'submitted') return anySubmitted;
          if (assignStatusFilter === 'graded') {
            return submissions.some((s) => s.assignmentId === assign.id && s.status === 'graded');
          }
          return true;
        }
        if (assignStatusFilter === 'pending') return !mySub;
        if (assignStatusFilter === 'submitted') return mySub?.status === 'submitted';
        if (assignStatusFilter === 'graded') return mySub?.status === 'graded';
        return true;
      })
      .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));
  }, [assignments, submissions, effectiveRole, activeUser.uid, assignStatusFilter]);

  const visiblePortalExams = useMemo(
    () =>
      filterExaminationsForQueue({
        examinations,
        role: effectiveRole,
        statusFilter: canManageCourses(effectiveRole) ? examStatusFilter : 'published',
        courseId: examCourseFilter,
      }),
    [examinations, effectiveRole, examStatusFilter, examCourseFilter],
  );

  const pendingApprovalCount = useMemo(
    () => examinations.filter((e) => e.status === 'draft' || e.status === 'approved').length,
    [examinations],
  );

  const deptOptionsForCourseForm = useMemo(
    () => departments.filter((d) => !cUnivId || d.universityId === cUnivId),
    [departments, cUnivId],
  );

  const deptOptionsForProfile = useMemo(
    () => departments.filter((d) => !pUnivId || d.universityId === pUnivId),
    [departments, pUnivId],
  );

  function startEditingExam(exam: Examination) {
    setEditingExamId(exam.id);
    setEditExamTitle(exam.title);
    setEditExamQuestions(
      exam.questions.map((q) => ({
        ...q,
        options: [...q.options],
      })),
    );
    setEditExamError(null);
  }

  async function handleSavePortalExamEdits(exam: Examination) {
    if (busyExamId) return;
    const cleanedQuestions = editExamQuestions.map((q) => {
      const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
      const safeAnswer = cleanOpts.includes(q.correctAnswer.trim())
        ? q.correctAnswer.trim()
        : cleanOpts[0] || '';
      return {
        ...q,
        prompt: q.prompt.trim(),
        options: cleanOpts,
        correctAnswer: safeAnswer,
        explanation: q.explanation.trim(),
      };
    });
    const validation = validateExaminationUpdate({
      title: editExamTitle,
      questions: cleanedQuestions,
      status: exam.status,
    });
    if (!validation.valid) {
      setEditExamError(Object.values(validation.errors)[0] || 'Please check examination inputs.');
      return;
    }
    setEditExamError(null);
    setBusyExamId(exam.id);
    try {
      await onUpdateExamination(exam.id, {
        title: editExamTitle.trim(),
        questions: cleanedQuestions,
      });
      setEditingExamId(null);
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleTransitionPortalExam(exam: Examination, nextStatus: Examination['status']) {
    if (busyExamId) return;
    setBusyExamId(exam.id);
    try {
      await onUpdateExamination(exam.id, { status: nextStatus });
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleDeletePortalExam(examId: string) {
    if (busyExamId) return;
    setBusyExamId(examId);
    try {
      await onDeleteExamination(examId);
      if (editingExamId === examId) {
        setEditingExamId(null);
      }
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleUniversitySubmit(e: React.FormEvent) {
    e.preventDefault();
    const check = validateUniversityInput({
      name: uName,
      code: uCode,
      region: uRegion,
      city: uCity,
    });
    if (!check.valid) {
      setUErrors(check.errors);
      return;
    }
    setUErrors({});
    setBusyAction(true);
    try {
      await onCreateUniversity({
        name: uName.trim(),
        nameAm: uNameAm.trim(),
        code: normalizeUniversityCode(uCode),
        region: uRegion.trim(),
        city: uCity.trim(),
        website: uWebsite.trim(),
        status: 'active',
      });
      setUName('');
      setUNameAm('');
      setUCode('');
      setURegion('');
      setUCity('');
      setUWebsite('');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDepartmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetUniv = dUnivId || universities[0]?.id || '';
    const check = validateDepartmentInput({
      universityId: targetUniv,
      name: dName,
      code: dCode,
    });
    if (!check.valid) {
      setDErrors(check.errors);
      return;
    }
    setDErrors({});
    setBusyAction(true);
    const collegeEntry = ETHIOPIAN_COLLEGES.find((c) => c.name === dCollege);
    try {
      await onCreateDepartment({
        universityId: targetUniv,
        college: collegeEntry?.name || dCollege,
        collegeAm: collegeEntry?.nameAm || '',
        name: dName.trim(),
        nameAm: dNameAm.trim(),
        code: dCode.trim().toUpperCase(),
        headName: dHead.trim(),
        status: 'active',
      });
      setDName('');
      setDNameAm('');
      setDCode('');
      setDHead('');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCourseSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetUniv = cUnivId || universities[0]?.id || '';
    const targetDept = cDeptId || deptOptionsForCourseForm[0]?.id || '';
    const check = validateCourseInput({
      universityId: targetUniv,
      departmentId: targetDept,
      code: cCode,
      title: cTitle,
      credits: Number(cCredits),
      semester: cSemester,
    });
    if (!check.valid) {
      setCErrors(check.errors);
      return;
    }
    setCErrors({});
    setBusyAction(true);
    try {
      await onCreateCourse({
        universityId: targetUniv,
        departmentId: targetDept,
        code: cCode.trim().toUpperCase(),
        title: cTitle.trim(),
        titleAm: cTitleAm.trim(),
        description: cDesc.trim(),
        descriptionAm: '',
        credits: Number(cCredits),
        semester: cSemester.trim(),
        instructorUid: activeUser.uid,
        instructorName: activeUser.displayName,
        status: 'published',
      });
      setCCode('');
      setCTitle('');
      setCTitleAm('');
      setCDesc('');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pName.trim()) return;
    setBusyAction(true);
    try {
      await onSaveProfile({
        displayName: pName.trim(),
        universityId: pUnivId,
        departmentId: pDeptId,
        preferredLanguage: language,
        requestedRole: pRequestedRole,
      });
    } finally {
      setBusyAction(false);
    }
  }

  const navItems: {
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    countBadge?: number;
  }[] = [
    { id: 'overview', label: t.portalOverview, icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'universities', label: t.portalUniversities, icon: <Building2 className="w-4 h-4" />, visible: true },
    { id: 'departments', label: t.portalDepartments, icon: <Layers className="w-4 h-4" />, visible: true },
    { id: 'courses', label: t.portalCourses, icon: <BookOpen className="w-4 h-4" />, visible: true },
    {
      id: 'assignments',
      label: t.portalAssignments,
      icon: <ClipboardCheck className="w-4 h-4" />,
      visible: true,
      countBadge:
        canManageCourses(effectiveRole)
          ? submissions.filter((s) => s.status === 'submitted').length
          : analyticsSummary.pendingAssignmentsCount,
    },
    {
      id: 'exams',
      label: t.portalExams,
      icon: <FileCheck2 className="w-4 h-4" />,
      visible: true,
      countBadge: canManageCourses(effectiveRole)
        ? pendingApprovalCount
        : examinations.filter((e) => e.status === 'published').length,
    },
    {
      id: 'faculty_tools',
      label: t.portalFacultyTools,
      icon: <FileSpreadsheet className="w-4 h-4" />,
      visible: canManageCourses(effectiveRole),
    },
    {
      id: 'notifications',
      label: t.portalNotifications,
      icon: <Bell className="w-4 h-4" />,
      visible: true,
      countBadge: unreadNotificationsCount,
    },
    {
      id: 'users',
      label: t.portalUsers,
      icon: <Users className="w-4 h-4" />,
      visible: canManageRoles(effectiveRole),
    },
    {
      id: 'audit',
      label: t.portalAudit,
      icon: <Shield className="w-4 h-4" />,
      visible: canViewAuditLogs(effectiveRole),
    },
    { id: 'settings', label: t.portalSettings, icon: <Settings className="w-4 h-4" />, visible: true },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Rail */}
      <aside className="print-hide w-full lg:w-64 shrink-0 bg-white dark:bg-slate-950 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-6">
        <div>
          <div className="px-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="text-xs font-medium text-[#0D9488] uppercase tracking-wider">
              {effectiveRole.replace('_', ' ')}
            </div>
            <div className="font-display font-semibold text-sm text-slate-900 dark:text-white mt-0.5 truncate">
              {activeUser.displayName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {isSignedIn ? activeUser.email : 'Interactive Preview Session'}
            </div>
          </div>

          <nav aria-label="Workspace Sections" className="mt-4 flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems
              .filter((item) => item.visible)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center justify-between gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === item.id
                      ? 'bg-[#0F2D52] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {typeof item.countBadge === 'number' && item.countBadge > 0 && (
                    <span
                      className={`font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                        activeTab === item.id
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-[#0D9488]'
                      }`}
                    >
                      {item.countBadge}
                    </span>
                  )}
                </button>
              ))}
          </nav>
        </div>

        <div className="hidden lg:flex flex-col gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          {!isSignedIn && (
            <div>
              <label htmlFor="preview-role-select" className="block text-xs text-slate-500 mb-1">
                Preview Role View
              </label>
              <select
                id="preview-role-select"
                value={previewRole}
                onChange={(e) => onChangePreviewRole(e.target.value as UserRole)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="student">{t.roleStudent}</option>
                <option value="teacher">{t.roleTeacher}</option>
                <option value="admin">{t.roleAdmin}</option>
                <option value="super_admin">{t.roleSuperAdmin}</option>
              </select>
            </div>
          )}

          {isSignedIn ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="px-3 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer"
            >
              {t.heroPrimaryCta}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        {/* Contextual Header Bar */}
        <div className="print-hide flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              EduTech Ethiopia / {navItems.find((n) => n.id === activeTab)?.label}
            </div>
            <h1 className="font-display text-2xl font-bold text-[#0F2D52] dark:text-white mt-0.5">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-900 rounded-lg">
              {LANGUAGES.filter((l) => l.ready).map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => onChangeLanguage(lang.code)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    language === lang.code
                      ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang.nativeLabel}
                </button>
              ))}
            </div>
            {!isSignedIn && (
              <select
                aria-label="Preview Role Switcher"
                value={previewRole}
                onChange={(e) => onChangePreviewRole(e.target.value as UserRole)}
                className="lg:hidden px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="student">{t.roleStudent}</option>
                <option value="teacher">{t.roleTeacher}</option>
                <option value="admin">{t.roleAdmin}</option>
                <option value="super_admin">{t.roleSuperAdmin}</option>
              </select>
            )}
          </div>
        </div>

        {!isSignedIn && (
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Previewing as <strong className="text-slate-900 dark:text-white">{previewRole.replace('_', ' ')}</strong>. Sign in with Google to persist changes to your institution&apos;s Firestore database.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-1.5 text-xs font-semibold bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.heroPrimaryCta}
            </button>
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500">{t.portalUniversities}</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{universities.length}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500">{t.portalDepartments}</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{departments.length}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500">{t.portalCourses}</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{courses.length}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-500">My Enrollments</div>
                <div className="text-2xl font-bold font-mono-tabular text-[#0D9488] mt-1">
                  {enrollments.length}
                </div>
              </div>
            </div>

            {isSignedIn && canManageInstitutions(effectiveRole) && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold">Institutional Catalog Provisioning</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Sync the default Ethiopian universities, departments, courses, and lecture notes into Firestore.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSeedCatalog}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-4 h-4" aria-hidden="true" />
                  <span>Seed Ethiopian Institutions</span>
                </button>
              </div>
            )}

            {/* Learning Analytics & Study Recommendations Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#0D9488]" aria-hidden="true" />
                    <h2 className="font-display text-base font-semibold">{t.analyticsHeading}</h2>
                  </div>
                  <span className="text-xs font-mono-tabular text-slate-500">
                    {analyticsSummary.totalAiSessions} AI {language === 'am' ? 'ጥያቄዎች' : 'Sessions'} ·{' '}
                    {analyticsSummary.totalEstimatedTokens.toLocaleString()} tokens
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500">
                      {language === 'am' ? 'አማካይ ብቃት' : 'Avg Mastery'}
                    </div>
                    <div className="text-lg font-bold font-mono-tabular text-[#0F2D52] dark:text-white mt-0.5">
                      {analyticsSummary.averageMasteryScore}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500">
                      {language === 'am' ? 'ያልተላኩ ሥራዎች' : 'Pending Work'}
                    </div>
                    <div className="text-lg font-bold font-mono-tabular text-[#CA8A04] mt-0.5">
                      {analyticsSummary.pendingAssignmentsCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500">
                      {language === 'am' ? 'የተወሰዱ ፈተናዎች' : 'Exams Taken'}
                    </div>
                    <div className="text-lg font-bold font-mono-tabular text-[#0D9488] mt-0.5">
                      {analyticsSummary.totalExamsTaken}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] text-slate-500">
                      {language === 'am' ? 'የተመዘኑ ሥራዎች' : 'Graded Avg'}
                    </div>
                    <div className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-white mt-0.5">
                      {analyticsSummary.averageAssignmentPercent !== null
                        ? `${analyticsSummary.averageAssignmentPercent}%`
                        : '—'}
                    </div>
                  </div>
                </div>

                {analyticsSummary.courseBreakdowns.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    {language === 'am'
                      ? 'በኮርሶች ሲመዘገቡ የእርስዎ የትምህርት ትንታኔ እዚህ ይታያል።'
                      : 'Enroll in courses to track mastery scores, exams taken, and coursework analytics.'}
                  </p>
                ) : (
                  <div className="space-y-3 pt-1">
                    {analyticsSummary.courseBreakdowns.map((item) => {
                      const courseObj = courseMap.get(item.courseId);
                      return (
                        <div key={item.courseId} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <button
                              type="button"
                              onClick={() => courseObj && onOpenCourse(courseObj, 'tutor')}
                              className="font-medium text-slate-900 dark:text-white hover:text-[#0D9488] text-left truncate cursor-pointer"
                            >
                              <span className="font-mono-tabular text-[#0F2D52] dark:text-[#2dd4bf] mr-1.5">
                                {item.courseCode}
                              </span>
                              {item.courseTitle}
                            </button>
                            <span className="font-mono-tabular text-slate-600 dark:text-slate-300 shrink-0">
                              {item.masteryScore}% · {item.submittedAssignments}/{item.publishedAssignments}{' '}
                              {language === 'am' ? 'ሥራ' : 'assign'}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0D9488] transition-all"
                              style={{ width: `${Math.max(4, item.masteryScore)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-[#CA8A04]" aria-hidden="true" />
                    <h2 className="font-display text-base font-semibold">{t.recommendationsHeading}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('assignments')}
                    className="text-xs font-medium text-[#0D9488] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {t.portalAssignments} →
                  </button>
                </div>

                {studyRecommendations.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {language === 'am'
                      ? 'ሁሉም የአሁኑ ተግባራት ተጠናቀዋል።'
                      : 'All enrolled coursework and diagnostics are up to date.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {studyRecommendations.map((rec) => {
                      const targetCourse = courseMap.get(rec.courseId);
                      return (
                        <div
                          key={rec.id}
                          className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                              {rec.courseCode}
                            </span>
                            <span
                              className={`uppercase font-semibold ${
                                rec.priority === 'high'
                                  ? 'text-[#CA8A04]'
                                  : rec.priority === 'medium'
                                    ? 'text-[#0D9488]'
                                    : 'text-slate-500'
                              }`}
                            >
                              {rec.priority} priority
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            {rec.title}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {rec.reason}
                          </p>
                          {targetCourse && (
                            <button
                              type="button"
                              onClick={() => onOpenCourse(targetCourse, rec.actionTab)}
                              className="inline-flex items-center text-xs font-medium text-[#0F2D52] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                            >
                              {rec.ctaLabel} →
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold">Active Academic Courses</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('courses')}
                  className="text-xs font-medium text-[#0D9488] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Browse All Courses →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {courses.slice(0, 5).map((course) => {
                  const univ = univMap.get(course.universityId);
                  return (
                    <div key={course.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 font-mono-tabular">
                          {course.code} · {univ?.code || 'ETH'} · {course.credits} Cr
                        </div>
                        <div className="text-sm font-semibold mt-0.5">
                          {language === 'am' && course.titleAm ? course.titleAm : course.title}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenCourse(course)}
                        className="px-3 py-1.5 text-xs font-medium bg-[#0F2D52] text-white rounded-lg hover:bg-[#163d6e] transition-colors cursor-pointer"
                      >
                        {t.openCourseAction}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Offline Study Packs Card */}
            <div
              id="offline-library-card"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <HardDrive className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-base font-semibold">{t.offlineLibraryHeading}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t.offlineLibrarySubheading}
                    </p>
                  </div>
                </div>
                <span className="font-mono-tabular text-xs font-semibold text-[#0D9488]">
                  {offlinePacks.length} {language === 'am' ? 'ጥቅሎች' : 'cached'}
                </span>
              </div>

              {offlinePacks.length === 0 ? (
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    {language === 'am'
                      ? 'ማንኛውንም ኮርስ ከፍተው "ከመስመር ውጭ አስቀምጥ" በመጫን ያለ ኢንተርኔት ለማጥናት ማስቀመጥ ይችላሉ።'
                      : 'Open any course or click "Save Offline Pack" in the Courses catalog to cache lecture notes and practice exams on this device.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('courses')}
                    className="px-3 py-1.5 font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    {t.portalCourses} →
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {offlinePacks.map((pack) => (
                    <div
                      key={pack.courseId}
                      className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-500">
                          <span className="font-semibold text-[#0F2D52] dark:text-[#2dd4bf]">
                            {pack.courseCode}
                          </span>
                          <span>{formatPackSizeKb(pack.estimatedBytes)}</span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                          {language === 'am' && pack.courseTitleAm ? pack.courseTitleAm : pack.courseTitle}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {pack.materials.length} {language === 'am' ? 'ሰነዶች' : 'materials'} ·{' '}
                          {pack.examinations.length} {language === 'am' ? 'ፈተናዎች' : 'exams'} ·{' '}
                          {pack.assignments.length} {language === 'am' ? 'ሥራዎች' : 'assignments'}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          {onOpenOfflinePack && (
                            <button
                              type="button"
                              onClick={() => onOpenOfflinePack(pack)}
                              className="px-2.5 py-1 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-md cursor-pointer"
                            >
                              {language === 'am' ? 'ክፈት' : 'Open Offline'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDownloadPackMarkdown(pack)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900 rounded-md cursor-pointer"
                          >
                            <Download className="w-3 h-3 text-[#0D9488]" aria-hidden="true" />
                            <span>.md</span>
                          </button>
                        </div>
                        {onRemoveOfflinePack && (
                          <button
                            type="button"
                            onClick={() => onRemoveOfflinePack(pack.courseId)}
                            aria-label={`${t.removeOfflinePack} ${pack.courseCode}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Ethiopian Partner University Campuses Visual Showcase */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    {language === 'am' ? 'የኢትዮጵያ ዩኒቨርሲቲ ካምፓሶች' : 'Ethiopian Partner University Campuses'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {language === 'am'
                      ? 'የአባል ዩኒቨርሲቲዎች ካምፓስ ገጽታ — ኮርሶችን ለማየት አንዱን ይምረጡ።'
                      : 'Explore active Ethiopian university campuses and jump directly into their courses.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('universities')}
                  className="text-xs font-medium text-[#0D9488] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  {language === 'am' ? 'ሁሉንም ዩኒቨርሲቲዎች እይ →' : 'View All Universities →'}
                </button>
              </div>
              {(() => {
                const photoUnivs = universities.filter((u) => Boolean(getUniversityCampusVisual(u)));
                const visiblePhotoUnivs = showAllOverviewCampuses ? photoUnivs : photoUnivs.slice(0, 8);
                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {visiblePhotoUnivs.map((u) => {
                        const campusVisual = getUniversityCampusVisual(u)!;
                        const showPhoto = !failedCampusImgs[u.id];
                        const courseCount = courses.filter((c) => c.universityId === u.id).length;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setUnivFilter(u.id);
                              setActiveTab('courses');
                            }}
                            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden hover:border-[#0D9488] transition-colors cursor-pointer flex flex-col"
                          >
                            <div className="aspect-[16/10] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              {showPhoto ? (
                                <img
                                  src={campusVisual.src}
                                  alt={campusVisual.alt}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onError={() => setFailedCampusImgs((prev) => ({ ...prev, [u.id]: true }))}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full bg-gradient-to-br from-[#0F2D52] to-[#0D9488] flex items-center justify-center text-white font-mono-tabular font-bold">
                                  {u.code}
                                </div>
                              )}
                            </div>
                            <div className="p-3">
                              <div className="flex items-center justify-between text-xs text-slate-500 font-mono-tabular">
                                <span className="font-semibold text-[#0F2D52] dark:text-slate-200">{u.code}</span>
                                <span>{courseCount} {language === 'am' ? 'ኮርስ' : 'Courses'}</span>
                              </div>
                              <div className="font-display text-xs font-semibold text-slate-900 dark:text-white mt-1 truncate">
                                {language === 'am' && u.nameAm ? u.nameAm : u.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {u.city}, {u.region}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {photoUnivs.length > 8 && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setShowAllOverviewCampuses((v) => !v)}
                          className="px-4 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          {showAllOverviewCampuses
                            ? language === 'am'
                              ? 'ጥቂት ካምፓሶችን አሳይ'
                              : 'Show Fewer Campuses'
                            : language === 'am'
                              ? `ሁሉንም ${photoUnivs.length} ካምፓሶች አሳይ`
                              : `Show All ${photoUnivs.length} Campuses`}
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* UNIVERSITIES TAB */}
        {activeTab === 'universities' && (
          <div className="space-y-6">
            {canManageInstitutions(effectiveRole) && (
              <form
                onSubmit={handleUniversitySubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <h2 className="font-display text-base font-semibold">{t.addUniversity}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="univ-name" className="block text-xs font-medium mb-1">
                      University Name (English)
                    </label>
                    <input
                      id="univ-name"
                      type="text"
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      placeholder="Mekelle University"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {uErrors.name && <p className="text-xs text-red-600 mt-1">{uErrors.name}</p>}
                  </div>
                  <div>
                    <label htmlFor="univ-name-am" className="block text-xs font-medium mb-1">
                      Name (Amharic)
                    </label>
                    <input
                      id="univ-name-am"
                      type="text"
                      value={uNameAm}
                      onChange={(e) => setUNameAm(e.target.value)}
                      placeholder="መቀሌ ዩኒቨርሲቲ"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="univ-code" className="block text-xs font-medium mb-1">
                      Institution Code
                    </label>
                    <input
                      id="univ-code"
                      type="text"
                      value={uCode}
                      onChange={(e) => setUCode(e.target.value)}
                      placeholder="MU"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {uErrors.code && <p className="text-xs text-red-600 mt-1">{uErrors.code}</p>}
                  </div>
                  <div>
                    <label htmlFor="univ-region" className="block text-xs font-medium mb-1">
                      Region
                    </label>
                    <input
                      id="univ-region"
                      type="text"
                      value={uRegion}
                      onChange={(e) => setURegion(e.target.value)}
                      placeholder="Tigray"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {uErrors.region && <p className="text-xs text-red-600 mt-1">{uErrors.region}</p>}
                  </div>
                  <div>
                    <label htmlFor="univ-city" className="block text-xs font-medium mb-1">
                      City
                    </label>
                    <input
                      id="univ-city"
                      type="text"
                      value={uCity}
                      onChange={(e) => setUCity(e.target.value)}
                      placeholder="Mekelle"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {uErrors.city && <p className="text-xs text-red-600 mt-1">{uErrors.city}</p>}
                  </div>
                  <div>
                    <label htmlFor="univ-web" className="block text-xs font-medium mb-1">
                      Website (Optional)
                    </label>
                    <input
                      id="univ-web"
                      type="url"
                      value={uWebsite}
                      onChange={(e) => setUWebsite(e.target.value)}
                      placeholder="https://www.mu.edu.et"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t.addUniversity}</span>
                </button>
              </form>
            )}

            {/* Visual Campus Cards Directory */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {universities
                .filter((u) => Boolean(getUniversityCampusVisual(u)))
                .map((u) => {
                  const campusVisual = getUniversityCampusVisual(u)!;
                  const showPhoto = !failedCampusImgs[u.id];
                  const deptCount = departments.filter((d) => d.universityId === u.id).length;
                  const courseCount = courses.filter((c) => c.universityId === u.id).length;
                  return (
                    <div
                      key={u.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <div className="aspect-[16/9] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-slate-100 dark:border-slate-800">
                          {showPhoto ? (
                            <img
                              src={campusVisual.src}
                              alt={campusVisual.alt}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() => setFailedCampusImgs((prev) => ({ ...prev, [u.id]: true }))}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-[#0F2D52] to-[#0D9488] flex items-center justify-center text-white font-mono-tabular text-lg font-bold">
                              {u.code}
                            </div>
                          )}
                        </div>
                        <div className="p-4">
                          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                              {u.code}
                            </span>
                            <span className="capitalize text-[#0D9488] font-medium">{u.status}</span>
                          </div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mt-1">
                            {language === 'am' && u.nameAm ? u.nameAm : u.name}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {language === 'am' ? campusVisual.captionAm : campusVisual.caption} · {u.city}
                          </p>
                        </div>
                      </div>
                      <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span className="tabular-nums">
                          {deptCount} {language === 'am' ? 'ክፍሎች' : 'Depts'} · {courseCount}{' '}
                          {language === 'am' ? 'ኮርሶች' : 'Courses'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setUnivFilter(u.id);
                            setActiveTab('courses');
                          }}
                          className="font-medium text-[#0D9488] hover:underline cursor-pointer"
                        >
                          {language === 'am' ? 'ኮርሶችን እይ' : 'Open Courses'}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">University</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Courses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {universities.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-950/60">
                      <td className="py-3 px-4 font-mono-tabular font-semibold">{u.code}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{language === 'am' && u.nameAm ? u.nameAm : u.name}</div>
                        {u.nameAm && language === 'en' && (
                          <div className="text-xs text-slate-500">{u.nameAm}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {u.city}, {u.region}
                      </td>
                      <td className="py-3 px-4 capitalize text-[#0D9488] font-medium">{u.status}</td>
                      <td className="py-3 px-4 text-right font-mono-tabular">
                        {courses.filter((c) => c.universityId === u.id).length}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* DEPARTMENTS TAB */}
        {activeTab === 'departments' && (
          <div className="space-y-6">
            {canManageInstitutions(effectiveRole) && (
              <form
                onSubmit={handleDepartmentSubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <h2 className="font-display text-base font-semibold">{t.addDepartment}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="dept-univ" className="block text-xs font-medium mb-1">
                      University
                    </label>
                    <select
                      id="dept-univ"
                      value={dUnivId}
                      onChange={(e) => setDUnivId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {universities.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                    </select>
                    {dErrors.universityId && <p className="text-xs text-red-600 mt-1">{dErrors.universityId}</p>}
                  </div>
                  <div>
                    <label htmlFor="dept-college" className="block text-xs font-medium mb-1">
                      College / Faculty
                    </label>
                    <select
                      id="dept-college"
                      value={dCollege}
                      onChange={(e) => setDCollege(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {ETHIOPIAN_COLLEGES.map((col) => (
                        <option key={col.name} value={col.name}>
                          {language === 'am' ? col.nameAm : col.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dept-name" className="block text-xs font-medium mb-1">
                      Department Name
                    </label>
                    <input
                      id="dept-name"
                      type="text"
                      value={dName}
                      onChange={(e) => setDName(e.target.value)}
                      placeholder="Electrical Engineering"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {dErrors.name && <p className="text-xs text-red-600 mt-1">{dErrors.name}</p>}
                  </div>
                  <div>
                    <label htmlFor="dept-name-am" className="block text-xs font-medium mb-1">
                      Name (Amharic)
                    </label>
                    <input
                      id="dept-name-am"
                      type="text"
                      value={dNameAm}
                      onChange={(e) => setDNameAm(e.target.value)}
                      placeholder="ኤሌክትሪካል ኢንጂነሪንግ"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="dept-code" className="block text-xs font-medium mb-1">
                      Department Code
                    </label>
                    <input
                      id="dept-code"
                      type="text"
                      value={dCode}
                      onChange={(e) => setDCode(e.target.value)}
                      placeholder="ECE"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {dErrors.code && <p className="text-xs text-red-600 mt-1">{dErrors.code}</p>}
                  </div>
                  <div>
                    <label htmlFor="dept-head" className="block text-xs font-medium mb-1">
                      Department Head
                    </label>
                    <input
                      id="dept-head"
                      type="text"
                      value={dHead}
                      onChange={(e) => setDHead(e.target.value)}
                      placeholder="Dr. Hana Tesfaye"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t.addDepartment}</span>
                </button>
              </form>
            )}

            {/* Department Directory Filter Bar */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="md:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="ws-dept-search"
                  type="text"
                  aria-label="Filter departments"
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                  placeholder={t.searchDepartmentsPlaceholder}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="md:col-span-4">
                <select
                  id="ws-dept-college-filter"
                  aria-label="Filter departments by college"
                  value={deptCollegeFilter}
                  onChange={(e) => setDeptCollegeFilter(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="all">{t.allColleges}</option>
                  {ETHIOPIAN_COLLEGES.map((col) => (
                    <option key={col.name} value={col.name}>
                      {language === 'am' ? col.nameAm : col.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-4">
                <select
                  id="ws-dept-univ-filter"
                  aria-label="Filter departments by university"
                  value={deptUnivFilter}
                  onChange={(e) => setDeptUnivFilter(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="all">{t.allUniversities}</option>
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">College</th>
                    <th className="py-3 px-4">University</th>
                    <th className="py-3 px-4">Head</th>
                    {canManageInstitutions(effectiveRole) && <th className="py-3 px-4 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDepartments.map((d) => (
                    <tr key={d.id}>
                      <td className="py-3 px-4 font-mono-tabular font-semibold">{d.code}</td>
                      <td className="py-3 px-4 font-medium">
                        <div>{language === 'am' && d.nameAm ? d.nameAm : d.name}</div>
                        {d.nameAm && language === 'en' && (
                          <div className="text-xs text-slate-500">{d.nameAm}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#0D9488] font-medium">
                        {language === 'am' && d.collegeAm
                          ? d.collegeAm
                          : d.college || 'Academic College'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {univMap.get(d.universityId)?.name || d.universityId}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{d.headName || '—'}</td>
                      {canManageInstitutions(effectiveRole) && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteDepartment(d.id)}
                            aria-label={`Delete department ${d.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* COURSES TAB */}
        {activeTab === 'courses' && (
          <div className="space-y-6">
            {canManageCourses(effectiveRole) && (
              <form
                onSubmit={handleCourseSubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <h2 className="font-display text-base font-semibold">{t.addCourse}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="course-univ" className="block text-xs font-medium mb-1">
                      University
                    </label>
                    <select
                      id="course-univ"
                      value={cUnivId}
                      onChange={(e) => {
                        setCUnivId(e.target.value);
                        const firstDept = departments.find((d) => d.universityId === e.target.value);
                        if (firstDept) setCDeptId(firstDept.id);
                      }}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {universities.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="course-dept" className="block text-xs font-medium mb-1">
                      Department
                    </label>
                    <select
                      id="course-dept"
                      value={cDeptId}
                      onChange={(e) => setCDeptId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {deptOptionsForCourseForm.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    {cErrors.departmentId && <p className="text-xs text-red-600 mt-1">{cErrors.departmentId}</p>}
                  </div>
                  <div>
                    <label htmlFor="course-code" className="block text-xs font-medium mb-1">
                      Course Code
                    </label>
                    <input
                      id="course-code"
                      type="text"
                      value={cCode}
                      onChange={(e) => setCCode(e.target.value)}
                      placeholder="COSC 4011"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {cErrors.code && <p className="text-xs text-red-600 mt-1">{cErrors.code}</p>}
                  </div>
                  <div>
                    <label htmlFor="course-title" className="block text-xs font-medium mb-1">
                      Course Title (English)
                    </label>
                    <input
                      id="course-title"
                      type="text"
                      value={cTitle}
                      onChange={(e) => setCTitle(e.target.value)}
                      placeholder="Machine Learning Systems"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {cErrors.title && <p className="text-xs text-red-600 mt-1">{cErrors.title}</p>}
                  </div>
                  <div>
                    <label htmlFor="course-title-am" className="block text-xs font-medium mb-1">
                      Title (Amharic)
                    </label>
                    <input
                      id="course-title-am"
                      type="text"
                      value={cTitleAm}
                      onChange={(e) => setCTitleAm(e.target.value)}
                      placeholder="ማሽን ለርኒንግ ሥርዓቶች"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="course-credits" className="block text-xs font-medium mb-1">
                        Credits
                      </label>
                      <input
                        id="course-credits"
                        type="number"
                        min={1}
                        max={12}
                        value={cCredits}
                        onChange={(e) => setCCredits(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="course-sem" className="block text-xs font-medium mb-1">
                        Semester
                      </label>
                      <input
                        id="course-sem"
                        type="text"
                        value={cSemester}
                        onChange={(e) => setCSemester(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="course-desc" className="block text-xs font-medium mb-1">
                    Course Description
                  </label>
                  <textarea
                    id="course-desc"
                    rows={2}
                    value={cDesc}
                    onChange={(e) => setCDesc(e.target.value)}
                    placeholder="Concise syllabus summary..."
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t.addCourse}</span>
                </button>
              </form>
            )}

            <div className="flex flex-wrap gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex-1 min-w-[200px] relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Filter courses"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <select
                aria-label="Filter by university"
                value={univFilter}
                onChange={(e) => setUnivFilter(e.target.value)}
                className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">{t.allUniversities}</option>
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredCourses.map((course) => {
                const univ = univMap.get(course.universityId);
                const dept = deptMap.get(course.departmentId);
                const enrolled = enrolledIds.has(course.id);
                const matCount = materials.filter((m) => m.courseId === course.id).length;
                return (
                  <div
                    key={course.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="text-xs text-slate-500 font-mono-tabular mb-1">
                        {course.code} · {univ?.code || 'ETH'} · {dept?.code || 'DEPT'} · {course.credits} Cr
                      </div>
                      <h3 className="font-display text-base font-semibold">
                        {language === 'am' && course.titleAm ? course.titleAm : course.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">
                        {course.description || 'Structured university course module.'}
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenCourse(course, 'tutor')}
                          className="px-3 py-1.5 text-xs font-medium bg-[#0F2D52] text-white rounded-lg hover:bg-[#163d6e] cursor-pointer whitespace-nowrap"
                        >
                          {t.openCourseAction}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCourse(course, 'materials')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                          <span>
                            {t.manageMaterialsAction} ({matCount})
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCourse(course, 'assignments')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5 text-[#CA8A04]" aria-hidden="true" />
                          <span>
                            {t.portalAssignments} ({assignments.filter((a) => a.courseId === course.id).length})
                          </span>
                        </button>
                        {onSaveOfflinePack && (
                          <button
                            type="button"
                            onClick={() =>
                              offlinePackIds.has(course.id) && onRemoveOfflinePack
                                ? onRemoveOfflinePack(course.id)
                                : onSaveOfflinePack(course)
                            }
                            aria-pressed={offlinePackIds.has(course.id)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
                              offlinePackIds.has(course.id)
                                ? 'border-[#0D9488] bg-[#0D9488]/10 text-[#0D9488]'
                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {offlinePackIds.has(course.id) ? t.offlinePackSaved : t.saveOfflinePack}
                            </span>
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onEnrollCourse(course)}
                        disabled={enrolled}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                          enrolled
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40'
                            : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                        }`}
                      >
                        {enrolled ? t.enrolledLabel : t.enrollAction}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ASSIGNMENTS & GRADING HUB TAB */}
        {activeTab === 'assignments' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold">
                  {language === 'am' ? 'የኮርሶች የቤት ሥራ እና ምዘና ማዕከል' : 'Cross-Course Assignments & Grading Hub'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {canManageCourses(effectiveRole)
                    ? language === 'am'
                      ? 'የተማሪ መልሶችን ለመገምገም ወይም አዲስ የቤት ሥራ ለመፍጠር ኮርሱን ይክፈቱ።'
                      : 'Review pending student submissions across courses or open a course to publish assignments and grade.'
                    : language === 'am'
                      ? 'ቀነ-ገደቦችን፣ የላኩትን መልስ እና ውጤትዎን በአንድ ቦታ ይከታተሉ።'
                      : 'Track assignment deadlines, submission status, and graded instructor feedback.'}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs">
                {(['all', 'pending', 'submitted', 'graded'] as const).map((statusOpt) => (
                  <button
                    key={statusOpt}
                    type="button"
                    onClick={() => setAssignStatusFilter(statusOpt)}
                    className={`px-2.5 py-1 rounded-md capitalize font-medium cursor-pointer transition-colors ${
                      assignStatusFilter === statusOpt
                        ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {statusOpt}
                  </button>
                ))}
              </div>
            </div>

            {visiblePortalAssignments.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
                {language === 'am'
                  ? 'በተመረጠው ማጣሪያ ምንም የቤት ሥራ አልተገኘም።'
                  : 'No assignments match the selected filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visiblePortalAssignments.map((assign) => {
                  const course = courseMap.get(assign.courseId);
                  const univ = univMap.get(assign.universityId);
                  const assignSubs = submissions.filter((s) => s.assignmentId === assign.id);
                  const mySub = assignSubs.find((s) => s.studentUid === activeUser.uid);
                  const pendingCount = assignSubs.filter((s) => s.status === 'submitted').length;

                  return (
                    <div
                      key={assign.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono-tabular">
                          <span>
                            {course?.code || assign.courseId} · {univ?.code || 'ETH'} · {assign.maxPoints} pts
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#0D9488] font-medium">
                            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Due {assign.dueDateIso}</span>
                          </span>
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          {language === 'am' && assign.titleAm ? assign.titleAm : assign.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {assign.instructions}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        {canManageCourses(effectiveRole) ? (
                          <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                            {assignSubs.length} submissions ({pendingCount} ungraded)
                          </span>
                        ) : mySub?.status === 'graded' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            <Award className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Graded: {mySub.score ?? 0}/{assign.maxPoints}
                            </span>
                          </span>
                        ) : mySub ? (
                          <span className="font-medium text-[#0D9488]">Submitted · Awaiting Grade</span>
                        ) : (
                          <span className="font-medium text-[#CA8A04]">Pending Submission</span>
                        )}

                        {course && (
                          <button
                            type="button"
                            onClick={() => onOpenCourse(course, 'assignments')}
                            className="px-3 py-1.5 font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                          >
                            {canManageCourses(effectiveRole)
                              ? language === 'am'
                                ? 'መልሶችን ገምግም'
                                : 'Open & Grade'
                              : mySub
                                ? language === 'am'
                                  ? 'ዝርዝር እይ'
                                  : 'View Work'
                                : language === 'am'
                                  ? 'መልስ ላክ'
                                  : 'Open & Submit'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* EXAMS & APPROVAL QUEUE TAB */}
        {activeTab === 'exams' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {canManageCourses(effectiveRole) ? t.examQueueHeading : t.studentExamsHeading}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {canManageCourses(effectiveRole) ? t.examQueueSubheading : t.studentExamsSubheading}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                <select
                  aria-label="Filter examinations by course"
                  value={examCourseFilter}
                  onChange={(e) => setExamCourseFilter(e.target.value)}
                  className="w-full sm:w-auto max-w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="all">{language === 'am' ? 'ሁሉም ኮርሶች' : 'All Courses'}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {language === 'am' && c.titleAm ? c.titleAm : c.title}
                    </option>
                  ))}
                </select>

                {canManageCourses(effectiveRole) && (
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs">
                    {(['all', 'draft', 'approved', 'published'] as const).map((statusOpt) => (
                      <button
                        key={statusOpt}
                        type="button"
                        onClick={() => setExamStatusFilter(statusOpt)}
                        className={`px-2.5 py-1 rounded-md capitalize font-medium cursor-pointer transition-colors ${
                          examStatusFilter === statusOpt
                            ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {statusOpt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {visiblePortalExams.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
                {language === 'am'
                  ? 'በተመረጠው ማጣሪያ ምንም ፈተና አልተገኘም።'
                  : 'No examinations match the selected filter.'}
              </div>
            ) : (
              <div className="space-y-4">
                {visiblePortalExams.map((exam) => {
                  const course = courseMap.get(exam.courseId);
                  const univ = univMap.get(exam.universityId);
                  const isEditingThis = editingExamId === exam.id;
                  const isBusyThis = busyExamId === exam.id;
                  const statusTone =
                    exam.status === 'published'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : exam.status === 'approved'
                        ? 'text-[#0F2D52] dark:text-[#2dd4bf]'
                        : 'text-[#CA8A04]';

                  return (
                    <div
                      key={exam.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                            <span>{course?.code || exam.courseId}</span>
                            <span> · {univ?.code || 'ETH'}</span>
                            <span> · {exam.difficulty}</span>
                            <span> · {exam.questions.length} {language === 'am' ? 'ጥያቄዎች' : 'questions'}</span>
                            <span> · </span>
                            <span className={`font-semibold uppercase ${statusTone}`}>{exam.status}</span>
                          </div>
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                            {exam.title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {course && (
                            <button
                              type="button"
                              onClick={() => onOpenExam(course, exam.id)}
                              className="px-3 py-1.5 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                            >
                              {canManageCourses(effectiveRole)
                                ? language === 'am'
                                  ? 'ፈተናውን ክፈት'
                                  : 'Open Exam'
                                : language === 'am'
                                  ? 'ፈተና ውሰድ'
                                  : 'Take Practice Exam'}
                            </button>
                          )}

                          {canManageCourses(effectiveRole) && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  isEditingThis ? setEditingExamId(null) : startEditingExam(exam)
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{isEditingThis ? (language === 'am' ? 'ዝጋ' : 'Cancel Edit') : t.editQuestionsAction}</span>
                              </button>

                              {exam.status === 'draft' && (
                                <button
                                  type="button"
                                  disabled={isBusyThis}
                                  onClick={() => handleTransitionPortalExam(exam, 'approved')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t.approveDraftAction}</span>
                                </button>
                              )}

                              {exam.status === 'approved' && (
                                <button
                                  type="button"
                                  disabled={isBusyThis}
                                  onClick={() => handleTransitionPortalExam(exam, 'published')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                                >
                                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t.publishExamAction}</span>
                                </button>
                              )}

                              {exam.status !== 'draft' && (
                                <button
                                  type="button"
                                  disabled={isBusyThis}
                                  onClick={() => handleTransitionPortalExam(exam, 'draft')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t.returnDraftAction}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusyThis}
                                onClick={() => handleDeletePortalExam(exam.id)}
                                aria-label={`Delete examination ${exam.title}`}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {!isEditingThis && exam.questions.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {exam.questions.slice(0, 2).map((q, qIdx) => (
                            <div key={q.id} className="truncate">
                              <span className="font-mono-tabular text-slate-400 mr-1.5">Q{qIdx + 1}.</span>
                              <span>{q.prompt}</span>
                            </div>
                          ))}
                          {exam.questions.length > 2 && (
                            <div className="text-slate-400">
                              + {exam.questions.length - 2} more question(s)
                            </div>
                          )}
                        </div>
                      )}

                      {isEditingThis && canManageCourses(effectiveRole) && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                          <div>
                            <label htmlFor={`portal-exam-title-${exam.id}`} className="block text-xs font-medium mb-1">
                              {language === 'am' ? 'የፈተና ርዕስ' : 'Examination Title'}
                            </label>
                            <input
                              id={`portal-exam-title-${exam.id}`}
                              type="text"
                              value={editExamTitle}
                              onChange={(e) => setEditExamTitle(e.target.value)}
                              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>

                          <div className="space-y-3">
                            {editExamQuestions.map((q, qIdx) => (
                              <div
                                key={q.id}
                                className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                              >
                                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  <span>Question {qIdx + 1}</span>
                                  {editExamQuestions.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditExamQuestions((prev) => prev.filter((_, idx) => idx !== qIdx))
                                      }
                                      className="text-red-600 hover:underline cursor-pointer"
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                                <div>
                                  <label htmlFor={`portal-q-prompt-${q.id}`} className="block text-[11px] text-slate-500 mb-1">
                                    Question Prompt
                                  </label>
                                  <input
                                    id={`portal-q-prompt-${q.id}`}
                                    type="text"
                                    value={q.prompt}
                                    onChange={(e) =>
                                      setEditExamQuestions((prev) =>
                                        prev.map((item, idx) =>
                                          idx === qIdx ? { ...item, prompt: e.target.value } : item,
                                        ),
                                      )
                                    }
                                    className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                                  />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {q.options.map((opt, optIdx) => (
                                    <div key={optIdx}>
                                      <label
                                        htmlFor={`portal-q-${q.id}-opt-${optIdx}`}
                                        className="block text-[11px] text-slate-500 mb-1"
                                      >
                                        Option {optIdx + 1}
                                      </label>
                                      <input
                                        id={`portal-q-${q.id}-opt-${optIdx}`}
                                        type="text"
                                        value={opt}
                                        onChange={(e) =>
                                          setEditExamQuestions((prev) =>
                                            prev.map((item, idx) => {
                                              if (idx !== qIdx) return item;
                                              const prevOpt = item.options[optIdx];
                                              const nextOpts = item.options.map((o, i) =>
                                                i === optIdx ? e.target.value : o,
                                              );
                                              const nextCorrect =
                                                item.correctAnswer === prevOpt ? e.target.value : item.correctAnswer;
                                              return { ...item, options: nextOpts, correctAnswer: nextCorrect };
                                            }),
                                          )
                                        }
                                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                                      />
                                    </div>
                                  ))}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div>
                                    <label htmlFor={`portal-q-ans-${q.id}`} className="block text-[11px] text-slate-500 mb-1">
                                      Correct Answer
                                    </label>
                                    <select
                                      id={`portal-q-ans-${q.id}`}
                                      value={q.correctAnswer}
                                      onChange={(e) =>
                                        setEditExamQuestions((prev) =>
                                          prev.map((item, idx) =>
                                            idx === qIdx ? { ...item, correctAnswer: e.target.value } : item,
                                          ),
                                        )
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                                    >
                                      {q.options
                                        .map((o) => o.trim())
                                        .filter(Boolean)
                                        .map((optVal, i) => (
                                          <option key={i} value={optVal}>
                                            {optVal}
                                          </option>
                                        ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label htmlFor={`portal-q-exp-${q.id}`} className="block text-[11px] text-slate-500 mb-1">
                                      Explanation
                                    </label>
                                    <input
                                      id={`portal-q-exp-${q.id}`}
                                      type="text"
                                      value={q.explanation}
                                      onChange={(e) =>
                                        setEditExamQuestions((prev) =>
                                          prev.map((item, idx) =>
                                            idx === qIdx ? { ...item, explanation: e.target.value } : item,
                                          ),
                                        )
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>

                          {editExamError && <p className="text-xs text-red-600">{editExamError}</p>}

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingExamId(null)}
                              className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                            >
                              {language === 'am' ? 'ተወው' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusyThis}
                              onClick={() => handleSavePortalExamEdits(exam)}
                              className="px-4 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                            >
                              {isBusyThis ? 'Saving...' : t.saveExamEditsAction}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* FACULTY TOOLS & REPORTS TAB */}
        {activeTab === 'faculty_tools' && canManageCourses(effectiveRole) && (
          <TeacherToolsPanel
            language={language}
            isSignedIn={isSignedIn}
            courses={courses}
            universities={universities}
            materials={materials}
            assignments={assignments}
            submissions={submissions}
            examinations={examinations}
            onSignIn={onSignIn}
          />
        )}

        {/* NOTIFICATIONS TAB */}
        {activeTab === 'notifications' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold">{t.notificationsHeading}</h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {unreadNotificationsCount} unread · {sortedNotifications.length} total
                </p>
              </div>
              {unreadNotificationsCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllNotificationsRead}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                  <span>{t.markAllRead}</span>
                </button>
              )}
            </div>

            {sortedNotifications.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {language === 'am'
                  ? 'ምንም አዲስ ማሳወቂያ የለም።'
                  : 'No academic notifications yet. Assignment grades and course updates appear here.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`p-5 flex flex-wrap items-start justify-between gap-4 ${
                      notif.isRead ? 'opacity-75' : 'bg-slate-50/70 dark:bg-slate-950/60'
                    }`}
                  >
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="uppercase font-mono-tabular font-semibold text-[#0D9488]">
                          {notif.type}
                        </span>
                        {!notif.isRead && (
                          <span className="font-semibold text-[#0F2D52] dark:text-[#2dd4bf]">
                            · {language === 'am' ? 'አዲስ' : 'Unread'}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        {notif.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {notif.body}
                      </p>
                    </div>
                    {!notif.isRead && (
                      <button
                        type="button"
                        onClick={() => onMarkNotificationRead(notif.id)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900 rounded-lg transition-colors cursor-pointer shrink-0"
                      >
                        {t.markRead}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* USERS & ROLES TAB */}
        {activeTab === 'users' && canManageRoles(effectiveRole) && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold">Institutional Role Management</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign Student, Teacher, or Administrator permissions across registered accounts.
              </p>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Requested</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {usersList.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4">
                      <div className="font-medium">{u.displayName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-500">
                      {u.requestedRole || 'student'}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        aria-label={`Role for ${u.displayName}`}
                        value={u.role}
                        disabled={u.role === 'super_admin' && effectiveRole !== 'super_admin'}
                        onChange={(e) => onUpdateUserRole(u.uid, e.target.value as UserRole, u.status)}
                        className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        <option value="student">student</option>
                        <option value="teacher">teacher</option>
                        <option value="admin">admin</option>
                        {effectiveRole === 'super_admin' && <option value="super_admin">super_admin</option>}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-[#0D9488] font-medium">
                      {u.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* AUDIT LOGS TAB */}
        {activeTab === 'audit' && canViewAuditLogs(effectiveRole) && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#0D9488]" />
              <h2 className="font-display text-base font-semibold">{t.auditHeading}</h2>
            </div>
            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No audit entries recorded yet. Administrative actions are logged here automatically.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Target</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium">{log.actorEmail}</div>
                        <div className="text-xs text-slate-500">{log.actorRole}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-[#0F2D52] dark:text-slate-200">
                        {log.action}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {log.targetType} / {log.targetId}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {log.details}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* PROFILE & SETTINGS TAB */}
        {activeTab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleProfileSubmit}
              className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-base font-semibold">{t.onboardingTitle}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">{t.onboardingDesc}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="profile-name" className="block text-xs font-medium mb-1">
                    Full Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="profile-role-req" className="block text-xs font-medium mb-1">
                    Academic Role Request
                  </label>
                  <select
                    id="profile-role-req"
                    value={pRequestedRole}
                    onChange={(e) => setPRequestedRole(e.target.value as typeof pRequestedRole)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="student">{t.roleStudent}</option>
                    <option value="teacher">{t.roleTeacher} (Admin Approval)</option>
                    <option value="admin">{t.roleAdmin} (Super Admin Approval)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="profile-univ" className="block text-xs font-medium mb-1">
                    University
                  </label>
                  <select
                    id="profile-univ"
                    value={pUnivId}
                    onChange={(e) => {
                      setPUnivId(e.target.value);
                      setPDeptId('');
                    }}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="">Select University</option>
                    {universities.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="profile-dept" className="block text-xs font-medium mb-1">
                    Department
                  </label>
                  <select
                    id="profile-dept"
                    value={pDeptId}
                    onChange={(e) => setPDeptId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="">Select Department</option>
                    {deptOptionsForProfile.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="px-5 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
              >
                {t.saveProfile}
              </button>
            </form>

            <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-base font-semibold">Appearance & Locale</h2>
              <div>
                <div className="text-xs text-slate-500 mb-2">Interface Theme</div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="w-full px-4 py-2 text-sm font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                </button>
              </div>
              <div>
                <div className="text-xs text-slate-500 mb-2">Study Language</div>
                <div className="space-y-1.5">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      disabled={!lang.ready}
                      onClick={() => lang.ready && onChangeLanguage(lang.code)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg border transition-colors ${
                        language === lang.code
                          ? 'border-[#0D9488] bg-[#0D9488]/10 text-[#0D9488] font-semibold'
                          : lang.ready
                            ? 'border-slate-200 dark:border-slate-800 cursor-pointer'
                            : 'border-slate-100 dark:border-slate-900 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <span>{lang.nativeLabel}</span>
                      <span>{lang.ready ? 'Active' : 'Planned'}</span>
                    </button>
                  ))}
                </div>
              </div>
              <PWAInstallButton language={language} variant="panel" />
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

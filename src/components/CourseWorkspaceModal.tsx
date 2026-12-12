import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileCheck2,
  FileText,
  HardDrive,
  History,
  Loader2,
  Lock,
  MessageSquarePlus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Assignment,
  Conversation,
  Course,
  Department,
  ExamQuestion,
  Examination,
  GroundedPassage,
  LanguageCode,
  LearningMaterial,
  LearningProgress,
  Submission,
  TutorMessage,
  University,
  UserProfile,
  UserRole,
} from '../types/academic';
import {
  filterExaminationsForQueue,
  MATERIAL_MAX_CONTENT_LENGTH,
  validateAssignmentInput,
  validateExaminationUpdate,
  validateGradeInput,
  validateMaterialInput,
  validateSubmissionInput,
} from '../lib/academicRules';
import {
  advanceAgentCheckpoint,
  loadAgentCheckpoint,
  reconstructCheckpointFromMessages,
  resetAgentCheckpoint,
  saveAgentCheckpoint,
  STUDY_GRAPH_NODES,
  type AgentCheckpointState,
  type StudyGraphNode,
} from '../lib/agentCheckpoints';
import { hybridRankMaterialChunks, splitMaterialIntoChunks } from '../lib/chunking';
import {
  loadPendingOfflineExamAttempts,
  normalizeQuestionType,
  removePendingOfflineExamAttempt,
  type GradedExamReport,
  type QueuedOfflineExamAttempt,
} from '../lib/examRunner';
import {
  exportStudyPackMarkdown,
  formatPackSizeKb,
  type OfflineStudyPack,
} from '../lib/offlineStudyPacks';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getCurrentIdToken } from '../lib/firebase';
import {
  appendConversationMessage,
  createCourseConversation,
  deleteCourseConversation,
  getStudentLearningProgress,
  listConversationMessages,
  listCourseConversations,
  recordAiUsageEvent,
  updateCourseConversationMeta,
  upsertLearningProgress,
} from '../lib/firestoreService';
import {
  deleteLocalConversationThread,
  deriveConversationTitle,
  exportConversationMarkdown,
  formatConversationTimestamp,
  isGenericConversationTitle,
  loadLocalConversationThreads,
  saveLocalConversationThread,
  sortConversationsNewestFirst,
} from '../lib/conversationHistory';
import { downloadTextFile } from '../lib/fileDownload';
import {
  buildCourseGradebookRows,
  buildGradesCsvReport,
  makeSafeFileSlug,
} from '../lib/teacherReports';
import { getCopy } from '../lib/i18n';
import { TimedExamRunner } from './TimedExamRunner';

interface CourseWorkspaceModalProps {
  course: Course;
  university?: University;
  department?: Department;
  materials: LearningMaterial[];
  assignments?: Assignment[];
  submissions?: Submission[];
  examinations?: Examination[];
  offlinePack?: OfflineStudyPack | null;
  language: LanguageCode;
  isAuthenticated?: boolean;
  isEnrolled: boolean;
  initialTab?: 'tutor' | 'materials' | 'exam' | 'assignments';
  initialExamId?: string;
  canManageMaterials?: boolean;
  canDeleteAllMaterials?: boolean;
  currentUserUid?: string;
  userProfile?: UserProfile;
  userRole?: UserRole;
  onSignIn?: () => void;
  onCreateMaterial?: (payload: Omit<LearningMaterial, 'id' | 'authorUid' | 'createdAt'>) => Promise<void>;
  onDeleteMaterial?: (materialId: string) => Promise<void>;
  onCreateAssignment?: (payload: Omit<Assignment, 'id' | 'teacherUid' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onSubmitAssignment?: (assignment: Assignment, content: string) => Promise<void>;
  onGradeSubmission?: (
    submission: Submission,
    assignment: Assignment,
    score: number,
    feedback: string,
  ) => Promise<void>;
  onCreateExamination?: (payload: {
    courseId: string;
    universityId: string;
    title: string;
    difficulty: Examination['difficulty'];
    language: 'en' | 'am';
    status: Examination['status'];
    questions: ExamQuestion[];
  }) => Promise<Examination>;
  onUpdateExamination?: (
    examId: string,
    updates: {
      title?: string;
      difficulty?: Examination['difficulty'];
      language?: 'en' | 'am';
      status?: Examination['status'];
      questions?: ExamQuestion[];
    },
  ) => Promise<void>;
  onDeleteExamination?: (examId: string) => Promise<void>;
  onSaveOfflinePack?: (course: Course) => void;
  onRemoveOfflinePack?: (courseId: string) => void;
  onProgressUpdated?: (record: LearningProgress) => void;
  onEnroll: (course: Course) => void;
  onClose: () => void;
}

export const CourseWorkspaceModal: React.FC<CourseWorkspaceModalProps> = ({
  course,
  university,
  department,
  materials,
  assignments = [],
  submissions = [],
  examinations = [],
  offlinePack = null,
  language,
  isAuthenticated = false,
  isEnrolled,
  initialTab = 'tutor',
  initialExamId,
  canManageMaterials = false,
  canDeleteAllMaterials = false,
  currentUserUid,
  userProfile,
  userRole = 'student',
  onSignIn,
  onCreateMaterial,
  onDeleteMaterial,
  onCreateAssignment,
  onSubmitAssignment,
  onGradeSubmission,
  onCreateExamination,
  onUpdateExamination,
  onDeleteExamination,
  onSaveOfflinePack,
  onRemoveOfflinePack,
  onProgressUpdated,
  onEnroll,
  onClose,
}) => {
  const canUseAiEndpoints = isAuthenticated && (isEnrolled || canManageMaterials);
  const isOnline = useOnlineStatus();
  const t = getCopy(language);
  const [activeTab, setActiveTab] = useState<'tutor' | 'materials' | 'exam' | 'assignments'>(initialTab);
  const [agentMode, setAgentMode] = useState<'auto' | 'tutor' | 'document' | 'research' | 'teacher_assistant'>('auto');
  const [promptInput, setPromptInput] = useState('');
  const [lastTutorQuery, setLastTutorQuery] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [showSessionHistory, setShowSessionHistory] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
  const checkpointOwnerUid = currentUserUid || 'preview_guest';
  const [checkpoint, setCheckpoint] = useState<AgentCheckpointState>(() =>
    loadAgentCheckpoint(checkpointOwnerUid, course.id, language),
  );
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      agentUsed: 'AI Tutor Agent',
      content:
        language === 'am'
          ? `እንኳን ወደ ${course.titleAm || course.title} በደህና መጡ። ከዚህ ኮርስ ቁሳቁሶች ጋር የተገናኘ ማንኛውንም ጥያቄ በአማርኛ ወይም በእንግሊዝኛ መጠየቅ ይችላሉ።`
          : `Welcome to ${course.code}: ${course.title}. Ask any question in English or Amharic—answers are grounded in this course's approved materials.`,
      citations: [],
      evaluationStatus: 'verified',
      followUpPrompts: [
        language === 'am' ? 'የዚህን ኮርስ ዋና ርዕሶች አብራራልኝ' : 'Explain the core foundational concepts of this course',
        language === 'am' ? 'በምሳሌ አስደግፈህ አሳየኝ' : 'Walk me through a practical university example',
      ],
    },
  ]);

  // Exam generator & timed runner state
  const [examTopic, setExamTopic] = useState(course.title);
  const [examDifficulty, setExamDifficulty] = useState<'introductory' | 'intermediate' | 'advanced'>('intermediate');
  const [includeShortAnswer, setIncludeShortAnswer] = useState(false);
  const [examLoading, setExamLoading] = useState(false);
  const [examError, setExamError] = useState<string | null>(null);
  const [examTitle, setExamTitle] = useState('');
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [timedExamActive, setTimedExamActive] = useState(false);
  const [timedDurationMinutes, setTimedDurationMinutes] = useState<number>(0);
  const [pendingOfflineAttempts, setPendingOfflineAttempts] = useState<QueuedOfflineExamAttempt[]>(() =>
    loadPendingOfflineExamAttempts(checkpointOwnerUid).filter((a) => a.courseId === course.id),
  );
  const [syncingOfflineAttempts, setSyncingOfflineAttempts] = useState(false);
  const [editingActiveExam, setEditingActiveExam] = useState(false);
  const [editDraftTitle, setEditDraftTitle] = useState('');
  const [editDraftQuestions, setEditDraftQuestions] = useState<ExamQuestion[]>([]);
  const [editDraftError, setEditDraftError] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [showExamResults, setShowExamResults] = useState(false);
  const [savingExam, setSavingExam] = useState(false);
  const [updatingExamId, setUpdatingExamId] = useState<string | null>(null);
  const [examPersistMessage, setExamPersistMessage] = useState<string | null>(null);
  const [messageGrounding, setMessageGrounding] = useState<
    Record<string, { retrievalMode: 'semantic-hybrid' | 'lexical'; passages: GroundedPassage[] }>
  >({});
  const [examGrounding, setExamGrounding] = useState<{
    retrievalMode: 'semantic-hybrid' | 'lexical';
    passages: GroundedPassage[];
  } | null>(null);

  // Material upload & semantic search state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticSearching, setSemanticSearching] = useState(false);
  const [semanticResults, setSemanticResults] = useState<GroundedPassage[] | null>(null);
  const [semanticMode, setSemanticMode] = useState<'semantic-hybrid' | 'lexical' | null>(null);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [matTitle, setMatTitle] = useState('');
  const [matTitleAm, setMatTitleAm] = useState('');
  const [matType, setMatType] = useState<LearningMaterial['type']>('lecture_note');
  const [matPageCount, setMatPageCount] = useState(1);
  const [matContent, setMatContent] = useState('');
  const [matErrors, setMatErrors] = useState<Record<string, string>>({});
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStatus, setExtractStatus] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [isSavingMaterial, setIsSavingMaterial] = useState(false);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);

  // Assignments & grading state
  const [showCreateAssignment, setShowCreateAssignment] = useState(false);
  const [assignTitle, setAssignTitle] = useState('');
  const [assignTitleAm, setAssignTitleAm] = useState('');
  const [assignDueDate, setAssignDueDate] = useState('2026-12-30');
  const [assignMaxPoints, setAssignMaxPoints] = useState(100);
  const [assignStatus, setAssignStatus] = useState<Assignment['status']>('published');
  const [assignInstructions, setAssignInstructions] = useState('');
  const [assignErrors, setAssignErrors] = useState<Record<string, string>>({});
  const [isCreatingAssign, setIsCreatingAssign] = useState(false);

  const [submissionDrafts, setSubmissionDrafts] = useState<Record<string, string>>({});
  const [submissionErrors, setSubmissionErrors] = useState<Record<string, string>>({});
  const [submittingAssignId, setSubmittingAssignId] = useState<string | null>(null);

  const [gradeScores, setGradeScores] = useState<Record<string, string>>({});
  const [gradeFeedbacks, setGradeFeedbacks] = useState<Record<string, string>>({});
  const [gradeErrors, setGradeErrors] = useState<Record<string, string>>({});
  const [gradingSubId, setGradingSubId] = useState<string | null>(null);

  const welcomeMessage = useMemo<TutorMessage>(
    () => ({
      id: 'welcome',
      sender: 'assistant',
      agentUsed: 'AI Tutor Agent',
      content:
        language === 'am'
          ? `እንኳን ወደ ${course.titleAm || course.title} በደህና መጡ። ከዚህ ኮርስ ቁሳቁሶች ጋር የተገናኘ ማንኛውንም ጥያቄ በአማርኛ ወይም በእንግሊዝኛ መጠየቅ ይችላሉ።`
          : `Welcome to ${course.code}: ${course.title}. Ask any question in English or Amharic—answers are grounded in this course's approved materials.`,
      citations: [],
      evaluationStatus: 'verified',
      followUpPrompts: [
        language === 'am' ? 'የዚህን ኮርስ ዋና ርዕሶች አብራራልኝ' : 'Explain the core foundational concepts of this course',
        language === 'am' ? 'በምሳሌ አስደግፈህ አሳየኝ' : 'Walk me through a practical university example',
      ],
    }),
    [course.code, course.title, course.titleAm, language],
  );

  useEffect(() => {
    setActiveTab(initialTab);
    setShowUploadForm(false);
    setSemanticResults(null);
    setSemanticQuery('');
  }, [course.id, initialTab]);

  useEffect(() => {
    setCheckpoint(loadAgentCheckpoint(checkpointOwnerUid, course.id, language));
  }, [checkpointOwnerUid, course.id, language]);

  const visibleCourseExams = useMemo(() => {
    const live = filterExaminationsForQueue({
      examinations,
      role: userRole,
      courseId: course.id,
    });
    if (live.length > 0 || !offlinePack) return live;
    return filterExaminationsForQueue({
      examinations: offlinePack.examinations,
      role: userRole,
      courseId: course.id,
    });
  }, [examinations, offlinePack, userRole, course.id]);

  const activeSavedExam = useMemo(
    () => visibleCourseExams.find((e) => e.id === activeExamId) ?? null,
    [visibleCourseExams, activeExamId],
  );

  useEffect(() => {
    if (!initialExamId) return;
    const matched = visibleCourseExams.find((e) => e.id === initialExamId);
    if (matched) {
      setActiveExamId(matched.id);
      setExamTitle(matched.title);
      setQuestions(matched.questions);
      setSelectedAnswers({});
      setShowExamResults(false);
      setEditingActiveExam(false);
    }
  }, [initialExamId, visibleCourseExams]);

  useEffect(() => {
    let active = true;
    const localThreads = loadLocalConversationThreads(checkpointOwnerUid, course.id);

    if (!canUseAiEndpoints || !currentUserUid) {
      setConversations(
        localThreads.map((lt) => ({
          id: lt.id,
          userUid: checkpointOwnerUid,
          courseId: lt.courseId,
          universityId: lt.universityId,
          agentType: lt.agentType,
          language: lt.language,
          title: lt.title,
          createdAt: lt.createdAt,
          updatedAt: lt.updatedAt,
        })),
      );
      if (localThreads.length > 0) {
        setConversationId(localThreads[0].id);
        setMessages(
          localThreads[0].messages.length > 0
            ? [welcomeMessage, ...localThreads[0].messages.filter((m) => m.id !== 'welcome')]
            : [welcomeMessage],
        );
      } else {
        setConversationId(null);
        setMessages([welcomeMessage]);
      }
      return;
    }

    setLoadingSessions(true);
    (async () => {
      try {
        const storedThreads = await listCourseConversations(currentUserUid, course.id);
        if (!active) return;
        setConversations(storedThreads);
        if (storedThreads.length > 0) {
          const newest = storedThreads[0];
          setConversationId(newest.id);
          const storedMessages = await listConversationMessages(newest.id);
          if (!active) return;
          setMessages(storedMessages.length > 0 ? [welcomeMessage, ...storedMessages] : [welcomeMessage]);
          const localCp = loadAgentCheckpoint(currentUserUid, course.id, language);
          if (storedMessages.length > 0 && localCp.turnCount === 0) {
            const rebuilt = reconstructCheckpointFromMessages(
              currentUserUid,
              course.id,
              storedMessages,
              language,
            );
            saveAgentCheckpoint(currentUserUid, rebuilt);
            setCheckpoint(rebuilt);
          }
        } else {
          setConversationId(null);
          setMessages([welcomeMessage]);
        }
      } catch {
        if (active) {
          if (localThreads.length > 0) {
            setConversations(
              localThreads.map((lt) => ({
                id: lt.id,
                userUid: currentUserUid,
                courseId: lt.courseId,
                universityId: lt.universityId,
                agentType: lt.agentType,
                language: lt.language,
                title: lt.title,
                createdAt: lt.createdAt,
                updatedAt: lt.updatedAt,
              })),
            );
            setConversationId(localThreads[0].id);
            setMessages(
              localThreads[0].messages.length > 0
                ? [welcomeMessage, ...localThreads[0].messages]
                : [welcomeMessage],
            );
          } else {
            setConversationId(null);
            setMessages([welcomeMessage]);
          }
        }
      } finally {
        if (active) setLoadingSessions(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [canUseAiEndpoints, checkpointOwnerUid, course.id, course.code, course.title, course.universityId, currentUserUid, language, welcomeMessage]);

  async function handleSelectConversation(conv: Conversation) {
    if (conv.id === conversationId) return;
    setTutorError(null);
    setConversationId(conv.id);

    const localMatch = loadLocalConversationThreads(checkpointOwnerUid, course.id).find(
      (t) => t.id === conv.id,
    );

    if (canUseAiEndpoints && currentUserUid && !conv.id.startsWith('local_')) {
      setLoadingSessions(true);
      try {
        const storedMessages = await listConversationMessages(conv.id);
        const nextMessages = storedMessages.length > 0 ? [welcomeMessage, ...storedMessages] : [welcomeMessage];
        setMessages(nextMessages);
        const rebuilt = reconstructCheckpointFromMessages(
          currentUserUid,
          course.id,
          storedMessages,
          language,
        );
        setCheckpoint(saveAgentCheckpoint(currentUserUid, rebuilt));
        return;
      } catch {
        // Fall through to local cache
      } finally {
        setLoadingSessions(false);
      }
    }

    const cachedMessages = localMatch?.messages.filter((m) => m.id !== 'welcome') ?? [];
    setMessages(cachedMessages.length > 0 ? [welcomeMessage, ...cachedMessages] : [welcomeMessage]);
    const rebuilt = reconstructCheckpointFromMessages(
      checkpointOwnerUid,
      course.id,
      cachedMessages,
      language,
    );
    setCheckpoint(saveAgentCheckpoint(checkpointOwnerUid, rebuilt));
  }

  function handleStartNewTutorSession() {
    setTutorError(null);
    setLastTutorQuery(null);
    setConversationId(null);
    setMessages([welcomeMessage]);
    setCheckpoint(resetAgentCheckpoint(checkpointOwnerUid, course.id, language));
  }

  async function handleDeleteConversationThread(convId: string) {
    if (deletingConversationId) return;
    setDeletingConversationId(convId);
    try {
      if (canUseAiEndpoints && currentUserUid && !convId.startsWith('local_')) {
        await deleteCourseConversation(convId);
      }
      deleteLocalConversationThread(checkpointOwnerUid, course.id, convId);
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (conversationId === convId) {
        if (remaining.length > 0) {
          await handleSelectConversation(remaining[0]);
        } else {
          handleStartNewTutorSession();
        }
      }
    } catch (err: unknown) {
      setTutorError(err instanceof Error ? err.message : 'Unable to delete session.');
    } finally {
      setDeletingConversationId(null);
    }
  }

  function handleExportConversationTranscript() {
    const activeConv = conversations.find((c) => c.id === conversationId);
    const md = exportConversationMarkdown({
      courseCode: course.code,
      courseTitle: course.title,
      conversationTitle: activeConv?.title || `${course.code} Study Session`,
      messages,
      language,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${course.code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-tutor-session.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const courseMaterials = useMemo(() => {
    const live = materials.filter((m) => m.courseId === course.id);
    if (live.length > 0 || !offlinePack) return live;
    return offlinePack.materials;
  }, [materials, offlinePack, course.id]);

  const courseAssignments = useMemo(() => {
    const live = assignments
      .filter((a) => a.courseId === course.id && (canManageMaterials || a.status === 'published'))
      .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));
    if (live.length > 0 || !offlinePack) return live;
    return offlinePack.assignments
      .filter((a) => canManageMaterials || a.status === 'published')
      .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));
  }, [assignments, offlinePack, course.id, canManageMaterials]);

  const effectiveStudentUid = currentUserUid || 'preview_guest';

  async function handleCreateAssignmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onCreateAssignment || isCreatingAssign) return;
    const validation = validateAssignmentInput({
      courseId: course.id,
      title: assignTitle,
      titleAm: assignTitleAm,
      instructions: assignInstructions,
      dueDateIso: assignDueDate,
      maxPoints: Math.round(Number(assignMaxPoints) || 0),
      status: assignStatus,
    });
    setAssignErrors(validation.errors);
    if (!validation.valid) return;

    setIsCreatingAssign(true);
    try {
      await onCreateAssignment({
        courseId: course.id,
        universityId: course.universityId,
        title: assignTitle.trim(),
        ...(assignTitleAm.trim() ? { titleAm: assignTitleAm.trim() } : {}),
        instructions: assignInstructions.trim(),
        dueDateIso: assignDueDate.trim(),
        maxPoints: Math.round(Number(assignMaxPoints) || 100),
        status: assignStatus,
      });
      setAssignTitle('');
      setAssignTitleAm('');
      setAssignInstructions('');
      setAssignMaxPoints(100);
      setAssignStatus('published');
      setAssignErrors({});
      setShowCreateAssignment(false);
    } finally {
      setIsCreatingAssign(false);
    }
  }

  async function handleStudentSubmissionSubmit(e: React.FormEvent, assignment: Assignment, existingContent?: string) {
    e.preventDefault();
    if (!onSubmitAssignment || submittingAssignId) return;
    const content = (submissionDrafts[assignment.id] ?? existingContent ?? '').trim();
    const validation = validateSubmissionInput({
      assignmentId: assignment.id,
      content,
    });
    if (!validation.valid) {
      setSubmissionErrors((prev) => ({ ...prev, [assignment.id]: validation.errors.content || 'Invalid response.' }));
      return;
    }
    setSubmissionErrors((prev) => {
      const next = { ...prev };
      delete next[assignment.id];
      return next;
    });
    setSubmittingAssignId(assignment.id);
    try {
      await onSubmitAssignment(assignment, content);
    } finally {
      setSubmittingAssignId(null);
    }
  }

  async function handleTeacherGradeSubmit(e: React.FormEvent, submission: Submission, assignment: Assignment) {
    e.preventDefault();
    if (!onGradeSubmission || gradingSubId) return;
    const rawScore = gradeScores[submission.id] ?? (typeof submission.score === 'number' ? String(submission.score) : '');
    const parsedScore = rawScore === '' ? NaN : Number(rawScore);
    const feedback = gradeFeedbacks[submission.id] ?? submission.feedback ?? '';
    const validation = validateGradeInput({
      score: Number.isFinite(parsedScore) ? Math.round(parsedScore) : -1,
      maxPoints: assignment.maxPoints,
      feedback,
    });
    if (!validation.valid) {
      setGradeErrors((prev) => ({
        ...prev,
        [submission.id]: validation.errors.score || validation.errors.feedback || 'Invalid grade.',
      }));
      return;
    }
    setGradeErrors((prev) => {
      const next = { ...prev };
      delete next[submission.id];
      return next;
    });
    setGradingSubId(submission.id);
    try {
      await onGradeSubmission(submission, assignment, Math.round(parsedScore), feedback.trim());
    } finally {
      setGradingSubId(null);
    }
  }

  function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Unable to read the selected file.'));
      reader.readAsDataURL(file);
    });
  }

  async function processUploadedFile(file: File) {
    setExtractError(null);
    setExtractStatus(null);
    setMatErrors({});

    const lower = file.name.toLowerCase();
    const isText =
      file.type === 'text/plain' ||
      file.type === 'text/markdown' ||
      lower.endsWith('.txt') ||
      lower.endsWith('.md');
    const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isDocx =
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lower.endsWith('.docx');
    const isPptx =
      file.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      lower.endsWith('.pptx');

    if (!isText && !isPdf && !isDocx && !isPptx) {
      setExtractError(
        language === 'am'
          ? 'የተፈቀዱ የፋይል ዓይነቶች PDF፣ DOCX፣ PPTX፣ TXT ወይም MD ብቻ ናቸው።'
          : 'Unsupported file format. Please choose a PDF, DOCX, PPTX, TXT, or MD file.',
      );
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      setExtractError(
        language === 'am'
          ? 'የፋይሉ መጠን ከ6 MB መብለጥ የለበትም።'
          : 'File is larger than 6 MB. Please upload a smaller document or paste the key notes.',
      );
      return;
    }

    const derivedTitle = file.name
      .replace(/\.(pdf|docx|pptx|txt|md)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 180);

    if (isText) {
      try {
        const text = (await file.text()).replace(/\u0000/g, '').trim();
        if (!text) {
          setExtractError(
            language === 'am' ? 'የተመረጠው ፋይል ባዶ ነው።' : 'The selected text file is empty.',
          );
          return;
        }
        if (!matTitle.trim()) setMatTitle(derivedTitle || 'Lecture Notes');
        setMatContent(text.slice(0, MATERIAL_MAX_CONTENT_LENGTH));
        setMatPageCount(Math.max(1, Math.min(500, Math.ceil(text.length / 2200))));
        setExtractStatus(
          language === 'am'
            ? `ከ"${file.name}" ጽሑፍ በተሳካ ሁኔታ ተነቧል።`
            : `Loaded study text from "${file.name}". Review and save to course.`,
        );
      } catch {
        setExtractError('Unable to read the selected text file.');
      }
      return;
    }

    if (!isAuthenticated) {
      setExtractError(
        language === 'am'
          ? 'PDF፣ DOCX ወይም PPTX ሰነዶችን ለማውጣት በመጀመሪያ በGoogle ይግቡ።'
          : 'Please sign in with Google to extract page & slide-indexed text from PDF, DOCX, or PPTX files.',
      );
      return;
    }

    setIsExtracting(true);
    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }
      const base64Data = await readFileAsBase64(file);
      const resolvedMime = isPdf
        ? 'application/pdf'
        : isDocx
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

      const res = await fetch('/api/materials/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: course.id,
          universityId: course.universityId,
          fileName: file.name,
          mimeType: resolvedMime,
          base64Data,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to extract text from document.');
      }
      const cleanPages = Math.max(1, Math.min(500, Math.round(Number(data.pageCount) || 1)));
      const cleanText = String(data.contentText || '').slice(0, MATERIAL_MAX_CONTENT_LENGTH);
      const previewChunks = splitMaterialIntoChunks({
        id: 'preview',
        courseId: course.id,
        universityId: course.universityId,
        contentText: cleanText,
        pageCount: cleanPages,
        authorUid: checkpointOwnerUid,
      }).length;

      setMatTitle(data.title || derivedTitle || 'Course Material');
      if (data.titleAm) setMatTitleAm(data.titleAm);
      setMatPageCount(cleanPages);
      setMatContent(cleanText);
      const unitLabel = isPptx
        ? language === 'am'
          ? 'ስላይዶች'
          : 'slides'
        : language === 'am'
          ? 'ገጾች'
          : 'pages';
      setExtractStatus(
        language === 'am'
          ? `ከ"${file.name}" (${cleanPages} ${unitLabel} · ${previewChunks} የፍለጋ ክፍሎች) በተሳካ ሁኔታ ወጥቷል።`
          : `Extracted ${cleanPages} ${unitLabel} (${previewChunks} vector-ready chunks) from "${file.name}". Review and save to course.`,
      );
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error
          ? err.message
          : 'Could not extract document automatically. You can paste key notes below.',
      );
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedFile(file);
  }

  async function handleFileDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDraggingFile(false);
    if (isExtracting) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processUploadedFile(file);
    }
  }

  async function handleSaveMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!onCreateMaterial || isSavingMaterial) return;
    const validation = validateMaterialInput({
      courseId: course.id,
      title: matTitle,
      titleAm: matTitleAm,
      type: matType,
      contentText: matContent,
      pageCount: Math.round(Number(matPageCount) || 0),
    });
    setMatErrors(validation.errors);
    if (!validation.valid) return;

    setIsSavingMaterial(true);
    setExtractError(null);
    try {
      await onCreateMaterial({
        courseId: course.id,
        universityId: course.universityId,
        title: matTitle.trim(),
        ...(matTitleAm.trim() ? { titleAm: matTitleAm.trim() } : {}),
        type: matType,
        contentText: matContent.trim(),
        pageCount: Math.max(1, Math.min(500, Math.round(Number(matPageCount) || 1))),
      });
      setMatTitle('');
      setMatTitleAm('');
      setMatType('lecture_note');
      setMatPageCount(1);
      setMatContent('');
      setExtractStatus(null);
      setMatErrors({});
      setShowUploadForm(false);
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Unable to save course material.');
    } finally {
      setIsSavingMaterial(false);
    }
  }

  async function handleDeleteMaterialClick(materialId: string) {
    if (!onDeleteMaterial || deletingMaterialId) return;
    setDeletingMaterialId(materialId);
    try {
      await onDeleteMaterial(materialId);
    } finally {
      setDeletingMaterialId(null);
    }
  }

  async function handleAskTutor(questionText?: string, isRetry = false) {
    const query = (questionText ?? promptInput).trim();
    if (!query || isSending) return;
    if (!isAuthenticated) {
      setTutorError(
        language === 'am'
          ? 'የAI አስጠኚን ለመጠቀም በመጀመሪያ በGoogle ይግቡ።'
          : 'Please sign in with Google to use the grounded AI Tutor.',
      );
      return;
    }
    if (!canUseAiEndpoints) {
      setTutorError(
        language === 'am'
          ? 'የAI አስጠኚን ለመጠቀም በመጀመሪያ በዚህ ኮርስ ይመዝገቡ።'
          : 'Please enroll in this course first to access the AI Tutor.',
      );
      return;
    }

    setTutorError(null);
    setLastTutorQuery(query);
    const userMsg: TutorMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      content: query,
    };
    if (!isRetry) {
      setPromptInput('');
      setMessages((prev) => [...prev, userMsg]);
    }
    setIsSending(true);

    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      const res = await fetch('/api/ai/tutor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: course.id,
          universityId: course.universityId,
          message: query,
          courseTitle: course.title,
          courseCode: course.code,
          universityName: university?.name || 'Ethiopian University',
          language,
          agentMode,
          checkpointState: checkpoint,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to get AI Tutor response.');
      }
      const assistantMsg: TutorMessage = {
        id: `a_${Date.now()}`,
        sender: 'assistant',
        agentUsed: data.agentUsed,
        content: data.answer,
        citations: data.citations || [],
        evaluationStatus: data.evaluationStatus,
        followUpPrompts: data.followUpPrompts || [],
      };
      const updatedCp: AgentCheckpointState =
        data.checkpointState && typeof data.checkpointState === 'object'
          ? (data.checkpointState as AgentCheckpointState)
          : advanceAgentCheckpoint(checkpoint, {
              userQuery: query,
              assistantAnswer: assistantMsg.content,
              agentUsed: assistantMsg.agentUsed,
              citations: assistantMsg.citations,
              followUpPrompts: assistantMsg.followUpPrompts,
              language,
            });
      setCheckpoint(saveAgentCheckpoint(checkpointOwnerUid, updatedCp));
      if (Array.isArray(data.groundedPassages) && data.groundedPassages.length > 0) {
        const mode: 'semantic-hybrid' | 'lexical' =
          data.retrievalMode === 'semantic-hybrid' ? 'semantic-hybrid' : 'lexical';
        setMessageGrounding((prev) => ({
          ...prev,
          [assistantMsg.id]: {
            retrievalMode: mode,
            passages: data.groundedPassages as GroundedPassage[],
          },
        }));
      }
      const nextThreadMessages = [...messages.filter((m) => m.id !== 'welcome'), ...(isRetry ? [] : [userMsg]), assistantMsg];
      setMessages((prev) => [...prev, assistantMsg]);

      const derivedTitle = deriveConversationTitle(query, course.code, language);
      const resolvedAgentType = agentMode === 'auto' ? 'tutor' : agentMode;

      if (currentUserUid) {
        try {
          let activeConvId = conversationId;
          let activeConv = conversations.find((c) => c.id === activeConvId) || null;
          if (!activeConvId) {
            const created = await createCourseConversation({
              userUid: currentUserUid,
              courseId: course.id,
              universityId: course.universityId,
              agentType: resolvedAgentType,
              language,
              title: derivedTitle,
            });
            activeConvId = created.id;
            activeConv = created;
            setConversationId(created.id);
            setConversations((prev) => sortConversationsNewestFirst([created, ...prev]));
          } else {
            const nextTitle =
              activeConv && isGenericConversationTitle(activeConv.title, course.code)
                ? derivedTitle
                : undefined;
            await updateCourseConversationMeta(activeConvId, {
              ...(nextTitle ? { title: nextTitle } : {}),
              agentType: resolvedAgentType,
              language,
            });
            const nowIso = new Date().toISOString();
            setConversations((prev) =>
              sortConversationsNewestFirst(
                prev.map((c) =>
                  c.id === activeConvId
                    ? { ...c, ...(nextTitle ? { title: nextTitle } : {}), updatedAt: nowIso }
                    : c,
                ),
              ),
            );
          }
          await appendConversationMessage(activeConvId, { sender: 'user', content: query });
          await appendConversationMessage(activeConvId, {
            sender: 'assistant',
            agentUsed: assistantMsg.agentUsed,
            content: assistantMsg.content,
            citations: assistantMsg.citations,
            evaluationStatus: assistantMsg.evaluationStatus,
          });
          saveLocalConversationThread(checkpointOwnerUid, {
            id: activeConvId,
            courseId: course.id,
            universityId: course.universityId,
            agentType: resolvedAgentType,
            language,
            title: activeConv?.title || derivedTitle,
            messages: nextThreadMessages,
            createdAt:
              typeof activeConv?.createdAt === 'string'
                ? activeConv.createdAt
                : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          await recordAiUsageEvent({
            userUid: currentUserUid,
            universityId: course.universityId,
            courseId: course.id,
            agentType: assistantMsg.agentUsed || agentMode,
            modelName: 'gemini-4-hydrogen',
            estimatedTokens: Math.max(120, Math.round((query.length + assistantMsg.content.length) / 4)),
          });
        } catch {
          // Non-blocking persistence fallback
        }
      }
    } catch (err: unknown) {
      setTutorError(err instanceof Error ? err.message : 'Unable to reach AI Tutor.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleGenerateExam() {
    if (examLoading) return;
    if (!isAuthenticated) {
      setExamError(
        language === 'am'
          ? 'የልምምድ ፈተና ለማዘጋጀት በመጀመሪያ በGoogle ይግቡ።'
          : 'Please sign in with Google to generate practice examinations.',
      );
      return;
    }
    if (!canUseAiEndpoints) {
      setExamError(
        language === 'am'
          ? 'ፈተና ለመሥራት በመጀመሪያ በዚህ ኮርስ ይመዝገቡ።'
          : 'Please enroll in this course before generating a practice exam.',
      );
      return;
    }

    setExamError(null);
    setExamPersistMessage(null);
    setExamLoading(true);
    setShowExamResults(false);
    setSelectedAnswers({});

    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      const res = await fetch('/api/ai/exam', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: course.id,
          universityId: course.universityId,
          courseTitle: course.title,
          courseCode: course.code,
          topic: examTopic,
          difficulty: examDifficulty,
          language: language === 'am' ? 'am' : 'en',
          count: 4,
          includeShortAnswer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate examination.');
      }
      const nextQuestions = Array.isArray(data.questions) ? (data.questions as ExamQuestion[]) : [];
      setActiveExamId(null);
      setTimedExamActive(false);
      setEditingActiveExam(false);
      setExamTitle(data.examTitle || `${course.code} Practice Assessment`);
      setQuestions(nextQuestions);
      if (Array.isArray(data.groundedPassages) && data.groundedPassages.length > 0) {
        setExamGrounding({
          retrievalMode: data.retrievalMode === 'semantic-hybrid' ? 'semantic-hybrid' : 'lexical',
          passages: data.groundedPassages as GroundedPassage[],
        });
      } else {
        setExamGrounding(null);
      }

      if (currentUserUid) {
        void recordAiUsageEvent({
          userUid: currentUserUid,
          universityId: course.universityId,
          courseId: course.id,
          agentType: 'exam',
          modelName: 'gemini-4-hydrogen',
          estimatedTokens: Math.max(250, nextQuestions.length * 160),
        }).catch(() => {});
      }
    } catch (err: unknown) {
      setExamError(err instanceof Error ? err.message : 'Unable to generate examination.');
    } finally {
      setExamLoading(false);
    }
  }

  async function handleSaveGeneratedExam(targetStatus: Examination['status']) {
    if (!onCreateExamination || !canManageMaterials || questions.length === 0 || savingExam) return;
    setSavingExam(true);
    setExamError(null);
    setExamPersistMessage(null);
    try {
      const created = await onCreateExamination({
        courseId: course.id,
        universityId: course.universityId,
        title: examTitle || `${course.code} Practice Assessment`,
        difficulty: examDifficulty,
        language: language === 'am' ? 'am' : 'en',
        status: targetStatus,
        questions,
      });
      setActiveExamId(created.id);
      setExamPersistMessage(
        targetStatus === 'published'
          ? language === 'am'
            ? 'ፈተናው ለተማሪዎች ታትሟል።'
            : 'Examination saved and published to enrolled students.'
          : targetStatus === 'approved'
            ? language === 'am'
              ? 'ፈተናው ጸድቋል።'
              : 'Examination saved and approved for publication.'
            : language === 'am'
              ? 'ፈተናው እንደ ረቂቅ ተቀምጧል።'
              : 'Examination saved as draft for instructor review.',
      );
    } catch (err: unknown) {
      setExamError(err instanceof Error ? err.message : 'Unable to save examination.');
    } finally {
      setSavingExam(false);
    }
  }

  async function handleTransitionSavedExam(exam: Examination, nextStatus: Examination['status']) {
    if (!onUpdateExamination || !canManageMaterials || updatingExamId) return;
    setUpdatingExamId(exam.id);
    setExamError(null);
    try {
      await onUpdateExamination(exam.id, { status: nextStatus });
      setExamPersistMessage(
        nextStatus === 'published'
          ? language === 'am'
            ? `"${exam.title}" ለተማሪዎች ታትሟል።`
            : `Published "${exam.title}" to enrolled students.`
          : nextStatus === 'approved'
            ? language === 'am'
              ? `"${exam.title}" ጸድቋል።`
              : `Approved "${exam.title}" for publication.`
            : language === 'am'
              ? `"${exam.title}" ወደ ረቂቅ ተመልሷል።`
              : `Returned "${exam.title}" to draft.`,
      );
    } catch (err: unknown) {
      setExamError(err instanceof Error ? err.message : 'Unable to update examination status.');
    } finally {
      setUpdatingExamId(null);
    }
  }

  async function handleDeleteSavedExam(exam: Examination) {
    if (!onDeleteExamination || !canManageMaterials || updatingExamId) return;
    setUpdatingExamId(exam.id);
    setExamError(null);
    try {
      await onDeleteExamination(exam.id);
      if (activeExamId === exam.id) {
        setActiveExamId(null);
        setQuestions([]);
        setExamTitle('');
        setEditingActiveExam(false);
      }
      setExamPersistMessage(
        language === 'am' ? `"${exam.title}" ተሰርዟል።` : `Removed "${exam.title}".`,
      );
    } catch (err: unknown) {
      setExamError(err instanceof Error ? err.message : 'Unable to remove examination.');
    } finally {
      setUpdatingExamId(null);
    }
  }

  function openModalQuestionEditor() {
    setEditDraftTitle(examTitle);
    setEditDraftQuestions(
      questions.map((q) => ({
        ...q,
        options: [...q.options],
      })),
    );
    setEditDraftError(null);
    setEditingActiveExam(true);
  }

  async function handleSaveModalExamEdits() {
    const cleaned = editDraftQuestions.map((q) => {
      const isShort = normalizeQuestionType(q.type, q.options) === 'short_answer';
      if (isShort) {
        return {
          ...q,
          prompt: q.prompt.trim(),
          options: [],
          correctAnswer: q.correctAnswer.trim(),
          explanation: q.explanation.trim(),
        };
      }
      const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
      const safeAns = cleanOpts.includes(q.correctAnswer.trim())
        ? q.correctAnswer.trim()
        : cleanOpts[0] || '';
      return {
        ...q,
        prompt: q.prompt.trim(),
        options: cleanOpts,
        correctAnswer: safeAns,
        explanation: q.explanation.trim(),
      };
    });
    const validation = validateExaminationUpdate({
      title: editDraftTitle,
      questions: cleaned,
      status: activeSavedExam?.status ?? 'draft',
    });
    if (!validation.valid) {
      setEditDraftError(Object.values(validation.errors)[0] || 'Check question fields.');
      return;
    }
    setEditDraftError(null);
    if (activeSavedExam && onUpdateExamination) {
      setUpdatingExamId(activeSavedExam.id);
      try {
        await onUpdateExamination(activeSavedExam.id, {
          title: editDraftTitle.trim(),
          questions: cleaned,
        });
      } finally {
        setUpdatingExamId(null);
      }
    }
    setExamTitle(editDraftTitle.trim());
    setQuestions(cleaned);
    setEditingActiveExam(false);
    setExamPersistMessage(
      language === 'am' ? 'የፈተናው ጥያቄዎች ተስተካክለዋል።' : 'Examination questions updated.',
    );
  }

  async function handleSemanticSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const query = semanticQuery.trim();
    if (!query || semanticSearching) return;
    setSemanticError(null);
    setSemanticSearching(true);
    try {
      if (canUseAiEndpoints) {
        const idToken = await getCurrentIdToken();
        if (idToken) {
          const res = await fetch('/api/ai/semantic-search', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              courseId: course.id,
              universityId: course.universityId,
              query,
              limit: 5,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Semantic search failed.');
          }
          setSemanticResults(Array.isArray(data.passages) ? (data.passages as GroundedPassage[]) : []);
          setSemanticMode(data.retrievalMode === 'semantic-hybrid' ? 'semantic-hybrid' : 'lexical');
          return;
        }
      }

      // Preview-mode / local fallback ranking over strictly course-scoped materials
      const materialMap = new Map(courseMaterials.map((m) => [m.id, m]));
      const chunks = courseMaterials.flatMap((m) => splitMaterialIntoChunks(m));
      const ranked = hybridRankMaterialChunks({
        query,
        chunks,
        courseId: course.id,
        limit: 5,
      }).filter((item) => item.score > 0);
      const passages: GroundedPassage[] = ranked.map((item) => {
        const parent = materialMap.get(item.chunk.materialId);
        return {
          chunkId: item.chunk.id,
          materialId: item.chunk.materialId,
          title: parent?.title || 'Course Material',
          pageNumber: item.chunk.pageNumber,
          excerpt: item.chunk.content.slice(0, 260),
          score: item.score,
          retrievalMode: 'lexical',
        };
      });
      setSemanticResults(passages);
      setSemanticMode('lexical');
    } catch (err: unknown) {
      setSemanticError(err instanceof Error ? err.message : 'Unable to search course materials.');
    } finally {
      setSemanticSearching(false);
    }
  }

  async function recordAttemptMastery(percentage: number) {
    if (!isAuthenticated || !currentUserUid || !isEnrolled) return;
    try {
      const existing = await getStudentLearningProgress(currentUserUid, course.id);
      const nextMastery = existing ? Math.round((existing.masteryScore + percentage) / 2) : percentage;
      const nextCompleted = existing?.completedModules ?? courseMaterials.length;
      const nextExamsTaken = (existing?.examsTaken ?? 0) + 1;
      await upsertLearningProgress(currentUserUid, course.id, course.universityId, {
        masteryScore: nextMastery,
        completedModules: nextCompleted,
        examsTaken: nextExamsTaken,
      });
      onProgressUpdated?.({
        id: `${currentUserUid}_${course.id}`,
        studentUid: currentUserUid,
        courseId: course.id,
        universityId: course.universityId,
        masteryScore: nextMastery,
        completedModules: nextCompleted,
        examsTaken: nextExamsTaken,
      });
    } catch {
      // Non-blocking progress sync
    }
  }

  async function syncPendingOfflineAttempts() {
    if (!isOnline || !isAuthenticated || !currentUserUid || syncingOfflineAttempts) return;
    const mine = loadPendingOfflineExamAttempts(checkpointOwnerUid).filter(
      (a) => a.courseId === course.id,
    );
    if (mine.length === 0) return;

    setSyncingOfflineAttempts(true);
    try {
      const idToken = await getCurrentIdToken();
      let syncedCount = 0;
      for (const item of mine) {
        let finalPct = item.report.percentage;
        if (item.needsAiReview && idToken) {
          try {
            const res = await fetch('/api/ai/grade-exam', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                courseId: item.courseId,
                examId: item.examId,
                examTitle: item.examTitle,
                language: language === 'am' ? 'am' : 'en',
                elapsedSeconds: item.report.elapsedSeconds,
                questions: item.questions,
                answers: item.answers,
              }),
            });
            if (res.ok) {
              const serverReport = (await res.json()) as GradedExamReport;
              finalPct = serverReport.percentage;
            }
          } catch {
            // Keep local percentage if AI grading retry fails
          }
        }
        await recordAttemptMastery(finalPct);
        removePendingOfflineExamAttempt(item.attemptId);
        syncedCount++;
      }
      setPendingOfflineAttempts(
        loadPendingOfflineExamAttempts(checkpointOwnerUid).filter((a) => a.courseId === course.id),
      );
      if (syncedCount > 0) {
        setExamPersistMessage(
          language === 'am'
            ? `${syncedCount} ከመስመር ውጭ የተሠሩ ፈተናዎች በተሳካ ሁኔታ ተመሳስለዋል።`
            : `Synced ${syncedCount} offline exam attempt${syncedCount > 1 ? 's' : ''} to your course mastery profile.`,
        );
      }
    } finally {
      setSyncingOfflineAttempts(false);
    }
  }

  useEffect(() => {
    setPendingOfflineAttempts(
      loadPendingOfflineExamAttempts(checkpointOwnerUid).filter((a) => a.courseId === course.id),
    );
  }, [checkpointOwnerUid, course.id]);

  useEffect(() => {
    if (isOnline && isAuthenticated && currentUserUid && pendingOfflineAttempts.length > 0) {
      void syncPendingOfflineAttempts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isAuthenticated, currentUserUid]);

  async function handleTimedExamGraded(report: GradedExamReport, syncedToCloud: boolean) {
    setPendingOfflineAttempts(
      loadPendingOfflineExamAttempts(checkpointOwnerUid).filter((a) => a.courseId === course.id),
    );
    if (syncedToCloud) {
      await recordAttemptMastery(report.percentage);
    }
  }

  async function handleCheckExamAnswers() {
    setShowExamResults(true);
    if (questions.length === 0) return;
    const correctCount = questions.filter((q) => selectedAnswers[q.id] === q.correctAnswer).length;
    const scorePct = Math.round((correctCount / questions.length) * 100);
    await recordAttemptMastery(scorePct);
  }

  const examScore = useMemo(() => {
    if (!showExamResults || questions.length === 0) return 0;
    return questions.filter((q) => selectedAnswers[q.id] === q.correctAnswer).length;
  }, [showExamResults, questions, selectedAnswers]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="relative px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
          <div className="pr-10 sm:pr-0 min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                {course.code}
              </span>
              <span> · {university?.name || 'Ethiopian University'}</span>
              {department && <span> · {department.name}</span>}
            </div>
            <h2
              id="course-modal-title"
              className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-0.5 leading-snug"
            >
              {language === 'am' && course.titleAm ? course.titleAm : course.title}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onSaveOfflinePack && (
              <button
                type="button"
                aria-pressed={Boolean(offlinePack)}
                onClick={() =>
                  offlinePack && onRemoveOfflinePack
                    ? onRemoveOfflinePack(course.id)
                    : onSaveOfflinePack(course)
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  offlinePack
                    ? 'border-[#0D9488] bg-[#0D9488]/10 text-[#0D9488]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{offlinePack ? t.offlinePackSaved : t.saveOfflinePack}</span>
              </button>
            )}
            {!isEnrolled && (
              <button
                type="button"
                onClick={() => onEnroll(course)}
                className="px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.enrollAction}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close course workspace"
              className="absolute top-3.5 right-3.5 sm:static p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('tutor')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'tutor'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? 'AI አስጠኚ' : 'AI Tutor'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('materials')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'materials'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? `የትምህርት ቁሳቁስ (${courseMaterials.length})` : `Course Materials (${courseMaterials.length})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('exam')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'exam'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? 'የልምምድ ፈተና' : 'Practice Exam'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assignments')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'assignments'
                  ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {language === 'am' ? `የቤት ሥራ (${courseAssignments.length})` : `Assignments (${courseAssignments.length})`}
            </button>
          </div>

          {activeTab === 'tutor' && (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="tutor-agent-mode" className="text-slate-600 dark:text-slate-400">
                Agent:
              </label>
              <select
                id="tutor-agent-mode"
                value={agentMode}
                onChange={(e) => setAgentMode(e.target.value as typeof agentMode)}
                className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-xs"
              >
                <option value="auto">Auto Orchestrator</option>
                <option value="tutor">AI Tutor Agent</option>
                <option value="document">Document Understanding</option>
                <option value="research">Research Assistant</option>
                <option value="teacher_assistant">Teacher Assistant</option>
              </select>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'tutor' && (
            <div className="flex flex-col h-full gap-4">
              {/* Saved AI Tutor Session History Bar */}
              <div
                data-testid="tutor-session-bar"
                className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={showSessionHistory}
                    onClick={() => setShowSessionHistory((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      showSessionHistory
                        ? 'bg-[#0F2D52] border-[#0F2D52] text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0D9488]'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {t.tutorSessionsLabel} ({conversations.length})
                    </span>
                  </button>
                  {loadingSessions && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      <span>{language === 'am' ? 'በመጫን ላይ...' : 'Loading...'}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleStartNewTutorSession}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#0D9488] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.newTutorSessionAction}</span>
                  </button>
                  <button
                    type="button"
                    disabled={messages.filter((m) => m.id !== 'welcome').length === 0}
                    onClick={handleExportConversationTranscript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#0D9488] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.exportSessionAction}</span>
                  </button>
                </div>
              </div>

              {showSessionHistory && (
                <div
                  data-testid="tutor-session-drawer"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2"
                >
                  {conversations.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.emptyTutorSessions}</p>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto">
                      {conversations.map((conv) => {
                        const isActiveConv = conv.id === conversationId;
                        return (
                          <div
                            key={conv.id}
                            className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border transition-colors ${
                              isActiveConv
                                ? 'bg-white dark:bg-slate-900 border-[#0D9488]'
                                : 'bg-white/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                void handleSelectConversation(conv);
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                                {conv.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                <span>{formatConversationTimestamp(conv.updatedAt || conv.createdAt, language)}</span>
                                <span aria-hidden="true">·</span>
                                <span>{conv.agentType}</span>
                                {isActiveConv && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#0D9488] font-medium">
                                      {language === 'am' ? 'ንቁ ክፍለ ጊዜ' : 'Active'}
                                    </span>
                                  </>
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              disabled={deletingConversationId === conv.id}
                              aria-label={`${t.deleteSessionAction}: ${conv.title}`}
                              onClick={() => {
                                void handleDeleteConversationThread(conv.id);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Persistent Multi-Turn LangGraph Study Checkpoint Bar */}
              <div
                data-testid="agent-checkpoint-bar"
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0F2D52] dark:text-white">
                      {t.agentCheckpointHeading}
                    </span>
                    <span className="font-mono-tabular text-[#0D9488]">
                      Turn {checkpoint.turnCount} · {checkpoint.activeAgent}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCheckpoint(resetAgentCheckpoint(checkpointOwnerUid, course.id, language))
                    }
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{t.resetCheckpointAction}</span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {STUDY_GRAPH_NODES.map((node) => {
                    const isCurrent = checkpoint.currentStep === node;
                    const labelMap: Record<StudyGraphNode, string> = {
                      diagnose: language === 'am' ? '1. ምርመራ' : '1. Diagnose',
                      explain: language === 'am' ? '2. ማብራሪያ' : '2. Explain',
                      practice: language === 'am' ? '3. ልምምድ' : '3. Practice',
                      review: language === 'am' ? '4. ክለሳ' : '4. Review',
                    };
                    return (
                      <button
                        key={node}
                        type="button"
                        onClick={() => {
                          const updated = saveAgentCheckpoint(checkpointOwnerUid, {
                            ...checkpoint,
                            currentStep: node,
                            updatedAt: new Date().toISOString(),
                          });
                          setCheckpoint(updated);
                        }}
                        aria-pressed={isCurrent}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded-md border text-center transition-colors cursor-pointer truncate ${
                          isCurrent
                            ? 'bg-[#0F2D52] border-[#0F2D52] text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-[#0D9488]'
                        }`}
                      >
                        {labelMap[node]}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="truncate">
                    <strong className="text-slate-800 dark:text-slate-200">
                      {language === 'am' ? 'ቀጣይ እርምጃ፡ ' : 'Next step: '}
                    </strong>
                    {checkpoint.nextStudyAction}
                  </span>
                  {checkpoint.coveredConcepts.length > 0 && (
                    <span className="font-mono-tabular text-[#0D9488] truncate">
                      {checkpoint.coveredConcepts.slice(-3).join(' · ')}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-4 rounded-xl border ${
                      msg.sender === 'user'
                        ? 'bg-[#0F2D52] text-white border-[#0F2D52] ml-8'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 mr-4'
                    }`}
                  >
                    {msg.sender === 'assistant' && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#0D9488] font-medium mb-2">
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{msg.agentUsed || 'AI Tutor Agent'}</span>
                        {msg.evaluationStatus && (
                          <span className="text-slate-500 dark:text-slate-400">
                            · Evaluation: {msg.evaluationStatus}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-medium">Sources: </span>
                        {msg.citations.join(' · ')}
                      </div>
                    )}
                    {messageGrounding[msg.id] && messageGrounding[msg.id].passages.length > 0 && (
                      <div className="mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {t.groundedEvidenceHeading} ·{' '}
                          <span className="text-[#0D9488]">
                            {messageGrounding[msg.id].retrievalMode === 'semantic-hybrid'
                              ? 'Semantic + Lexical Hybrid (gemini-embedding-2)'
                              : 'Bilingual Lexical Match'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {messageGrounding[msg.id].passages.slice(0, 2).map((p) => (
                            <div
                              key={p.chunkId}
                              className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                            >
                              <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {p.title} · p.{p.pageNumber}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                {p.excerpt}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {msg.followUpPrompts && msg.followUpPrompts.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {msg.followUpPrompts.map((fp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleAskTutor(fp)}
                            className="px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:border-[#0D9488] text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                          >
                            {fp}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {tutorError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                  <span>{tutorError}</span>
                  {lastTutorQuery && (
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => handleAskTutor(lastTutorQuery, true)}
                      className="px-2.5 py-1 rounded-md bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {language === 'am' ? 'እንደገና ሞክር' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              {!canUseAiEndpoints && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {!isAuthenticated
                        ? language === 'am'
                          ? 'የAI አስጠኚን እና የተፈቀዱ የኮርስ ሰነዶችን ለመጠቀም በGoogle ይግቡ።'
                          : 'Sign in with Google to use the authenticated AI Tutor and course materials.'
                        : language === 'am'
                          ? 'ይህን ኮርስ ለመጠቀም በመጀመሪያ ይመዝገቡ።'
                          : 'Enroll in this course to unlock the AI Tutor.'}
                    </span>
                  </div>
                  {!isAuthenticated && onSignIn ? (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="px-3 py-1.5 font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {language === 'am' ? 'በGoogle ይግቡ' : 'Sign in with Google'}
                    </button>
                  ) : !isEnrolled ? (
                    <button
                      type="button"
                      onClick={() => onEnroll(course)}
                      className="px-3 py-1.5 font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t.enrollAction}
                    </button>
                  ) : null}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskTutor();
                }}
                className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
              >
                <label htmlFor="tutor-prompt-input" className="sr-only">
                  {t.aiTutorPlaceholder}
                </label>
                <input
                  id="tutor-prompt-input"
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={t.aiTutorPlaceholder}
                  disabled={isSending || !canUseAiEndpoints}
                  className="flex-1 px-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D9488] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isSending || !promptInput.trim() || !canUseAiEndpoints}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>{isSending ? 'Thinking...' : t.sendPrompt}</span>
                </button>
              </form>
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {language === 'am' ? 'የኮርሱ የተፈቀዱ የትምህርት ሰነዶች' : 'Approved Course Materials & Lecture Notes'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {language === 'am'
                      ? 'የAI አስጠኚው እና የልምምድ ፈተናው መልሶቻቸውን በእነዚህ ሰነዶች ላይ ይመሠርታሉ።'
                      : 'The AI Tutor and Practice Exam agents ground their responses in these materials.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {offlinePack && (
                    <button
                      type="button"
                      onClick={() => {
                        const md = exportStudyPackMarkdown(offlinePack, language);
                        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `${course.code.toLowerCase()}-study-pack.md`;
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                        URL.revokeObjectURL(url);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                      <span>
                        {language === 'am' ? 'አውርድ (.md)' : `Export .md (${formatPackSizeKb(offlinePack.estimatedBytes)})`}
                      </span>
                    </button>
                  )}
                  {canManageMaterials && onCreateMaterial && (
                    <button
                      type="button"
                      onClick={() => setShowUploadForm((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.uploadMaterialAction}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Semantic Course Material Search */}
              <form
                onSubmit={handleSemanticSearchSubmit}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center gap-2"
              >
                <div className="flex-1 min-w-[200px] relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="course-semantic-search-input"
                    type="text"
                    aria-label={t.semanticSearchAction}
                    value={semanticQuery}
                    onChange={(e) => setSemanticQuery(e.target.value)}
                    placeholder={t.semanticSearchPlaceholder}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={semanticSearching || !semanticQuery.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {semanticSearching && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>{t.semanticSearchAction}</span>
                </button>
                {semanticResults !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setSemanticResults(null);
                      setSemanticQuery('');
                      setSemanticError(null);
                    }}
                    className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                  >
                    {language === 'am' ? 'አጽዳ' : 'Clear'}
                  </button>
                )}
              </form>

              {semanticError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {semanticError}
                </div>
              )}

              {semanticResults !== null && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {t.groundedEvidenceHeading} ({semanticResults.length})
                    </span>
                    {semanticMode && (
                      <span className="text-[#0D9488] font-medium">
                        {semanticMode === 'semantic-hybrid'
                          ? 'Semantic + Lexical Hybrid (gemini-embedding-2)'
                          : 'Course-Scoped Lexical Match'}
                      </span>
                    )}
                  </div>
                  {semanticResults.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {language === 'am'
                        ? 'በዚህ ኮርስ ሰነዶች ውስጥ ተዛማጅ ምንባብ አልተገኘም።'
                        : 'No matching course passages found for that query.'}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {semanticResults.map((p) => (
                        <div
                          key={p.chunkId}
                          className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono-tabular">
                            <span className="font-semibold text-[#0F2D52] dark:text-slate-200">
                              {p.title} · Page {p.pageNumber}
                            </span>
                            <span className="text-[#0D9488]">
                              Score {(p.score * 100).toFixed(0)}%
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {p.excerpt}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {canManageMaterials && onCreateMaterial && showUploadForm && (
                <form
                  onSubmit={handleSaveMaterial}
                  className="p-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F2D52] dark:text-slate-200">
                      {language === 'am'
                        ? 'PDF፣ DOCX፣ PPTX፣ TXT ወይም የትምህርት ማስታወሻ ይጫኑ'
                        : 'Upload PDF, DOCX, PPTX, TXT, or Markdown Lecture Handout'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowUploadForm(false)}
                      className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {language === 'am' ? 'ዝጋ' : 'Close'}
                    </button>
                  </div>

                  {/* File Dropzone & Picker */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={handleFileDrop}
                    className={`p-4 rounded-xl border border-dashed transition-colors flex flex-wrap items-center justify-between gap-3 ${
                      isDraggingFile
                        ? 'border-[#0D9488] bg-[#0D9488]/5 dark:bg-[#0D9488]/10'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {language === 'am'
                          ? 'ፋይል ይምረጡ ወይም ይጎትቱ (.pdf, .docx, .pptx, .txt, .md — እስከ 6 MB)'
                          : 'Drag & drop or choose a lecture file (.pdf, .docx, .pptx, .txt, .md — up to 6 MB)'}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {language === 'am'
                          ? 'PDF፣ Word (DOCX) እና ስላይድ (PPTX) ሰነዶች በገጽ እና በስላይድ ቁጥር ተከፋፍለው ለAI አስጠኚ ይዘጋጃሉ።'
                          : 'PDF, DOCX, and PPTX files are parsed with page/slide markers for exact RAG citations.'}
                      </div>
                    </div>
                    <label
                      htmlFor="material-file-input"
                      className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap ${
                        isExtracting ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {isExtracting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0D9488]" aria-hidden="true" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                      )}
                      <span>
                        {isExtracting
                          ? t.extractingDocument
                          : language === 'am'
                            ? 'ፋይል ምረጥ'
                            : 'Choose File'}
                      </span>
                      <input
                        id="material-file-input"
                        type="file"
                        accept=".pdf,.docx,.pptx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/markdown"
                        onChange={handleFileSelected}
                        disabled={isExtracting}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {extractStatus && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                      {extractStatus}
                    </div>
                  )}

                  {extractError && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                      {extractError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="material-title-input" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'የሰነዱ ርዕስ (እንግሊዝኛ)' : 'Material Title (English)'}
                      </label>
                      <input
                        id="material-title-input"
                        type="text"
                        value={matTitle}
                        onChange={(e) => setMatTitle(e.target.value)}
                        placeholder="Lecture 4: Graph Traversal & Dijkstra"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      {matErrors.title && <p className="text-xs text-red-600 mt-1">{matErrors.title}</p>}
                    </div>
                    <div>
                      <label htmlFor="material-title-am-input" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'ርዕስ በአማርኛ (አማራጭ)' : 'Title in Amharic (Optional)'}
                      </label>
                      <input
                        id="material-title-am-input"
                        type="text"
                        value={matTitleAm}
                        onChange={(e) => setMatTitleAm(e.target.value)}
                        placeholder="ምዕራፍ 4፡ የግራፍ አልጎሪዝም"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      {matErrors.titleAm && <p className="text-xs text-red-600 mt-1">{matErrors.titleAm}</p>}
                    </div>
                    <div>
                      <label htmlFor="material-type-select" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'የሰነድ ዓይነት' : 'Material Type'}
                      </label>
                      <select
                        id="material-type-select"
                        value={matType}
                        onChange={(e) => setMatType(e.target.value as LearningMaterial['type'])}
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      >
                        <option value="lecture_note">Lecture Note</option>
                        <option value="syllabus">Course Syllabus</option>
                        <option value="lab_guide">Lab Guide</option>
                        <option value="reading">Reference Reading</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="material-pages-input" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'የገጾች ብዛት' : 'Estimated Page Count'}
                      </label>
                      <input
                        id="material-pages-input"
                        type="number"
                        min={1}
                        max={500}
                        value={matPageCount}
                        onChange={(e) => setMatPageCount(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
                      />
                      {matErrors.pageCount && <p className="text-xs text-red-600 mt-1">{matErrors.pageCount}</p>}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="material-content-input" className="block text-xs font-medium">
                        {language === 'am' ? 'የትምህርት ይዘት / የተወሰደ ጽሑፍ' : 'Lecture Content / Extracted Study Text'}
                      </label>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {matContent.length.toLocaleString()} / {MATERIAL_MAX_CONTENT_LENGTH.toLocaleString()}
                      </span>
                    </div>
                    <textarea
                      id="material-content-input"
                      rows={5}
                      maxLength={MATERIAL_MAX_CONTENT_LENGTH}
                      value={matContent}
                      onChange={(e) => setMatContent(e.target.value)}
                      placeholder="Paste or review extracted lecture notes, formulas, definitions, and examples..."
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg leading-relaxed"
                    />
                    {matErrors.contentText && <p className="text-xs text-red-600 mt-1">{matErrors.contentText}</p>}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="submit"
                      disabled={isSavingMaterial || isExtracting}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
                    >
                      {isSavingMaterial && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      <span>{t.saveMaterialAction}</span>
                    </button>
                  </div>
                </form>
              )}

              {courseMaterials.length === 0 ? (
                <div className="p-8 text-center border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
                  {language === 'am'
                    ? 'ለዚህ ኮርስ እስካሁን ምንም የትምህርት ሰነድ አልተጫነም።'
                    : 'No lecture materials uploaded for this course yet.'}
                </div>
              ) : (
                courseMaterials.map((mat) => {
                  const canDeleteThis =
                    canManageMaterials &&
                    Boolean(onDeleteMaterial) &&
                    (canDeleteAllMaterials || mat.authorUid === currentUserUid);
                  return (
                    <div
                      key={mat.id}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#0D9488]">
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{mat.type.replace('_', ' ')}</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums">
                            {mat.pageCount} {mat.pageCount === 1 ? 'page' : 'pages'}
                          </span>
                          {canDeleteThis && onDeleteMaterial && (
                            <button
                              type="button"
                              disabled={deletingMaterialId === mat.id}
                              onClick={() => handleDeleteMaterialClick(mat.id)}
                              aria-label={`Delete ${mat.title}`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {language === 'am' && mat.titleAm ? mat.titleAm : mat.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed whitespace-pre-wrap">
                        {mat.contentText}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'exam' && (
            <div className="space-y-6">
              {!timedExamActive && !canUseAiEndpoints && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {!isAuthenticated
                        ? language === 'am'
                          ? 'የልምምድ ፈተና ለማዘጋጀት በGoogle ይግቡ።'
                          : 'Sign in with Google to generate verified practice examinations.'
                        : language === 'am'
                          ? 'ፈተና ለመሥራት በመጀመሪያ በዚህ ኮርስ ይመዝገቡ።'
                          : 'Enroll in this course to generate grounded practice exams.'}
                    </span>
                  </div>
                  {!isAuthenticated && onSignIn ? (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="px-3 py-1.5 font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {language === 'am' ? 'በGoogle ይግቡ' : 'Sign in with Google'}
                    </button>
                  ) : !isEnrolled ? (
                    <button
                      type="button"
                      onClick={() => onEnroll(course)}
                      className="px-3 py-1.5 font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t.enrollAction}
                    </button>
                  ) : null}
                </div>
              )}

              {!timedExamActive && (
              <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label htmlFor="exam-topic-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Topic Focus
                    </label>
                    <input
                      id="exam-topic-input"
                      type="text"
                      value={examTopic}
                      onChange={(e) => setExamTopic(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label htmlFor="exam-diff-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Difficulty
                    </label>
                    <select
                      id="exam-diff-select"
                      value={examDifficulty}
                      onChange={(e) => setExamDifficulty(e.target.value as typeof examDifficulty)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="introductory">Introductory</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3 flex items-end">
                    <button
                      type="button"
                      onClick={handleGenerateExam}
                      disabled={examLoading || !canUseAiEndpoints}
                      className="w-full px-4 py-2 text-sm font-medium bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {examLoading ? 'Generating...' : t.generateExam}
                    </button>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeShortAnswer}
                    onChange={(e) => setIncludeShortAnswer(e.target.checked)}
                    className="rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                  />
                  <span>{t.includeShortAnswerLabel}</span>
                </label>
              </div>
              )}

              {pendingOfflineAttempts.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                    <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {language === 'am'
                        ? `${pendingOfflineAttempts.length} ከመስመር ውጭ የተሠራ ፈተና ለማመሳሰል በመጠባበቅ ላይ ነው።`
                        : `${pendingOfflineAttempts.length} offline exam attempt${pendingOfflineAttempts.length > 1 ? 's' : ''} queued for cloud mastery sync.`}
                    </span>
                  </div>
                  {isOnline && isAuthenticated && (
                    <button
                      type="button"
                      disabled={syncingOfflineAttempts}
                      onClick={() => void syncPendingOfflineAttempts()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${syncingOfflineAttempts ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{t.syncPendingExamsAction}</span>
                    </button>
                  )}
                </div>
              )}

              {examError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                  <span>{examError}</span>
                  <button
                    type="button"
                    disabled={examLoading}
                    onClick={handleGenerateExam}
                    className="px-2.5 py-1 rounded-md bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {language === 'am' ? 'እንደገና ሞክር' : 'Retry'}
                  </button>
                </div>
              )}

              {examPersistMessage && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                  {examPersistMessage}
                </div>
              )}

              {!timedExamActive && visibleCourseExams.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <BookmarkCheck className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                      <span>
                        {canManageMaterials
                          ? language === 'am'
                            ? 'የኮርስ ፈተናዎች እና ማጽደቂያ'
                            : 'Course Examinations & Approval Queue'
                          : language === 'am'
                            ? 'የታተሙ የኮርስ ፈተናዎች'
                            : 'Published Course Examinations'}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-slate-400">
                      {visibleCourseExams.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleCourseExams.map((exam) => {
                      const isActive = activeExamId === exam.id;
                      const statusTone =
                        exam.status === 'published'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : exam.status === 'approved'
                            ? 'text-[#0F2D52] dark:text-[#2dd4bf]'
                            : 'text-[#CA8A04]';
                      return (
                        <div key={exam.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{exam.title}</div>
                            <div className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                              {exam.difficulty} · {exam.questions.length} questions ·{' '}
                              <span className={`font-semibold uppercase ${statusTone}`}>{exam.status}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {canManageMaterials && exam.status === 'draft' && (
                              <button
                                type="button"
                                disabled={updatingExamId === exam.id}
                                onClick={() => handleTransitionSavedExam(exam, 'approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-md cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>{t.approveDraftAction}</span>
                              </button>
                            )}
                            {canManageMaterials && exam.status === 'approved' && (
                              <button
                                type="button"
                                disabled={updatingExamId === exam.id}
                                onClick={() => handleTransitionSavedExam(exam, 'published')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-md cursor-pointer"
                              >
                                <FileCheck2 className="w-3 h-3" aria-hidden="true" />
                                <span>{t.publishExamAction}</span>
                              </button>
                            )}
                            {canManageMaterials && exam.status !== 'draft' && (
                              <button
                                type="button"
                                disabled={updatingExamId === exam.id}
                                onClick={() => handleTransitionSavedExam(exam, 'draft')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-md cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                <span>{t.returnDraftAction}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setActiveExamId(exam.id);
                                setExamTitle(exam.title);
                                setQuestions(exam.questions);
                                setSelectedAnswers({});
                                setShowExamResults(false);
                                setEditingActiveExam(false);
                                setTimedExamActive(false);
                                setExamGrounding(null);
                              }}
                              className={`px-2.5 py-1 font-medium rounded-md cursor-pointer ${
                                isActive
                                  ? 'bg-[#0F2D52] text-white'
                                  : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900'
                              }`}
                            >
                              {language === 'am' ? 'ክፈት' : 'Open'}
                            </button>
                            {canManageMaterials && onDeleteExamination && (
                              <button
                                type="button"
                                disabled={updatingExamId === exam.id}
                                onClick={() => handleDeleteSavedExam(exam)}
                                aria-label={`Delete ${exam.title}`}
                                className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {!timedExamActive && examGrounding && examGrounding.passages.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {t.groundedEvidenceHeading}
                    </span>
                    <span className="text-[#0D9488] font-medium">
                      {examGrounding.retrievalMode === 'semantic-hybrid'
                        ? 'Semantic + Lexical Hybrid (gemini-embedding-2)'
                        : 'Bilingual Lexical Match'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {examGrounding.passages.slice(0, 2).map((p) => (
                      <div
                        key={p.chunkId}
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                      >
                        <div className="font-medium text-slate-900 dark:text-white truncate">
                          {p.title} · p.{p.pageNumber}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                          {p.excerpt}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {questions.length === 0 ? (
                <div className="p-10 text-center border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
                  <BookOpen className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                  Select a saved examination above or click "{t.generateExam}" to create grounded practice questions.
                </div>
              ) : (
                <div className="space-y-4">
                  {!timedExamActive && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-lg font-semibold">{examTitle}</h3>
                        {activeSavedExam && (
                          <div className="text-xs text-slate-500 font-mono-tabular">
                            {activeSavedExam.difficulty} · {activeSavedExam.status.toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                      {!editingActiveExam && !timedExamActive && (
                        <>
                          <select
                            aria-label="Timed exam duration"
                            value={timedDurationMinutes}
                            onChange={(e) => setTimedDurationMinutes(Number(e.target.value))}
                            className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono-tabular"
                          >
                            <option value={0}>
                              {language === 'am' ? 'ራስ-ሰር ሰዓት' : 'Auto Timer'}
                            </option>
                            <option value={5}>5 min</option>
                            <option value={15}>15 min</option>
                            <option value={30}>30 min</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setTimedExamActive(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.startTimedExam}</span>
                          </button>
                        </>
                      )}
                      {canManageMaterials && !timedExamActive && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              editingActiveExam ? setEditingActiveExam(false) : openModalQuestionEditor()
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {editingActiveExam
                                ? language === 'am'
                                  ? 'ዝጋ'
                                  : 'Cancel Edit'
                                : t.editQuestionsAction}
                            </span>
                          </button>
                          {!activeSavedExam && onCreateExamination && (
                            <>
                              <button
                                type="button"
                                disabled={savingExam}
                                onClick={() => handleSaveGeneratedExam('draft')}
                                className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
                              >
                                {language === 'am' ? 'እንደ ረቂቅ አስቀምጥ' : 'Save Draft'}
                              </button>
                              <button
                                type="button"
                                disabled={savingExam}
                                onClick={() => handleSaveGeneratedExam('approved')}
                                className="px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer"
                              >
                                {language === 'am' ? 'አስቀምጥና አጽድቅ' : 'Save & Approve'}
                              </button>
                              <button
                                type="button"
                                disabled={savingExam}
                                onClick={() => handleSaveGeneratedExam('published')}
                                className="px-3 py-1.5 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer"
                              >
                                {language === 'am' ? 'አስቀምጥና አሳትም' : 'Save & Publish'}
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {showExamResults && !timedExamActive && (
                        <span className="text-sm font-semibold text-[#0D9488] tabular-nums">
                          Score: {examScore} / {questions.length}
                        </span>
                      )}
                    </div>
                    </div>
                  )}

                  {timedExamActive ? (
                    <TimedExamRunner
                      courseId={course.id}
                      universityId={course.universityId}
                      examId={activeExamId || `practice_${course.id}_${questions.length}`}
                      examTitle={examTitle || `${course.code} Practice Assessment`}
                      questions={questions}
                      durationMinutes={timedDurationMinutes > 0 ? timedDurationMinutes : undefined}
                      uid={checkpointOwnerUid}
                      language={language}
                      canUseAiEndpoints={canUseAiEndpoints}
                      isOnline={isOnline}
                      onExit={() => setTimedExamActive(false)}
                      onExamGraded={handleTimedExamGraded}
                    />
                  ) : editingActiveExam && canManageMaterials ? (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-4">
                      <div>
                        <label htmlFor="modal-edit-exam-title" className="block text-xs font-medium mb-1">
                          {language === 'am' ? 'የፈተና ርዕስ' : 'Examination Title'}
                        </label>
                        <input
                          id="modal-edit-exam-title"
                          type="text"
                          value={editDraftTitle}
                          onChange={(e) => setEditDraftTitle(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                        />
                      </div>

                      {editDraftQuestions.map((q, qIdx) => {
                        const isShortEdit = normalizeQuestionType(q.type, q.options) === 'short_answer';
                        return (
                        <div
                          key={q.id}
                          className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                        >
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Question {qIdx + 1} {isShortEdit ? '· Short Answer' : ''}
                          </div>
                          <input
                            type="text"
                            aria-label={`Edit question ${qIdx + 1} prompt`}
                            value={q.prompt}
                            onChange={(e) =>
                              setEditDraftQuestions((prev) =>
                                prev.map((item, idx) =>
                                  idx === qIdx ? { ...item, prompt: e.target.value } : item,
                                ),
                              )
                            }
                            className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                          />
                          {!isShortEdit && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, optIdx) => (
                                <input
                                  key={optIdx}
                                  type="text"
                                  aria-label={`Question ${qIdx + 1} option ${optIdx + 1}`}
                                  value={opt}
                                  onChange={(e) =>
                                    setEditDraftQuestions((prev) =>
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
                                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                                />
                              ))}
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {isShortEdit ? (
                              <input
                                type="text"
                                aria-label={`Question ${qIdx + 1} model rubric answer`}
                                value={q.correctAnswer}
                                onChange={(e) =>
                                  setEditDraftQuestions((prev) =>
                                    prev.map((item, idx) =>
                                      idx === qIdx ? { ...item, correctAnswer: e.target.value } : item,
                                    ),
                                  )
                                }
                                placeholder="Model rubric answer..."
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                              />
                            ) : (
                              <select
                                aria-label={`Question ${qIdx + 1} correct answer`}
                                value={q.correctAnswer}
                                onChange={(e) =>
                                  setEditDraftQuestions((prev) =>
                                    prev.map((item, idx) =>
                                      idx === qIdx ? { ...item, correctAnswer: e.target.value } : item,
                                    ),
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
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
                            )}
                            <input
                              type="text"
                              aria-label={`Question ${qIdx + 1} explanation`}
                              value={q.explanation}
                              onChange={(e) =>
                                setEditDraftQuestions((prev) =>
                                  prev.map((item, idx) =>
                                    idx === qIdx ? { ...item, explanation: e.target.value } : item,
                                  ),
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                            />
                          </div>
                        </div>
                        );
                      })}

                      {editDraftError && <p className="text-xs text-red-600">{editDraftError}</p>}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingActiveExam(false)}
                          className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                        >
                          {language === 'am' ? 'ተወው' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveModalExamEdits}
                          className="px-4 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg cursor-pointer"
                        >
                          {t.saveExamEditsAction}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {questions.map((q, idx) => {
                        const qType = normalizeQuestionType(q.type, q.options);
                        return (
                        <div
                          key={q.id}
                          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                        >
                          <p className="text-sm font-medium mb-3">
                            <span className="font-mono-tabular text-slate-500 mr-2">{idx + 1}.</span>
                            {q.prompt}
                          </p>
                          {qType === 'short_answer' ? (
                            <div className="space-y-2">
                              <textarea
                                rows={2}
                                value={selectedAnswers[q.id] ?? ''}
                                onChange={(e) =>
                                  setSelectedAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                placeholder={
                                  language === 'am'
                                    ? 'አጭር መልስዎን እዚህ ይጻፉ (ወይም በሰዓት የሚለካ ፈተና ይጠቀሙ)...'
                                    : 'Write short response here (or click Start Timed Exam for AI rubric grading)...'
                                }
                                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                              />
                              {showExamResults && (
                                <div className="text-xs text-emerald-700 dark:text-emerald-300">
                                  Model Rubric: {q.correctAnswer}
                                </div>
                              )}
                            </div>
                          ) : (
                          <div className="space-y-2">
                            {q.options.map((opt) => {
                              const selected = selectedAnswers[q.id] === opt;
                              const isCorrect = q.correctAnswer === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                  }
                                  className={`w-full text-left px-3.5 py-2 text-sm rounded-lg border transition-colors cursor-pointer ${
                                    showExamResults
                                      ? isCorrect
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-900 dark:text-emerald-200'
                                        : selected
                                          ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-900 dark:text-red-200'
                                          : 'border-slate-200 dark:border-slate-800'
                                      : selected
                                        ? 'bg-slate-100 dark:bg-slate-800 border-[#0F2D52] dark:border-[#0D9488]'
                                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          )}
                          {showExamResults && (
                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
                              <span>{q.explanation}</span>
                            </div>
                          )}
                        </div>
                        );
                      })}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleCheckExamAnswers}
                          className="px-5 py-2.5 text-sm font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer"
                        >
                          Check Answers
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'assignments' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {language === 'am' ? 'የኮርስ የቤት ሥራዎች እና ምዘና' : 'Course Assignments & Rubric Grading'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {canManageMaterials
                      ? language === 'am'
                        ? 'የቤት ሥራ ይፍጠሩ እና የተማሪዎችን መልስ በነጥብና አስተያየት ይመዝኑ።'
                        : 'Publish coursework and evaluate student submissions with scores and feedback.'
                      : language === 'am'
                        ? 'የተሰጡ የቤት ሥራዎችን ይመልከቱ፣ መልስዎን ይላኩ እና የመምህሩን ግምገማ ይከታተሉ።'
                        : 'Review published coursework, submit your work, and inspect graded feedback.'}
                  </p>
                </div>
                {canManageMaterials && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const rows = buildCourseGradebookRows({
                          courses: [course],
                          universities: university ? [university] : [],
                          assignments: courseAssignments,
                          submissions,
                          courseIdFilter: course.id,
                        });
                        downloadTextFile(
                          `${makeSafeFileSlug(course.code)}-grades-report.csv`,
                          buildGradesCsvReport(rows),
                          'text/csv;charset=utf-8',
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.exportGradesCsv}</span>
                    </button>
                    {onCreateAssignment && (
                      <button
                        type="button"
                        onClick={() => setShowCreateAssignment((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t.createAssignmentAction}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {canManageMaterials && onCreateAssignment && showCreateAssignment && (
                <form
                  onSubmit={handleCreateAssignmentSubmit}
                  className="p-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0F2D52] dark:text-slate-200">
                      {t.createAssignmentAction}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCreateAssignment(false)}
                      className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {language === 'am' ? 'ዝጋ' : 'Close'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="assign-title-input" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'ርዕስ (እንግሊዝኛ)' : 'Assignment Title (English)'}
                      </label>
                      <input
                        id="assign-title-input"
                        type="text"
                        value={assignTitle}
                        onChange={(e) => setAssignTitle(e.target.value)}
                        placeholder="Lab 02: Dynamic Programming Trace"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      {assignErrors.title && <p className="text-xs text-red-600 mt-1">{assignErrors.title}</p>}
                    </div>
                    <div>
                      <label htmlFor="assign-title-am-input" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'ርዕስ በአማርኛ (አማራጭ)' : 'Title in Amharic (Optional)'}
                      </label>
                      <input
                        id="assign-title-am-input"
                        type="text"
                        value={assignTitleAm}
                        onChange={(e) => setAssignTitleAm(e.target.value)}
                        placeholder="ላብ 02፡ ተለዋዋጭ ፕሮግራሚንግ"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="assign-due-input" className="block text-xs font-medium mb-1">
                          {language === 'am' ? 'የማስረከቢያ ቀን' : 'Due Date'}
                        </label>
                        <input
                          id="assign-due-input"
                          type="date"
                          value={assignDueDate}
                          onChange={(e) => setAssignDueDate(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                        />
                        {assignErrors.dueDateIso && (
                          <p className="text-xs text-red-600 mt-1">{assignErrors.dueDateIso}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="assign-points-input" className="block text-xs font-medium mb-1">
                          {language === 'am' ? 'ጠቅላላ ነጥብ' : 'Max Points'}
                        </label>
                        <input
                          id="assign-points-input"
                          type="number"
                          min={1}
                          max={1000}
                          value={assignMaxPoints}
                          onChange={(e) => setAssignMaxPoints(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
                        />
                        {assignErrors.maxPoints && (
                          <p className="text-xs text-red-600 mt-1">{assignErrors.maxPoints}</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <label htmlFor="assign-status-select" className="block text-xs font-medium mb-1">
                        {language === 'am' ? 'ሁኔታ' : 'Publication Status'}
                      </label>
                      <select
                        id="assign-status-select"
                        value={assignStatus}
                        onChange={(e) => setAssignStatus(e.target.value as Assignment['status'])}
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                      >
                        <option value="published">Published (Visible to Enrolled Students)</option>
                        <option value="draft">Draft (Instructor Only)</option>
                        <option value="closed">Closed (No New Submissions)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="assign-instructions-input" className="block text-xs font-medium mb-1">
                      {language === 'am' ? 'መመሪያ እና የምዘና መስፈርት' : 'Instructions & Rubric Prompt'}
                    </label>
                    <textarea
                      id="assign-instructions-input"
                      rows={3}
                      value={assignInstructions}
                      onChange={(e) => setAssignInstructions(e.target.value)}
                      placeholder="Describe deliverables, problem statements, and grading criteria..."
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    {assignErrors.instructions && (
                      <p className="text-xs text-red-600 mt-1">{assignErrors.instructions}</p>
                    )}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isCreatingAssign}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
                    >
                      {isCreatingAssign && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      <span>{t.createAssignmentAction}</span>
                    </button>
                  </div>
                </form>
              )}

              {courseAssignments.length === 0 ? (
                <div className="p-8 text-center border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-500">
                  {language === 'am'
                    ? 'ለዚህ ኮርስ እስካሁን የተለቀቀ የቤት ሥራ የለም።'
                    : 'No coursework assignments published for this course yet.'}
                </div>
              ) : (
                <div className="space-y-4">
                  {courseAssignments.map((assign) => {
                    const assignSubs = submissions.filter((s) => s.assignmentId === assign.id);
                    const mySub = assignSubs.find((s) => s.studentUid === effectiveStudentUid);
                    const draftText = submissionDrafts[assign.id] ?? mySub?.content ?? '';

                    return (
                      <div
                        key={assign.id}
                        className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                              <span className="inline-flex items-center gap-1 font-medium text-[#0D9488]">
                                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Due {assign.dueDateIso}</span>
                              </span>
                              <span>·</span>
                              <span className="font-mono-tabular font-semibold">{assign.maxPoints} pts</span>
                              <span>·</span>
                              <span className="capitalize">{assign.status}</span>
                            </div>
                            <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                              {language === 'am' && assign.titleAm ? assign.titleAm : assign.title}
                            </h4>
                          </div>

                          {mySub && (
                            <div className="text-xs font-medium px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums">
                              {mySub.status === 'graded'
                                ? `${language === 'am' ? 'ውጤት' : 'Graded'}: ${mySub.score ?? 0} / ${assign.maxPoints}`
                                : language === 'am'
                                  ? 'ተልኳል (በመጠባበቅ ላይ)'
                                  : 'Submitted · Pending Grade'}
                            </div>
                          )}
                        </div>

                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {assign.instructions}
                        </p>

                        {/* Student Submission & Feedback Panel */}
                        {!canManageMaterials && (
                          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                            {mySub?.status === 'graded' ? (
                              <div className="p-4 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                                <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                                  <span className="inline-flex items-center gap-1.5">
                                    <Award className="w-4 h-4" aria-hidden="true" />
                                    <span>
                                      {language === 'am' ? 'የመምህሩ ምዘና' : 'Instructor Evaluation'}
                                    </span>
                                  </span>
                                  <span className="font-mono-tabular">
                                    {mySub.score ?? 0} / {assign.maxPoints}
                                  </span>
                                </div>
                                {mySub.feedback && (
                                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {mySub.feedback}
                                  </p>
                                )}
                                <div className="text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/60">
                                  <span className="font-medium">Submitted answer:</span> {mySub.content}
                                </div>
                              </div>
                            ) : !isEnrolled ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-3 rounded-lg">
                                <span>
                                  {language === 'am'
                                    ? 'መልስ ለመላክ በመጀመሪያ በዚህ ኮርስ ይመዝገቡ።'
                                    : 'Enroll in this course to submit coursework responses.'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onEnroll(course)}
                                  className="px-3 py-1.5 bg-[#0D9488] hover:bg-[#0f766e] text-white font-medium rounded-lg cursor-pointer"
                                >
                                  {t.enrollAction}
                                </button>
                              </div>
                            ) : assign.status === 'published' && onSubmitAssignment ? (
                              <form
                                onSubmit={(e) => handleStudentSubmissionSubmit(e, assign, mySub?.content)}
                                className="space-y-2"
                              >
                                <label
                                  htmlFor={`sub-input-${assign.id}`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                                >
                                  {language === 'am' ? 'የእርስዎ መልስ / መፍትሔ' : 'Your Coursework Response'}
                                </label>
                                <textarea
                                  id={`sub-input-${assign.id}`}
                                  rows={3}
                                  value={draftText}
                                  onChange={(e) =>
                                    setSubmissionDrafts((prev) => ({ ...prev, [assign.id]: e.target.value }))
                                  }
                                  placeholder={
                                    language === 'am'
                                      ? 'መልስዎን፣ ስሌትዎን ወይም የፕሮጀክት ማጠቃለያዎን እዚህ ይጻፉ...'
                                      : 'Write your solution, analysis, or lab summary...'
                                  }
                                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                                />
                                {submissionErrors[assign.id] && (
                                  <p className="text-xs text-red-600">{submissionErrors[assign.id]}</p>
                                )}
                                <div className="flex justify-end">
                                  <button
                                    type="submit"
                                    disabled={submittingAssignId === assign.id}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
                                  >
                                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{mySub ? t.resubmitWorkAction : t.submitWorkAction}</span>
                                  </button>
                                </div>
                              </form>
                            ) : null}
                          </div>
                        )}

                        {/* Teacher / Admin Grading Roster */}
                        {canManageMaterials && (
                          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                              {language === 'am'
                                ? `የተማሪዎች መልስ (${assignSubs.length})`
                                : `Student Submissions (${assignSubs.length})`}
                            </div>
                            {assignSubs.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                {language === 'am'
                                  ? 'እስካሁን የተላከ መልስ የለም።'
                                  : 'No student submissions recorded for this assignment yet.'}
                              </p>
                            ) : (
                              <div className="space-y-3">
                                {assignSubs.map((sub) => {
                                  const scoreVal =
                                    gradeScores[sub.id] ??
                                    (typeof sub.score === 'number' ? String(sub.score) : '');
                                  const fbVal = gradeFeedbacks[sub.id] ?? sub.feedback ?? '';

                                  return (
                                    <form
                                      key={sub.id}
                                      onSubmit={(e) => handleTeacherGradeSubmit(e, sub, assign)}
                                      className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="font-semibold text-slate-900 dark:text-white">
                                          {sub.studentName}
                                        </span>
                                        <span
                                          className={`font-medium capitalize ${
                                            sub.status === 'graded'
                                              ? 'text-emerald-700 dark:text-emerald-300'
                                              : 'text-amber-700 dark:text-amber-300'
                                          }`}
                                        >
                                          {sub.status === 'graded'
                                            ? `Graded (${sub.score ?? 0}/${assign.maxPoints})`
                                            : 'Needs Grading'}
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                        {sub.content}
                                      </p>
                                      {onGradeSubmission && (
                                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                          <div className="sm:col-span-3">
                                            <label
                                              htmlFor={`grade-score-${sub.id}`}
                                              className="block text-[11px] font-medium text-slate-500 mb-1"
                                            >
                                              Score (0–{assign.maxPoints})
                                            </label>
                                            <input
                                              id={`grade-score-${sub.id}`}
                                              type="number"
                                              min={0}
                                              max={assign.maxPoints}
                                              value={scoreVal}
                                              onChange={(e) =>
                                                setGradeScores((prev) => ({
                                                  ...prev,
                                                  [sub.id]: e.target.value,
                                                }))
                                              }
                                              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md tabular-nums"
                                            />
                                          </div>
                                          <div className="sm:col-span-6">
                                            <label
                                              htmlFor={`grade-fb-${sub.id}`}
                                              className="block text-[11px] font-medium text-slate-500 mb-1"
                                            >
                                              Feedback
                                            </label>
                                            <input
                                              id={`grade-fb-${sub.id}`}
                                              type="text"
                                              value={fbVal}
                                              onChange={(e) =>
                                                setGradeFeedbacks((prev) => ({
                                                  ...prev,
                                                  [sub.id]: e.target.value,
                                                }))
                                              }
                                              placeholder="Concise rubric feedback..."
                                              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                                            />
                                          </div>
                                          <div className="sm:col-span-3 flex items-end">
                                            <button
                                              type="submit"
                                              disabled={gradingSubId === sub.id}
                                              className="w-full px-3 py-1.5 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
                                            >
                                              {gradingSubId === sub.id ? 'Saving...' : t.saveGradeAction}
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                      {gradeErrors[sub.id] && (
                                        <p className="text-xs text-red-600">{gradeErrors[sub.id]}</p>
                                      )}
                                    </form>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

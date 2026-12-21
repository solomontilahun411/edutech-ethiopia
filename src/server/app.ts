import express from 'express';
import helmet from 'helmet';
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
} from '../types/academic';
import {
  checkStudentEnrollmentWithToken,
  createAssignmentWithToken,
  createEnrollmentWithToken,
  fetchAuthorizedCourseChunksWithToken,
  fetchAuthorizedCourseMaterialsWithToken,
  fetchCourseWithToken,
  fetchUserProfileMetaWithToken,
  getAssignmentWithToken,
  getSubmissionWithToken,
  gradeSubmissionWithToken,
  listAuditLogsWithToken,
  listCourseAssignmentsWithToken,
  listCoursesWithToken,
  listDepartmentsWithToken,
  listMyEnrollmentsWithToken,
  listUniversitiesWithToken,
  listUserNotificationsWithToken,
  markNotificationReadWithToken,
  submitAssignmentWithToken,
  verifyFirebaseIdToken,
} from './firestoreRest';
import {
  defaultEmbedTexts,
  defaultRunExamAi,
  defaultRunExamGradeAi,
  defaultRunPdfExtractAi,
  defaultRunTeacherAssistantAi,
  defaultRunTutorAi,
  type ExamAiInput,
  type ExamAiOutput,
  type ExamGradeAiInput,
  type ExamGradeAiOutput,
  type PdfExtractAiInput,
  type PdfExtractAiOutput,
  type TeacherAssistantAiInput,
  type TeacherAssistantAiOutput,
  type TutorAiInput,
  type TutorAiOutput,
} from './geminiService';
import { createAcademicRouter } from './routes/academicRoutes';
import { createAiRouter } from './routes/aiRoutes';
import { createCatalogRouter } from './routes/catalogRoutes';
import {
  createCorsMiddleware,
  createFirebaseAuthMiddleware,
  createSlidingWindowLimiter,
  type AuthenticatedCaller,
  type FetchUserMetaFn,
  type VerifyIdTokenFn,
} from './security';
import { AsyncTaskQueue } from './taskQueue';

export type {
  ExamAiInput,
  ExamAiOutput,
  ExamGradeAiInput,
  ExamGradeAiOutput,
  PdfExtractAiInput,
  PdfExtractAiOutput,
  TutorAiInput,
  TutorAiOutput,
};

export interface ApiAppDeps {
  verifyIdToken?: VerifyIdTokenFn;
  fetchUserMeta?: FetchUserMetaFn;
  fetchCourse?: (
    courseId: string,
    idToken: string,
  ) => Promise<Pick<Course, 'id' | 'universityId' | 'code' | 'title'> | null>;
  checkEnrollment?: (uid: string, courseId: string, idToken: string) => Promise<boolean>;
  fetchCourseMaterials?: (courseId: string, idToken: string) => Promise<LearningMaterial[]>;
  fetchCourseChunks?: (courseId: string, idToken: string) => Promise<MaterialChunk[]>;
  listUniversities?: (idToken: string) => Promise<University[]>;
  listDepartments?: (idToken: string, universityId?: string) => Promise<Department[]>;
  listCourses?: (
    idToken: string,
    filters?: { universityId?: string; departmentId?: string },
  ) => Promise<Course[]>;
  listMyEnrollments?: (uid: string, idToken: string) => Promise<Enrollment[]>;
  createEnrollment?: (
    caller: AuthenticatedCaller,
    course: Pick<Course, 'id' | 'universityId'>,
    studentName: string,
  ) => Promise<{ id: string } | { error: string; status: number }>;
  listCourseAssignments?: (courseId: string, caller: AuthenticatedCaller) => Promise<Assignment[]>;
  getAssignment?: (assignmentId: string, idToken: string) => Promise<Assignment | null>;
  createAssignment?: (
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
  ) => Promise<{ id: string } | { error: string; status: number }>;
  submitAssignment?: (
    caller: AuthenticatedCaller,
    assignment: Assignment,
    studentName: string,
    content: string,
  ) => Promise<{ id: string } | { error: string; status: number }>;
  getSubmission?: (submissionId: string, idToken: string) => Promise<Submission | null>;
  gradeSubmission?: (
    caller: AuthenticatedCaller,
    submissionId: string,
    score: number,
    feedback: string,
  ) => Promise<{ ok: boolean; status: number; errorMessage?: string }>;
  listNotifications?: (uid: string, idToken: string) => Promise<NotificationRecord[]>;
  markNotificationRead?: (
    notificationId: string,
    idToken: string,
  ) => Promise<{ ok: boolean; status: number; errorMessage?: string }>;
  listAuditLogs?: (idToken: string) => Promise<AuditLogEntry[]>;
  taskQueue?: AsyncTaskQueue;
  embedTexts?: (texts: string[]) => Promise<number[][]>;
  runTutorAi?: (input: TutorAiInput) => Promise<TutorAiOutput>;
  runExamAi?: (input: ExamAiInput) => Promise<ExamAiOutput>;
  runExamGradeAi?: (input: ExamGradeAiInput) => Promise<ExamGradeAiOutput>;
  runPdfExtractAi?: (input: PdfExtractAiInput) => Promise<PdfExtractAiOutput>;
  runTeacherAssistantAi?: (input: TeacherAssistantAiInput) => Promise<TeacherAssistantAiOutput>;
  rateLimitMaxRequests?: number;
  allowedOriginsEnv?: string;
}

export function createApiApp(deps: ApiAppDeps = {}): express.Express {
  const verifyIdToken = deps.verifyIdToken ?? verifyFirebaseIdToken;
  const fetchUserMeta = deps.fetchUserMeta ?? fetchUserProfileMetaWithToken;
  const fetchCourse = deps.fetchCourse ?? fetchCourseWithToken;
  const checkEnrollment = deps.checkEnrollment ?? checkStudentEnrollmentWithToken;
  const fetchCourseMaterials = deps.fetchCourseMaterials ?? fetchAuthorizedCourseMaterialsWithToken;
  const fetchCourseChunks =
    deps.fetchCourseChunks ?? (deps.fetchCourseMaterials ? async () => [] : fetchAuthorizedCourseChunksWithToken);
  const taskQueue = deps.taskQueue ?? new AsyncTaskQueue(500);

  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio preview iframe and Firebase Auth Google popups
  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use('/api', createCorsMiddleware(deps.allowedOriginsEnv));

  const jsonSmall = express.json({ limit: '1mb' });
  const jsonExtract = express.json({ limit: '10mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/materials/extract') {
      jsonExtract(req, res, next);
    } else {
      jsonSmall(req, res, next);
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Uploaded file is too large. Please choose a file smaller than 6 MB.' });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  const requireAuth = createFirebaseAuthMiddleware(verifyIdToken, fetchUserMeta);
  const aiRateLimit = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: deps.rateLimitMaxRequests ?? 30,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'edutech-ethiopia', timestamp: new Date().toISOString() });
  });

  app.use(
    '/api',
    createAiRouter({
      requireAuth,
      aiRateLimit,
      fetchCourse,
      checkEnrollment,
      fetchCourseMaterials,
      fetchCourseChunks,
      embedTexts: deps.embedTexts ?? defaultEmbedTexts,
      runTutorAi: deps.runTutorAi ?? defaultRunTutorAi,
      runExamAi: deps.runExamAi ?? defaultRunExamAi,
      runExamGradeAi: deps.runExamGradeAi ?? defaultRunExamGradeAi,
      runPdfExtractAi: deps.runPdfExtractAi ?? defaultRunPdfExtractAi,
      runTeacherAssistantAi: deps.runTeacherAssistantAi ?? defaultRunTeacherAssistantAi,
    }),
  );

  app.use(
    '/api/catalog',
    createCatalogRouter({
      requireAuth,
      listUniversities: deps.listUniversities ?? listUniversitiesWithToken,
      listDepartments: deps.listDepartments ?? listDepartmentsWithToken,
      listCourses: deps.listCourses ?? listCoursesWithToken,
      fetchCourse,
      listMyEnrollments: deps.listMyEnrollments ?? listMyEnrollmentsWithToken,
      createEnrollment: deps.createEnrollment ?? createEnrollmentWithToken,
    }),
  );

  app.use(
    '/api',
    createAcademicRouter({
      requireAuth,
      taskQueue,
      fetchCourse,
      checkEnrollment,
      fetchCourseMaterials,
      listCourseAssignments: deps.listCourseAssignments ?? listCourseAssignmentsWithToken,
      getAssignment: deps.getAssignment ?? getAssignmentWithToken,
      createAssignment: deps.createAssignment ?? createAssignmentWithToken,
      submitAssignment: deps.submitAssignment ?? submitAssignmentWithToken,
      getSubmission: deps.getSubmission ?? getSubmissionWithToken,
      gradeSubmission: deps.gradeSubmission ?? gradeSubmissionWithToken,
      listNotifications: deps.listNotifications ?? listUserNotificationsWithToken,
      markNotificationRead: deps.markNotificationRead ?? markNotificationReadWithToken,
      listAuditLogs: deps.listAuditLogs ?? listAuditLogsWithToken,
    }),
  );

  return app;
}

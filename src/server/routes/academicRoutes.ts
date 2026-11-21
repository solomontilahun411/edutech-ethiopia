import express from 'express';
import type {
  Assignment,
  AuditLogEntry,
  Course,
  LearningMaterial,
  NotificationRecord,
  Submission,
} from '../../types/academic';
import {
  evaluateCourseAuthorization,
  evaluateRolePermission,
  isValidResourceId,
  logSecurityEvent,
  requireRoles,
  sanitizePromptInput,
  type AuthenticatedCaller,
  type AuthenticatedRequest,
} from '../security';
import type { AsyncTaskQueue } from '../taskQueue';

export interface AcademicRoutesDeps {
  requireAuth: express.RequestHandler;
  taskQueue: AsyncTaskQueue;
  fetchCourse: (
    courseId: string,
    idToken: string,
  ) => Promise<Pick<Course, 'id' | 'universityId' | 'code' | 'title'> | null>;
  checkEnrollment: (uid: string, courseId: string, idToken: string) => Promise<boolean>;
  fetchCourseMaterials: (courseId: string, idToken: string) => Promise<LearningMaterial[]>;
  listCourseAssignments: (courseId: string, caller: AuthenticatedCaller) => Promise<Assignment[]>;
  getAssignment: (assignmentId: string, idToken: string) => Promise<Assignment | null>;
  createAssignment: (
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
  submitAssignment: (
    caller: AuthenticatedCaller,
    assignment: Assignment,
    studentName: string,
    content: string,
  ) => Promise<{ id: string } | { error: string; status: number }>;
  getSubmission: (submissionId: string, idToken: string) => Promise<Submission | null>;
  gradeSubmission: (
    caller: AuthenticatedCaller,
    submissionId: string,
    score: number,
    feedback: string,
  ) => Promise<{ ok: boolean; status: number; errorMessage?: string }>;
  listNotifications: (uid: string, idToken: string) => Promise<NotificationRecord[]>;
  markNotificationRead: (
    notificationId: string,
    idToken: string,
  ) => Promise<{ ok: boolean; status: number; errorMessage?: string }>;
  listAuditLogs: (idToken: string) => Promise<AuditLogEntry[]>;
}

export function createAcademicRouter(deps: AcademicRoutesDeps): express.Router {
  const router = express.Router();

  async function resolveCourseAccess(
    caller: AuthenticatedCaller,
    courseId: string,
    reqPath: string,
    ip: string | undefined,
  ): Promise<
    | { ok: true; course: Pick<Course, 'id' | 'universityId' | 'code' | 'title'> }
    | { ok: false; status: number; error: string }
  > {
    if (!isValidResourceId(courseId)) {
      return { ok: false, status: 400, error: 'A valid courseId is required.' };
    }
    const course = await deps.fetchCourse(courseId, caller.idToken);
    if (!course) {
      return { ok: false, status: 404, error: 'Requested course was not found.' };
    }
    const isEnrolled =
      caller.role === 'student'
        ? await deps.checkEnrollment(caller.uid, course.id, caller.idToken)
        : caller.role === 'teacher' || caller.role === 'admin'
          ? caller.universityId === course.universityId ||
            (await deps.checkEnrollment(caller.uid, course.id, caller.idToken))
          : true;

    const authz = evaluateCourseAuthorization(caller, course, isEnrolled);
    if (!authz.allowed) {
      logSecurityEvent({
        event: 'ACADEMIC_COURSE_ACCESS_DENIED',
        uid: caller.uid,
        role: caller.role,
        path: reqPath,
        ip,
        detail: `course=${course.id}`,
      });
      return { ok: false, status: authz.status, error: authz.reason || 'Access denied.' };
    }
    return { ok: true, course };
  }

  router.get('/courses/:courseId/materials', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const access = await resolveCourseAccess(caller, req.params.courseId, req.path, req.ip);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const materials = await deps.fetchCourseMaterials(access.course.id, caller.idToken);
      res.json({ materials, count: materials.length });
    } catch {
      res.status(500).json({ error: 'Unable to load course materials.' });
    }
  });

  router.get('/courses/:courseId/assignments', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const access = await resolveCourseAccess(caller, req.params.courseId, req.path, req.ip);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
      const assignments = await deps.listCourseAssignments(access.course.id, caller);
      res.json({ assignments, count: assignments.length });
    } catch {
      res.status(500).json({ error: 'Unable to load course assignments.' });
    }
  });

  router.post(
    '/courses/:courseId/assignments',
    deps.requireAuth,
    requireRoles(['teacher', 'admin', 'super_admin']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const courseId = sanitizePromptInput(req.params.courseId, 128);
        if (!isValidResourceId(courseId)) {
          res.status(400).json({ error: 'A valid courseId is required.' });
          return;
        }
        const course = await deps.fetchCourse(courseId, caller.idToken);
        if (!course) {
          res.status(404).json({ error: 'Target course was not found.' });
          return;
        }
        const perm = evaluateRolePermission(caller, ['teacher', 'admin', 'super_admin'], course.universityId);
        if (!perm.allowed) {
          res.status(perm.status).json({ error: perm.reason });
          return;
        }

        const title = sanitizePromptInput(req.body?.title, 180);
        const titleAm = sanitizePromptInput(req.body?.titleAm, 180);
        const instructions = sanitizePromptInput(req.body?.instructions, 5000);
        const dueDateIso = sanitizePromptInput(req.body?.dueDateIso, 40);
        const rawPoints = Number(req.body?.maxPoints);
        const maxPoints = Number.isFinite(rawPoints) ? Math.round(rawPoints) : 100;
        const rawStatus = sanitizePromptInput(req.body?.status, 20) || 'published';
        const status: Assignment['status'] =
          rawStatus === 'draft' || rawStatus === 'closed' || rawStatus === 'published' ? rawStatus : 'published';

        if (title.length < 2 || instructions.length < 2 || dueDateIso.length < 8) {
          res.status(400).json({
            error: 'Assignment title, instructions, and dueDateIso are required.',
          });
          return;
        }
        if (maxPoints < 1 || maxPoints > 1000) {
          res.status(400).json({ error: 'maxPoints must be between 1 and 1000.' });
          return;
        }

        const created = await deps.createAssignment(caller, course, {
          title,
          ...(titleAm ? { titleAm } : {}),
          instructions,
          dueDateIso,
          maxPoints,
          status,
        });
        if ('error' in created) {
          res.status(created.status >= 400 ? created.status : 400).json({ error: created.error });
          return;
        }

        res.status(201).json({ id: created.id, courseId: course.id, universityId: course.universityId, status });
      } catch {
        res.status(500).json({ error: 'Unable to create assignment.' });
      }
    },
  );

  router.post(
    '/assignments/:assignmentId/submissions',
    deps.requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const assignmentId = sanitizePromptInput(req.params.assignmentId, 128);
        if (!isValidResourceId(assignmentId)) {
          res.status(400).json({ error: 'A valid assignmentId is required.' });
          return;
        }

        const assignment = await deps.getAssignment(assignmentId, caller.idToken);
        if (!assignment) {
          res.status(404).json({ error: 'Assignment was not found.' });
          return;
        }
        if (assignment.status !== 'published') {
          res.status(403).json({ error: 'Submissions are only accepted for published assignments.' });
          return;
        }

        const isEnrolled = await deps.checkEnrollment(caller.uid, assignment.courseId, caller.idToken);
        if (!isEnrolled) {
          res.status(403).json({ error: 'You must be enrolled in the course to submit coursework.' });
          return;
        }

        const content = sanitizePromptInput(req.body?.content, 10000);
        if (!content) {
          res.status(400).json({ error: 'Submission content cannot be empty.' });
          return;
        }
        const studentName = sanitizePromptInput(req.body?.studentName, 120) || caller.email.split('@')[0];

        const result = await deps.submitAssignment(caller, assignment, studentName, content);
        if ('error' in result) {
          res.status(result.status >= 400 ? result.status : 400).json({ error: result.error });
          return;
        }
        res.status(201).json({ id: result.id, assignmentId: assignment.id, status: 'submitted' });
      } catch {
        res.status(500).json({ error: 'Unable to submit assignment work.' });
      }
    },
  );

  router.patch(
    '/submissions/:submissionId/grade',
    deps.requireAuth,
    requireRoles(['teacher', 'admin', 'super_admin']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const submissionId = sanitizePromptInput(req.params.submissionId, 128);
        if (!isValidResourceId(submissionId)) {
          res.status(400).json({ error: 'A valid submissionId is required.' });
          return;
        }

        const submission = await deps.getSubmission(submissionId, caller.idToken);
        if (!submission) {
          res.status(404).json({ error: 'Submission was not found.' });
          return;
        }

        const perm = evaluateRolePermission(caller, ['teacher', 'admin', 'super_admin'], submission.universityId);
        if (!perm.allowed) {
          res.status(perm.status).json({ error: perm.reason });
          return;
        }

        const rawScore = Number(req.body?.score);
        if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 1000) {
          res.status(400).json({ error: 'Score must be an integer between 0 and 1000.' });
          return;
        }
        const score = Math.round(rawScore);
        const feedback = sanitizePromptInput(req.body?.feedback, 2000);

        const updated = await deps.gradeSubmission(caller, submissionId, score, feedback);
        if (!updated.ok) {
          res.status(updated.status >= 400 ? updated.status : 400).json({
            error: updated.errorMessage || 'Unable to grade submission.',
          });
          return;
        }

        res.json({ id: submissionId, score, feedback, gradedByUid: caller.uid, status: 'graded' });
      } catch {
        res.status(500).json({ error: 'Unable to grade submission.' });
      }
    },
  );

  router.get('/notifications/me', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const notifications = await deps.listNotifications(caller.uid, caller.idToken);
      res.json({ notifications, count: notifications.length });
    } catch {
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  router.patch(
    '/notifications/:notificationId/read',
    deps.requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const notificationId = sanitizePromptInput(req.params.notificationId, 128);
        if (!isValidResourceId(notificationId)) {
          res.status(400).json({ error: 'Invalid notificationId.' });
          return;
        }
        const result = await deps.markNotificationRead(notificationId, caller.idToken);
        if (!result.ok) {
          res.status(result.status >= 400 ? result.status : 400).json({
            error: result.errorMessage || 'Unable to update notification.',
          });
          return;
        }
        res.json({ id: notificationId, isRead: true });
      } catch {
        res.status(500).json({ error: 'Unable to update notification.' });
      }
    },
  );

  router.get(
    '/audit-logs',
    deps.requireAuth,
    requireRoles(['super_admin']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const auditLogs = await deps.listAuditLogs(req.caller!.idToken);
        res.json({ auditLogs, count: auditLogs.length });
      } catch {
        res.status(500).json({ error: 'Unable to fetch audit logs.' });
      }
    },
  );

  router.get('/tasks/:taskId', deps.requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    const taskId = sanitizePromptInput(req.params.taskId, 128);
    if (!isValidResourceId(taskId)) {
      res.status(400).json({ error: 'Invalid taskId.' });
      return;
    }
    const task = deps.taskQueue.getTask(taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    if (!deps.taskQueue.canReadTask(task, caller)) {
      res.status(403).json({ error: 'You are not authorized to view this background task.' });
      return;
    }
    res.json(task);
  });

  return router;
}

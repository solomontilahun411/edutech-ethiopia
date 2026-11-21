import express from 'express';
import type { Course, Department, Enrollment, University } from '../../types/academic';
import {
  isValidResourceId,
  sanitizePromptInput,
  type AuthenticatedCaller,
  type AuthenticatedRequest,
} from '../security';

export interface CatalogRoutesDeps {
  requireAuth: express.RequestHandler;
  listUniversities: (idToken: string) => Promise<University[]>;
  listDepartments: (idToken: string, universityId?: string) => Promise<Department[]>;
  listCourses: (
    idToken: string,
    filters?: { universityId?: string; departmentId?: string },
  ) => Promise<Course[]>;
  fetchCourse: (
    courseId: string,
    idToken: string,
  ) => Promise<Pick<Course, 'id' | 'universityId' | 'code' | 'title'> | null>;
  listMyEnrollments: (uid: string, idToken: string) => Promise<Enrollment[]>;
  createEnrollment: (
    caller: AuthenticatedCaller,
    course: Pick<Course, 'id' | 'universityId'>,
    studentName: string,
  ) => Promise<{ id: string } | { error: string; status: number }>;
}

export function createCatalogRouter(deps: CatalogRoutesDeps): express.Router {
  const router = express.Router();

  router.get('/universities', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const universities = await deps.listUniversities(req.caller!.idToken);
      res.json({ universities, count: universities.length });
    } catch {
      res.status(500).json({ error: 'Unable to load universities catalog.' });
    }
  });

  router.get('/departments', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const universityIdRaw =
        typeof req.query.universityId === 'string' ? sanitizePromptInput(req.query.universityId, 128) : '';
      if (universityIdRaw && !isValidResourceId(universityIdRaw)) {
        res.status(400).json({ error: 'Invalid universityId filter.' });
        return;
      }
      const departments = await deps.listDepartments(req.caller!.idToken, universityIdRaw || undefined);
      res.json({ departments, count: departments.length });
    } catch {
      res.status(500).json({ error: 'Unable to load departments catalog.' });
    }
  });

  router.get('/courses', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const universityId =
        typeof req.query.universityId === 'string' ? sanitizePromptInput(req.query.universityId, 128) : '';
      const departmentId =
        typeof req.query.departmentId === 'string' ? sanitizePromptInput(req.query.departmentId, 128) : '';
      if ((universityId && !isValidResourceId(universityId)) || (departmentId && !isValidResourceId(departmentId))) {
        res.status(400).json({ error: 'Invalid catalog filter parameter.' });
        return;
      }
      const courses = await deps.listCourses(req.caller!.idToken, {
        ...(universityId ? { universityId } : {}),
        ...(departmentId ? { departmentId } : {}),
      });
      res.json({ courses, count: courses.length });
    } catch {
      res.status(500).json({ error: 'Unable to load courses catalog.' });
    }
  });

  router.get('/enrollments/me', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const enrollments = await deps.listMyEnrollments(caller.uid, caller.idToken);
      res.json({ enrollments, count: enrollments.length });
    } catch {
      res.status(500).json({ error: 'Unable to load enrollments.' });
    }
  });

  router.post('/enrollments', deps.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const courseId = sanitizePromptInput(req.body?.courseId, 128);
      if (!isValidResourceId(courseId)) {
        res.status(400).json({ error: 'A valid courseId is required to enroll.' });
        return;
      }

      const course = await deps.fetchCourse(courseId, caller.idToken);
      if (!course) {
        res.status(404).json({ error: 'Requested course was not found.' });
        return;
      }

      const studentName = sanitizePromptInput(req.body?.studentName, 120) || caller.email.split('@')[0];
      const result = await deps.createEnrollment(caller, course, studentName);
      if ('error' in result) {
        res.status(result.status >= 400 ? result.status : 400).json({ error: result.error });
        return;
      }

      res.status(201).json({ id: result.id, courseId: course.id, universityId: course.universityId, status: 'active' });
    } catch {
      res.status(500).json({ error: 'Unable to complete enrollment.' });
    }
  });

  return router;
}

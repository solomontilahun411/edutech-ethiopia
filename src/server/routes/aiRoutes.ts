import express from 'express';
import { retrieveRelevantMaterials } from '../../lib/academicRules';
import { rankMaterialChunks } from '../../lib/chunking';
import type { Course, LearningMaterial, MaterialChunk } from '../../types/academic';
import {
  formatGeminiError,
  type ExamAiInput,
  type ExamAiOutput,
  type PdfExtractAiInput,
  type PdfExtractAiOutput,
  type TutorAiInput,
  type TutorAiOutput,
} from '../geminiService';
import {
  evaluateCourseAuthorization,
  evaluateRolePermission,
  isValidResourceId,
  logSecurityEvent,
  requireRoles,
  sanitizePromptInput,
  validateAgentMode,
  validateDifficulty,
  validateLanguage,
  wrapUntrustedReferenceMaterial,
  type AuthenticatedRequest,
} from '../security';

export interface AiRoutesDeps {
  requireAuth: express.RequestHandler;
  aiRateLimit: express.RequestHandler;
  fetchCourse: (
    courseId: string,
    idToken: string,
  ) => Promise<Pick<Course, 'id' | 'universityId' | 'code' | 'title'> | null>;
  checkEnrollment: (uid: string, courseId: string, idToken: string) => Promise<boolean>;
  fetchCourseMaterials: (courseId: string, idToken: string) => Promise<LearningMaterial[]>;
  fetchCourseChunks: (courseId: string, idToken: string) => Promise<MaterialChunk[]>;
  runTutorAi: (input: TutorAiInput) => Promise<TutorAiOutput>;
  runExamAi: (input: ExamAiInput) => Promise<ExamAiOutput>;
  runPdfExtractAi: (input: PdfExtractAiInput) => Promise<PdfExtractAiOutput>;
}

export function createAiRouter(deps: AiRoutesDeps): express.Router {
  const router = express.Router();

  router.post('/ai/tutor', deps.requireAuth, deps.aiRateLimit, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const courseId = sanitizePromptInput(req.body?.courseId, 128);
      if (!isValidResourceId(courseId)) {
        res.status(400).json({ error: 'A valid courseId is required.' });
        return;
      }

      const language = validateLanguage(req.body?.language, 'en');
      if (!language) {
        res.status(400).json({ error: 'Unsupported language selection.' });
        return;
      }

      const agentMode = validateAgentMode(req.body?.agentMode, 'auto');
      if (!agentMode) {
        res.status(400).json({ error: 'Invalid AI agent mode selection.' });
        return;
      }

      const message = sanitizePromptInput(req.body?.message, 2500);
      if (!message) {
        res.status(400).json({ error: 'Please enter an academic question or prompt.' });
        return;
      }

      const course = await deps.fetchCourse(courseId, caller.idToken);
      if (!course) {
        res.status(404).json({ error: 'Requested course was not found.' });
        return;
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
          event: 'COURSE_ACCESS_DENIED',
          uid: caller.uid,
          role: caller.role,
          path: req.path,
          ip: req.ip,
          detail: `course=${course.id}`,
        });
        res.status(authz.status).json({ error: authz.reason });
        return;
      }

      const [authoritativeMaterials, authoritativeChunks] = await Promise.all([
        deps.fetchCourseMaterials(course.id, caller.idToken),
        deps.fetchCourseChunks(course.id, caller.idToken),
      ]);
      const materialTitles = new Map(authoritativeMaterials.map((m) => [m.id, m.title]));
      const rankedChunks =
        authoritativeChunks.length > 0
          ? rankMaterialChunks({ query: message, chunks: authoritativeChunks, courseId: course.id, limit: 4 })
          : [];
      const referenceItems =
        rankedChunks.length > 0
          ? rankedChunks.map((chunk) => ({
              title: `${materialTitles.get(chunk.materialId) || 'Course Material'} [Page ${chunk.pageNumber}]`,
              pageCount: chunk.pageNumber,
              contentText: chunk.content,
            }))
          : retrieveRelevantMaterials({
              query: message,
              materials: authoritativeMaterials,
              courseId: course.id,
              limit: 3,
            });
      const wrappedMaterials = wrapUntrustedReferenceMaterial(referenceItems);
      const universityName = sanitizePromptInput(req.body?.universityName, 160);

      const output = await deps.runTutorAi({
        message,
        courseCode: course.code || sanitizePromptInput(req.body?.courseCode, 40),
        courseTitle: course.title || sanitizePromptInput(req.body?.courseTitle, 180),
        universityName,
        language,
        agentMode,
        wrappedMaterials,
      });

      res.json(output);
    } catch (error: unknown) {
      console.error('AI tutor route error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
    }
  });

  router.post('/ai/exam', deps.requireAuth, deps.aiRateLimit, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const courseId = sanitizePromptInput(req.body?.courseId, 128);
      if (!isValidResourceId(courseId)) {
        res.status(400).json({ error: 'A valid courseId is required to generate an examination.' });
        return;
      }

      const language = validateLanguage(req.body?.language, 'en');
      if (!language) {
        res.status(400).json({ error: 'Unsupported language selection.' });
        return;
      }

      const difficulty = validateDifficulty(req.body?.difficulty, 'intermediate');
      if (!difficulty) {
        res.status(400).json({ error: 'Unsupported difficulty level.' });
        return;
      }

      const topic = sanitizePromptInput(req.body?.topic, 300);
      const rawCount = Number(req.body?.count);
      const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.round(rawCount), 2), 8) : 4;

      const course = await deps.fetchCourse(courseId, caller.idToken);
      if (!course) {
        res.status(404).json({ error: 'Requested course was not found.' });
        return;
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
          event: 'EXAM_ACCESS_DENIED',
          uid: caller.uid,
          role: caller.role,
          path: req.path,
          ip: req.ip,
          detail: `course=${course.id}`,
        });
        res.status(authz.status).json({ error: authz.reason });
        return;
      }

      const [authoritativeMaterials, authoritativeChunks] = await Promise.all([
        deps.fetchCourseMaterials(course.id, caller.idToken),
        deps.fetchCourseChunks(course.id, caller.idToken),
      ]);
      const materialTitles = new Map(authoritativeMaterials.map((m) => [m.id, m.title]));
      const rankedChunks =
        authoritativeChunks.length > 0
          ? rankMaterialChunks({
              query: topic || course.title,
              chunks: authoritativeChunks,
              courseId: course.id,
              limit: 4,
            })
          : [];
      const referenceItems =
        rankedChunks.length > 0
          ? rankedChunks.map((chunk) => ({
              title: `${materialTitles.get(chunk.materialId) || 'Course Material'} [Page ${chunk.pageNumber}]`,
              pageCount: chunk.pageNumber,
              contentText: chunk.content,
            }))
          : retrieveRelevantMaterials({
              query: topic || course.title,
              materials: authoritativeMaterials,
              courseId: course.id,
              limit: 3,
            });
      const wrappedMaterials = wrapUntrustedReferenceMaterial(referenceItems);

      const output = await deps.runExamAi({
        courseCode: course.code || sanitizePromptInput(req.body?.courseCode, 40),
        courseTitle: course.title || sanitizePromptInput(req.body?.courseTitle, 180),
        topic: topic || course.title,
        difficulty,
        language,
        count,
        wrappedMaterials,
      });

      res.json(output);
    } catch (error: unknown) {
      console.error('AI exam route error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
    }
  });

  router.post(
    '/materials/extract',
    deps.requireAuth,
    requireRoles(['teacher', 'admin', 'super_admin']),
    deps.aiRateLimit,
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const courseId = sanitizePromptInput(req.body?.courseId, 128);
        if (!isValidResourceId(courseId)) {
          res.status(400).json({ error: 'A valid courseId is required for material extraction.' });
          return;
        }

        const course = await deps.fetchCourse(courseId, caller.idToken);
        if (!course) {
          res.status(404).json({ error: 'Target course was not found.' });
          return;
        }

        const tenantPerm = evaluateRolePermission(caller, ['teacher', 'admin', 'super_admin'], course.universityId);
        if (!tenantPerm.allowed) {
          logSecurityEvent({
            event: 'MATERIAL_EXTRACT_TENANT_DENIED',
            uid: caller.uid,
            role: caller.role,
            path: req.path,
            ip: req.ip,
            detail: `course=${course.id}`,
          });
          res.status(tenantPerm.status).json({ error: tenantPerm.reason });
          return;
        }

        const language = validateLanguage(req.body?.language, 'en');
        if (!language) {
          res.status(400).json({ error: 'Unsupported language selection.' });
          return;
        }

        const fileName = sanitizePromptInput(req.body?.fileName, 180) || 'lecture_notes';
        const rawMime = sanitizePromptInput(req.body?.mimeType, 100).toLowerCase();
        const base64DataRaw = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

        const cleanBase64 = base64DataRaw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        if (!cleanBase64) {
          res.status(400).json({ error: 'No file content received for extraction.' });
          return;
        }
        if (cleanBase64.length > 9_000_000) {
          res.status(413).json({ error: 'File is too large. Please upload a PDF smaller than 6 MB.' });
          return;
        }

        const lowerName = fileName.toLowerCase();
        const isText =
          rawMime === 'text/plain' ||
          rawMime === 'text/markdown' ||
          lowerName.endsWith('.txt') ||
          lowerName.endsWith('.md');
        const isPdf = rawMime === 'application/pdf' || lowerName.endsWith('.pdf');

        if (!isText && !isPdf) {
          res.status(400).json({ error: 'Unsupported file format. Please upload a PDF, TXT, or MD file.' });
          return;
        }

        const fallbackTitle =
          fileName.replace(/\.(pdf|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 180) || 'Course Material';

        if (isText) {
          const decoded = Buffer.from(cleanBase64, 'base64').toString('utf8').replace(/\u0000/g, '').trim();
          if (!decoded) {
            res.status(400).json({ error: 'The uploaded text file appears to be empty.' });
            return;
          }
          const pageCount = Math.max(1, Math.min(500, Math.ceil(decoded.length / 2200)));
          res.json({
            title: fallbackTitle,
            titleAm: '',
            pageCount,
            contentText: decoded.slice(0, 14500),
          });
          return;
        }

        const extracted = await deps.runPdfExtractAi({ cleanBase64, fallbackTitle, language });
        if (!extracted.contentText) {
          res.status(422).json({
            error: 'Could not extract readable text from this PDF. Please paste key lecture notes manually.',
          });
          return;
        }

        res.json(extracted);
      } catch (error: unknown) {
        console.error('Material PDF extraction error:', error);
        const formatted = formatGeminiError(error);
        res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
      }
    },
  );

  return router;
}

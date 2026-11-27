import express from 'express';
import {
  advanceAgentCheckpoint,
  buildCheckpointPromptContext,
  createInitialCheckpoint,
  sanitizeCheckpointState,
  type StudyGraphNode,
} from '../../lib/agentCheckpoints';
import { retrieveRelevantMaterials } from '../../lib/academicRules';
import { hybridRankMaterialChunks, splitMaterialIntoChunks } from '../../lib/chunking';
import { gradeExamLocally, normalizeQuestionType } from '../../lib/examRunner';
import { isValidTeacherArtifactType } from '../../lib/teacherReports';
import type { Course, ExamQuestion, GroundedPassage, LearningMaterial, MaterialChunk } from '../../types/academic';
import {
  detectDocumentKind,
  extractDocxTextWithPages,
  extractPlainTextDocument,
  extractPptxTextWithSlides,
  validateDocumentMagicBytes,
} from '../documentExtractor';
import {
  formatGeminiError,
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
  embedTexts?: (texts: string[]) => Promise<number[][]>;
  runTutorAi: (input: TutorAiInput) => Promise<TutorAiOutput>;
  runExamAi: (input: ExamAiInput) => Promise<ExamAiOutput>;
  runExamGradeAi?: (input: ExamGradeAiInput) => Promise<ExamGradeAiOutput>;
  runPdfExtractAi: (input: PdfExtractAiInput) => Promise<PdfExtractAiOutput>;
  runTeacherAssistantAi?: (input: TeacherAssistantAiInput) => Promise<TeacherAssistantAiOutput>;
}

async function retrieveGroundedCourseContext(params: {
  courseId: string;
  query: string;
  materials: LearningMaterial[];
  chunks: MaterialChunk[];
  embedTexts?: (texts: string[]) => Promise<number[][]>;
  limit: number;
}): Promise<{
  retrievalMode: 'semantic-hybrid' | 'lexical';
  groundedPassages: GroundedPassage[];
  referenceItems: { title: string; pageCount: number; contentText: string }[];
}> {
  const materialTitles = new Map(params.materials.map((m) => [m.id, m.title]));
  const workingChunks: MaterialChunk[] =
    params.chunks.length > 0
      ? params.chunks
      : params.materials.flatMap((m) =>
          splitMaterialIntoChunks({
            id: m.id,
            courseId: m.courseId,
            universityId: m.universityId,
            contentText: m.contentText,
            pageCount: m.pageCount,
            authorUid: m.authorUid,
          }),
        );

  if (workingChunks.length === 0) {
    const fallbackMaterials = retrieveRelevantMaterials({
      query: params.query,
      materials: params.materials,
      courseId: params.courseId,
      limit: params.limit,
    });
    return {
      retrievalMode: 'lexical',
      groundedPassages: fallbackMaterials.map((m) => ({
        chunkId: m.id,
        materialId: m.id,
        title: m.title,
        pageNumber: 1,
        excerpt: m.contentText.slice(0, 260),
        score: 0.5,
        retrievalMode: 'lexical',
      })),
      referenceItems: fallbackMaterials,
    };
  }

  let queryEmbedding: number[] | undefined;
  let chunkEmbeddings: Map<string, number[]> | undefined;
  let retrievalMode: 'semantic-hybrid' | 'lexical' = 'lexical';

  const scopedChunks = workingChunks.filter((c) => c.courseId === params.courseId).slice(0, 24);
  if (params.embedTexts && scopedChunks.length > 0) {
    try {
      const vectors = await params.embedTexts([params.query, ...scopedChunks.map((c) => c.content)]);
      if (vectors.length === scopedChunks.length + 1 && vectors[0]?.length > 0) {
        queryEmbedding = vectors[0];
        const map = new Map<string, number[]>();
        for (let i = 0; i < scopedChunks.length; i++) {
          const vec = vectors[i + 1];
          if (Array.isArray(vec) && vec.length === queryEmbedding.length) {
            map.set(scopedChunks[i].id, vec);
          }
        }
        if (map.size > 0) {
          chunkEmbeddings = map;
          retrievalMode = 'semantic-hybrid';
        }
      }
    } catch {
      // Fall back cleanly to bilingual lexical ranking if embedding service is unavailable
      retrievalMode = 'lexical';
    }
  }

  const ranked = hybridRankMaterialChunks({
    query: params.query,
    queryEmbedding,
    chunks: workingChunks,
    chunkEmbeddings,
    courseId: params.courseId,
    limit: params.limit,
  });

  const groundedPassages: GroundedPassage[] = ranked.map(({ chunk, score }) => ({
    chunkId: chunk.id,
    materialId: chunk.materialId,
    title: materialTitles.get(chunk.materialId) || 'Course Material',
    pageNumber: chunk.pageNumber,
    excerpt: chunk.content.slice(0, 280),
    score,
    retrievalMode,
  }));

  const referenceItems = ranked.map(({ chunk }) => ({
    title: `${materialTitles.get(chunk.materialId) || 'Course Material'} [Page ${chunk.pageNumber}]`,
    pageCount: chunk.pageNumber,
    contentText: chunk.content,
  }));

  return { retrievalMode, groundedPassages, referenceItems };
}

export function createAiRouter(deps: AiRoutesDeps): express.Router {
  const router = express.Router();

  router.post('/ai/semantic-search', deps.requireAuth, deps.aiRateLimit, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const courseId = sanitizePromptInput(req.body?.courseId, 128);
      if (!isValidResourceId(courseId)) {
        res.status(400).json({ error: 'A valid courseId is required.' });
        return;
      }

      const query = sanitizePromptInput(req.body?.query, 600);
      if (!query) {
        res.status(400).json({ error: 'Please enter a search query.' });
        return;
      }

      const rawLimit = Number(req.body?.limit);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 10) : 5;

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
        res.status(authz.status).json({ error: authz.reason });
        return;
      }

      const [authoritativeMaterials, authoritativeChunks] = await Promise.all([
        deps.fetchCourseMaterials(course.id, caller.idToken),
        deps.fetchCourseChunks(course.id, caller.idToken),
      ]);

      const context = await retrieveGroundedCourseContext({
        courseId: course.id,
        query,
        materials: authoritativeMaterials,
        chunks: authoritativeChunks,
        embedTexts: deps.embedTexts,
        limit,
      });

      res.json({
        courseId: course.id,
        query,
        retrievalMode: context.retrievalMode,
        passages: context.groundedPassages,
      });
    } catch (error: unknown) {
      console.error('Semantic search route error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
    }
  });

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

      const context = await retrieveGroundedCourseContext({
        courseId: course.id,
        query: message,
        materials: authoritativeMaterials,
        chunks: authoritativeChunks,
        embedTexts: deps.embedTexts,
        limit: 4,
      });

      const wrappedMaterials = wrapUntrustedReferenceMaterial(context.referenceItems);
      const universityName = sanitizePromptInput(req.body?.universityName, 160);
      const incomingCheckpoint =
        sanitizeCheckpointState(req.body?.checkpointState, course.id, caller.uid) ??
        createInitialCheckpoint(caller.uid, course.id, language);
      const rawRequestedStep = req.body?.requestedStep;
      const requestedStep: StudyGraphNode | undefined =
        rawRequestedStep === 'diagnose' ||
        rawRequestedStep === 'explain' ||
        rawRequestedStep === 'practice' ||
        rawRequestedStep === 'review'
          ? rawRequestedStep
          : undefined;
      const checkpointContext = buildCheckpointPromptContext(incomingCheckpoint);

      const output = await deps.runTutorAi({
        message,
        courseCode: course.code || sanitizePromptInput(req.body?.courseCode, 40),
        courseTitle: course.title || sanitizePromptInput(req.body?.courseTitle, 180),
        universityName,
        language,
        agentMode,
        wrappedMaterials,
        checkpointContext,
      });

      const nextCheckpoint = advanceAgentCheckpoint(incomingCheckpoint, {
        userQuery: message,
        assistantAnswer: output.answer,
        agentUsed: output.agentUsed,
        citations: output.citations,
        followUpPrompts: output.followUpPrompts,
        requestedStep,
        language,
      });

      res.json({
        ...output,
        retrievalMode: context.retrievalMode,
        groundedPassages: context.groundedPassages,
        checkpointState: nextCheckpoint,
      });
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
      const includeShortAnswer = Boolean(req.body?.includeShortAnswer);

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

      const context = await retrieveGroundedCourseContext({
        courseId: course.id,
        query: topic || course.title,
        materials: authoritativeMaterials,
        chunks: authoritativeChunks,
        embedTexts: deps.embedTexts,
        limit: 4,
      });

      const wrappedMaterials = wrapUntrustedReferenceMaterial(context.referenceItems);

      const output = await deps.runExamAi({
        courseCode: course.code || sanitizePromptInput(req.body?.courseCode, 40),
        courseTitle: course.title || sanitizePromptInput(req.body?.courseTitle, 180),
        topic: topic || course.title,
        difficulty,
        language,
        count,
        includeShortAnswer,
        wrappedMaterials,
      });

      res.json({
        ...output,
        retrievalMode: context.retrievalMode,
        groundedPassages: context.groundedPassages,
      });
    } catch (error: unknown) {
      console.error('AI exam route error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
    }
  });

  router.post('/ai/grade-exam', deps.requireAuth, deps.aiRateLimit, async (req: AuthenticatedRequest, res) => {
    try {
      const caller = req.caller!;
      const courseId = sanitizePromptInput(req.body?.courseId, 128);
      if (!isValidResourceId(courseId)) {
        res.status(400).json({ error: 'A valid courseId is required to grade an examination.' });
        return;
      }

      const language = validateLanguage(req.body?.language, 'en');
      if (!language) {
        res.status(400).json({ error: 'Unsupported language selection.' });
        return;
      }

      const examId = sanitizePromptInput(req.body?.examId, 128) || `practice_${courseId}`;
      const examTitle = sanitizePromptInput(req.body?.examTitle, 180) || 'Practice Assessment';
      const rawQuestions: unknown[] = Array.isArray(req.body?.questions)
        ? (req.body.questions as unknown[])
        : [];
      if (rawQuestions.length === 0 || rawQuestions.length > 50) {
        res.status(400).json({ error: 'Provide between 1 and 50 questions for grading.' });
        return;
      }

      const questions: ExamQuestion[] = rawQuestions
        .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((q: Record<string, unknown>, idx: number): ExamQuestion => ({
          id: sanitizePromptInput(q.id, 64) || `q_${idx + 1}`,
          type: sanitizePromptInput(q.type, 32) || 'mcq',
          prompt: sanitizePromptInput(q.prompt, 1200),
          options: Array.isArray(q.options)
            ? q.options.map((opt: unknown) => sanitizePromptInput(opt, 400)).filter(Boolean).slice(0, 8)
            : [],
          correctAnswer: sanitizePromptInput(q.correctAnswer, 1200),
          explanation: sanitizePromptInput(q.explanation, 1500),
        }))
        .filter((q: ExamQuestion) => Boolean(q.prompt));

      if (questions.length === 0) {
        res.status(400).json({ error: 'No valid examination questions supplied.' });
        return;
      }

      const rawAnswers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
      const answers: Record<string, string> = {};
      for (const q of questions) {
        const rawVal = (rawAnswers as Record<string, unknown>)[q.id];
        answers[q.id] = typeof rawVal === 'string' ? sanitizePromptInput(rawVal, 3000) : '';
      }

      const elapsedSeconds = Number.isFinite(Number(req.body?.elapsedSeconds))
        ? Math.max(0, Math.min(24 * 3600, Math.round(Number(req.body.elapsedSeconds))))
        : 0;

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
        res.status(authz.status).json({ error: authz.reason });
        return;
      }

      const gradeLang: 'en' | 'am' = language === 'am' ? 'am' : 'en';
      const localEval = gradeExamLocally({
        examId,
        examTitle,
        questions,
        answers,
        elapsedSeconds,
        language: gradeLang,
      });

      const shortAnswerItems = questions
        .filter((q) => normalizeQuestionType(q.type, q.options) === 'short_answer' && answers[q.id]?.trim())
        .map((q) => ({
          questionId: q.id,
          prompt: q.prompt,
          referenceAnswer: q.correctAnswer,
          explanation: q.explanation,
          studentAnswer: answers[q.id] || '',
        }));

      if (shortAnswerItems.length === 0 || !deps.runExamGradeAi) {
        res.json(localEval.report);
        return;
      }

      const [authoritativeMaterials, authoritativeChunks] = await Promise.all([
        deps.fetchCourseMaterials(course.id, caller.idToken),
        deps.fetchCourseChunks(course.id, caller.idToken),
      ]);
      const context = await retrieveGroundedCourseContext({
        courseId: course.id,
        query: shortAnswerItems.map((i) => i.prompt).join(' '),
        materials: authoritativeMaterials,
        chunks: authoritativeChunks,
        embedTexts: deps.embedTexts,
        limit: 3,
      });

      try {
        const aiResult = await deps.runExamGradeAi({
          courseCode: course.code,
          courseTitle: course.title,
          examTitle,
          language,
          items: shortAnswerItems,
          wrappedMaterials: wrapUntrustedReferenceMaterial(context.referenceItems),
        });

        const aiMap = new Map(aiResult.grades.map((g) => [g.questionId, g]));
        const mergedResults = localEval.report.questionResults.map((item) => {
          const aiGrade = aiMap.get(item.questionId);
          if (!aiGrade || item.type !== 'short_answer') return item;
          return {
            ...item,
            score: aiGrade.scoreRatio,
            isCorrect: aiGrade.isCorrect,
            feedback: aiGrade.feedback || item.feedback,
            gradedBy: 'gemini' as const,
          };
        });
        const totalScore = Number(mergedResults.reduce((sum, r) => sum + r.score, 0).toFixed(2));
        const maxScore = Math.max(1, mergedResults.length);
        const percentage = Math.round((totalScore / maxScore) * 100);

        res.json({
          ...localEval.report,
          totalScore,
          maxScore,
          percentage,
          gradedBy: 'hybrid-ai',
          overallFeedback: aiResult.overallFeedback || localEval.report.overallFeedback,
          questionResults: mergedResults,
        });
      } catch {
        // Fallback gracefully to deterministic/offline rubric if Gemini grading is temporarily unavailable
        res.json(localEval.report);
      }
    } catch (error: unknown) {
      console.error('AI exam grading route error:', error);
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
        const rawMime = sanitizePromptInput(req.body?.mimeType, 140).toLowerCase();
        const base64DataRaw = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

        const cleanBase64 = base64DataRaw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        if (!cleanBase64) {
          res.status(400).json({ error: 'No file content received for extraction.' });
          return;
        }
        if (cleanBase64.length > 9_000_000) {
          res.status(413).json({ error: 'File is too large. Please upload a document smaller than 6 MB.' });
          return;
        }

        const docKind = detectDocumentKind(fileName, rawMime);
        if (docKind === 'unsupported') {
          res.status(400).json({
            error: 'Unsupported file format. Please upload a PDF, DOCX, PPTX, TXT, or MD file.',
          });
          return;
        }

        const buffer = Buffer.from(cleanBase64, 'base64');
        if (!validateDocumentMagicBytes(docKind, buffer)) {
          res.status(400).json({
            error: `Invalid ${docKind.toUpperCase()} file signature. Please upload an uncorrupted ${docKind.toUpperCase()} document.`,
          });
          return;
        }

        const fallbackTitle =
          fileName
            .replace(/\.(pdf|docx|pptx|txt|md)$/i, '')
            .replace(/[_-]+/g, ' ')
            .trim()
            .slice(0, 180) || 'Course Material';

        if (docKind === 'text') {
          try {
            const parsedText = extractPlainTextDocument(buffer);
            res.json({
              title: fallbackTitle,
              titleAm: '',
              fileKind: parsedText.fileKind,
              pageCount: parsedText.pageCount,
              contentText: parsedText.contentText,
            });
          } catch (err: unknown) {
            res.status(400).json({
              error: err instanceof Error ? err.message : 'Unable to parse uploaded text file.',
            });
          }
          return;
        }

        if (docKind === 'docx') {
          try {
            const parsedDocx = await extractDocxTextWithPages(buffer);
            res.json({
              title: fallbackTitle,
              titleAm: '',
              fileKind: parsedDocx.fileKind,
              pageCount: parsedDocx.pageCount,
              contentText: parsedDocx.contentText,
            });
          } catch (err: unknown) {
            res.status(422).json({
              error: err instanceof Error ? err.message : 'Unable to extract text from DOCX document.',
            });
          }
          return;
        }

        if (docKind === 'pptx') {
          try {
            const parsedPptx = await extractPptxTextWithSlides(buffer);
            res.json({
              title: fallbackTitle,
              titleAm: '',
              fileKind: parsedPptx.fileKind,
              pageCount: parsedPptx.pageCount,
              contentText: parsedPptx.contentText,
            });
          } catch (err: unknown) {
            res.status(422).json({
              error: err instanceof Error ? err.message : 'Unable to extract slides from PPTX file.',
            });
          }
          return;
        }

        const extracted = await deps.runPdfExtractAi({ cleanBase64, fallbackTitle, language });
        if (!extracted.contentText) {
          res.status(422).json({
            error: 'Could not extract readable text from this PDF. Please paste key lecture notes manually.',
          });
          return;
        }

        res.json({
          ...extracted,
          fileKind: 'pdf',
        });
      } catch (error: unknown) {
        console.error('Material extraction error:', error);
        const formatted = formatGeminiError(error);
        res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
      }
    },
  );

  router.post(
    '/ai/teacher-assistant',
    deps.requireAuth,
    requireRoles(['teacher', 'admin', 'super_admin']),
    deps.aiRateLimit,
    async (req: AuthenticatedRequest, res) => {
      try {
        const caller = req.caller!;
        const courseId = sanitizePromptInput(req.body?.courseId, 128);
        if (!isValidResourceId(courseId)) {
          res.status(400).json({ error: 'A valid courseId is required.' });
          return;
        }

        const rawArtifactType = sanitizePromptInput(req.body?.artifactType, 32).toLowerCase();
        if (!isValidTeacherArtifactType(rawArtifactType)) {
          res.status(400).json({ error: 'artifactType must be syllabus, lesson_plan, or rubric.' });
          return;
        }

        const language = validateLanguage(req.body?.language, 'en');
        if (!language) {
          res.status(400).json({ error: 'Unsupported language selection.' });
          return;
        }

        const course = await deps.fetchCourse(courseId, caller.idToken);
        if (!course) {
          res.status(404).json({ error: 'Target course was not found.' });
          return;
        }

        const perm = evaluateRolePermission(caller, ['teacher', 'admin', 'super_admin'], course.universityId);
        if (!perm.allowed) {
          logSecurityEvent({
            event: 'TEACHER_ASSISTANT_TENANT_DENIED',
            uid: caller.uid,
            role: caller.role,
            path: req.path,
            ip: req.ip,
            detail: `course=${course.id}`,
          });
          res.status(perm.status).json({ error: perm.reason });
          return;
        }

        if (!deps.runTeacherAssistantAi) {
          res.status(503).json({ error: 'Teacher Assistant service is currently unavailable.' });
          return;
        }

        const topic = sanitizePromptInput(req.body?.topic, 260) || course.title;
        const duration =
          sanitizePromptInput(req.body?.duration, 60) ||
          (rawArtifactType === 'lesson_plan' ? '90 minutes' : '14 weeks');
        const rawCriteria = Number(req.body?.criteriaCount);
        const criteriaCount = Number.isFinite(rawCriteria)
          ? Math.min(Math.max(Math.round(rawCriteria), 2), 8)
          : 4;

        const [authoritativeMaterials, authoritativeChunks] = await Promise.all([
          deps.fetchCourseMaterials(course.id, caller.idToken),
          deps.fetchCourseChunks(course.id, caller.idToken),
        ]);

        const context = await retrieveGroundedCourseContext({
          courseId: course.id,
          query: `${topic} ${rawArtifactType}`,
          materials: authoritativeMaterials,
          chunks: authoritativeChunks,
          embedTexts: deps.embedTexts,
          limit: 5,
        });

        const output = await deps.runTeacherAssistantAi({
          courseCode: course.code,
          courseTitle: course.title,
          artifactType: rawArtifactType,
          topic,
          duration,
          criteriaCount,
          language,
          wrappedMaterials: wrapUntrustedReferenceMaterial(context.referenceItems),
        });

        res.json({
          ...output,
          retrievalMode: context.retrievalMode,
          groundedPassages: context.groundedPassages,
        });
      } catch (error: unknown) {
        console.error('Teacher assistant route error:', error);
        const formatted = formatGeminiError(error);
        res.status(formatted.status).json({ error: formatted.message, retryable: formatted.retryable });
      }
    },
  );

  return router;
}

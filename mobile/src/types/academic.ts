export type LanguageCode = 'en' | 'am';

export interface HealthResponse {
  ok: boolean;
  service: string;
  timestamp: string;
}

export interface University {
  id: string;
  name: string;
  nameAm?: string;
  code: string;
  region: string;
  city: string;
  status: 'active' | 'pilot' | 'archived';
}

export interface Course {
  id: string;
  universityId: string;
  departmentId: string;
  code: string;
  title: string;
  titleAm?: string;
  description?: string;
  credits: number;
  semester: string;
  instructorName: string;
  status: 'published' | 'draft' | 'archived';
}

export interface Enrollment {
  id: string;
  courseId: string;
  universityId: string;
  status: 'active' | 'completed' | 'dropped';
  progressPercent: number;
}

export interface Assignment {
  id: string;
  courseId: string;
  universityId: string;
  title: string;
  titleAm?: string;
  instructions: string;
  dueDateIso: string;
  maxPoints: number;
  status: 'published' | 'draft' | 'closed';
}

export interface GroundedPassage {
  chunkId: string;
  materialId: string;
  title: string;
  pageNumber: number;
  excerpt: string;
  score: number;
  retrievalMode: 'semantic-hybrid' | 'lexical';
}

export interface TutorRequest {
  courseId: string;
  courseCode?: string;
  courseTitle?: string;
  universityName?: string;
  language: LanguageCode;
  agentMode?: 'auto' | 'tutor' | 'document' | 'research' | 'recommendation';
  message: string;
}

export interface TutorResponse {
  answer: string;
  agentUsed: string;
  citations: string[];
  evaluationStatus: 'verified' | 'revised' | 'needs_review' | 'pending_review';
  followUpPrompts: string[];
  retrievalMode?: 'semantic-hybrid' | 'lexical';
  groundedPassages?: GroundedPassage[];
}

export interface ExamQuestion {
  id: string;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface ExamRequest {
  courseId: string;
  courseCode?: string;
  courseTitle?: string;
  topic?: string;
  difficulty: 'introductory' | 'intermediate' | 'advanced';
  language: LanguageCode;
  count?: number;
  includeShortAnswer?: boolean;
}

export interface ExamResponse {
  title: string;
  questions: ExamQuestion[];
  retrievalMode?: 'semantic-hybrid' | 'lexical';
  groundedPassages?: GroundedPassage[];
}

export interface ExamGradeRequest {
  courseId: string;
  examId?: string;
  examTitle?: string;
  language: LanguageCode;
  questions: ExamQuestion[];
  answers: Record<string, string>;
  elapsedSeconds?: number;
}

export interface ExamQuestionGradeResult {
  questionId: string;
  type: 'mcq' | 'true_false' | 'short_answer';
  score: number;
  isCorrect: boolean;
  feedback: string;
  gradedBy: 'deterministic' | 'rubric' | 'gemini';
}

export interface ExamGradeReport {
  examId: string;
  examTitle: string;
  totalScore: number;
  maxScore: number;
  percentage: number;
  elapsedSeconds: number;
  gradedBy: 'deterministic' | 'hybrid-ai' | 'offline-rubric';
  overallFeedback: string;
  questionResults: ExamQuestionGradeResult[];
}

export interface OfflineStudyPack {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  savedAtIso: string;
  assignments: Assignment[];
  lastTutorAnswer?: string;
  sampleExam?: ExamResponse;
}

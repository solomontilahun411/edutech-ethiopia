import type { Course, Department, ExamQuestion, Examination, LearningMaterial, UserRole } from '../types/academic';

export const ETHIOPIAN_COLLEGES = [
  {
    name: 'College of Informatics',
    nameAm: 'የኢንፎርማቲክስ ኮሌጅ',
  },
  {
    name: 'College of Engineering & Technology',
    nameAm: 'የምህንድስና እና ቴክኖሎጂ ኮሌጅ',
  },
  {
    name: 'College of Medicine & Health Sciences',
    nameAm: 'የህክምና እና ጤና ሳይንስ ኮሌጅ',
  },
  {
    name: 'College of Natural & Computational Sciences',
    nameAm: 'የተፈጥሮ እና ኮምፒውቴሽናል ሳይንስ ኮሌጅ',
  },
  {
    name: 'College of Agriculture & Environmental Sciences',
    nameAm: 'የግብርና እና አካባቢ ሳይንስ ኮሌጅ',
  },
  {
    name: 'College of Business & Economics',
    nameAm: 'የንግድ እና ኢኮኖሚክስ ኮሌጅ',
  },
  {
    name: 'School of Law & Governance',
    nameAm: 'የህግ እና አስተዳደር ትምህርት ቤት',
  },
] as const;

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function normalizeUniversityCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

export function validateUniversityInput(input: {
  name: string;
  code: string;
  region: string;
  city: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.name || input.name.trim().length < 2) {
    errors.name = 'University name must be at least 2 characters.';
  }
  const normalizedCode = normalizeUniversityCode(input.code || '');
  if (normalizedCode.length < 2) {
    errors.code = 'Code must contain at least 2 alphanumeric characters.';
  }
  if (!input.region || input.region.trim().length < 2) {
    errors.region = 'Region is required.';
  }
  if (!input.city || input.city.trim().length < 2) {
    errors.city = 'City is required.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateDepartmentInput(input: {
  universityId: string;
  name: string;
  code: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.universityId || !input.universityId.trim()) {
    errors.universityId = 'Select a parent university.';
  }
  if (!input.name || input.name.trim().length < 2) {
    errors.name = 'Department name must be at least 2 characters.';
  }
  if (!input.code || input.code.trim().length < 2) {
    errors.code = 'Department code must be at least 2 characters.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateCourseInput(input: {
  universityId: string;
  departmentId: string;
  code: string;
  title: string;
  credits: number;
  semester: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.universityId?.trim()) errors.universityId = 'University is required.';
  if (!input.departmentId?.trim()) errors.departmentId = 'Department is required.';
  if (!input.code || input.code.trim().length < 2) errors.code = 'Course code is required.';
  if (!input.title || input.title.trim().length < 2) errors.title = 'Course title is required.';
  if (!Number.isInteger(input.credits) || input.credits < 1 || input.credits > 12) {
    errors.credits = 'Credits must be an integer between 1 and 12.';
  }
  if (!input.semester || input.semester.trim().length < 2) errors.semester = 'Semester is required.';
  return { valid: Object.keys(errors).length === 0, errors };
}

export const MATERIAL_TYPES = ['lecture_note', 'syllabus', 'lab_guide', 'reading'] as const;
export const MATERIAL_MAX_CONTENT_LENGTH = 15000;

export function sanitizeMaterialPayload(input: {
  courseId: string;
  universityId: string;
  title: string;
  titleAm?: string;
  type: LearningMaterial['type'];
  contentText: string;
  pageCount: number;
}): Omit<LearningMaterial, 'id' | 'authorUid' | 'createdAt'> {
  const safeType = MATERIAL_TYPES.includes(input.type) ? input.type : 'lecture_note';
  const cleanTitle = input.title.trim().slice(0, 180);
  const cleanTitleAm = (input.titleAm || '').trim().slice(0, 180);
  const cleanContent = input.contentText.replace(/\u0000/g, '').trim().slice(0, MATERIAL_MAX_CONTENT_LENGTH);
  const parsedPages = Math.round(Number(input.pageCount) || 1);
  const safePages = Math.max(1, Math.min(500, parsedPages));

  return {
    courseId: input.courseId.trim(),
    universityId: input.universityId.trim(),
    title: cleanTitle,
    ...(cleanTitleAm ? { titleAm: cleanTitleAm } : {}),
    type: safeType,
    contentText: cleanContent,
    pageCount: safePages,
  };
}

export function validateMaterialInput(input: {
  courseId: string;
  title: string;
  titleAm?: string;
  type: string;
  contentText: string;
  pageCount: number;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.courseId?.trim()) {
    errors.courseId = 'Course is required.';
  }
  const cleanTitle = (input.title || '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 180) {
    errors.title = 'Material title must be between 2 and 180 characters.';
  }
  if (input.titleAm && input.titleAm.trim().length > 180) {
    errors.titleAm = 'Amharic title must be 180 characters or fewer.';
  }
  if (!MATERIAL_TYPES.includes(input.type as LearningMaterial['type'])) {
    errors.type = 'Select a valid material type.';
  }
  const cleanContent = (input.contentText || '').trim();
  if (cleanContent.length < 1) {
    errors.contentText = 'Lecture content or extracted text cannot be empty.';
  } else if (cleanContent.length > MATERIAL_MAX_CONTENT_LENGTH) {
    errors.contentText = `Content must be ${MATERIAL_MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.`;
  }
  if (!Number.isInteger(input.pageCount) || input.pageCount < 1 || input.pageCount > 500) {
    errors.pageCount = 'Page count must be an integer between 1 and 500.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export const ASSIGNMENT_STATUSES = ['published', 'draft', 'closed'] as const;

export function validateAssignmentInput(input: {
  courseId: string;
  title: string;
  titleAm?: string;
  instructions: string;
  dueDateIso: string;
  maxPoints: number;
  status: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.courseId?.trim()) {
    errors.courseId = 'Course is required.';
  }
  const cleanTitle = (input.title || '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 180) {
    errors.title = 'Assignment title must be between 2 and 180 characters.';
  }
  if (input.titleAm && input.titleAm.trim().length > 180) {
    errors.titleAm = 'Amharic title must be 180 characters or fewer.';
  }
  const cleanInstructions = (input.instructions || '').trim();
  if (cleanInstructions.length < 2 || cleanInstructions.length > 5000) {
    errors.instructions = 'Instructions must be between 2 and 5,000 characters.';
  }
  const cleanDue = (input.dueDateIso || '').trim();
  if (cleanDue.length < 8 || cleanDue.length > 40) {
    errors.dueDateIso = 'Select a valid due date.';
  }
  if (!Number.isInteger(input.maxPoints) || input.maxPoints < 1 || input.maxPoints > 1000) {
    errors.maxPoints = 'Max points must be an integer between 1 and 1,000.';
  }
  if (!ASSIGNMENT_STATUSES.includes(input.status as (typeof ASSIGNMENT_STATUSES)[number])) {
    errors.status = 'Select a valid assignment status.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSubmissionInput(input: {
  assignmentId: string;
  content: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.assignmentId?.trim()) {
    errors.assignmentId = 'Assignment is required.';
  }
  const cleanContent = (input.content || '').trim();
  if (cleanContent.length < 1) {
    errors.content = 'Submission response cannot be empty.';
  } else if (cleanContent.length > 10000) {
    errors.content = 'Submission must be 10,000 characters or fewer.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateGradeInput(input: {
  score: number;
  maxPoints: number;
  feedback?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  const maxAllowed = Math.max(1, Math.min(1000, Math.round(input.maxPoints || 100)));
  if (!Number.isInteger(input.score) || input.score < 0 || input.score > maxAllowed) {
    errors.score = `Score must be a whole number between 0 and ${maxAllowed}.`;
  }
  if (input.feedback && input.feedback.trim().length > 2000) {
    errors.feedback = 'Feedback must be 2,000 characters or fewer.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export const EXAM_STATUSES = ['draft', 'approved', 'published'] as const;

export function validateExamQuestionEdit(question: ExamQuestion): ValidationResult {
  const errors: Record<string, string> = {};
  const prompt = (question.prompt || '').trim();
  if (prompt.length < 3 || prompt.length > 1000) {
    errors.prompt = 'Question prompt must be between 3 and 1,000 characters.';
  }
  const qType = (question.type || '').trim().toLowerCase();
  const isShortAnswer = qType === 'short_answer' || qType === 'short-answer';
  const answer = (question.correctAnswer || '').trim();

  if (isShortAnswer) {
    if (answer.length < 2) {
      errors.correctAnswer = 'Provide a model rubric answer for short-answer questions.';
    }
  } else {
    const cleanOptions = Array.isArray(question.options)
      ? question.options.map((opt) => (opt || '').trim()).filter(Boolean)
      : [];
    if (cleanOptions.length < 2) {
      errors.options = 'Provide at least 2 non-empty answer options.';
    }
    if (!answer || !cleanOptions.includes(answer)) {
      errors.correctAnswer = 'Correct answer must match one of the available options.';
    }
  }
  if (question.explanation && question.explanation.trim().length > 1500) {
    errors.explanation = 'Explanation must be 1,500 characters or fewer.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateExaminationUpdate(input: {
  title: string;
  questions: ExamQuestion[];
  status: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  const cleanTitle = (input.title || '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 180) {
    errors.title = 'Examination title must be between 2 and 180 characters.';
  }
  if (!EXAM_STATUSES.includes(input.status as (typeof EXAM_STATUSES)[number])) {
    errors.status = 'Invalid examination workflow status.';
  }
  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    errors.questions = 'Examination must contain at least one question.';
  } else {
    for (let i = 0; i < input.questions.length; i++) {
      const qResult = validateExamQuestionEdit(input.questions[i]);
      if (!qResult.valid) {
        const firstErr = Object.values(qResult.errors)[0] || 'Invalid question.';
        errors.questions = `Question ${i + 1}: ${firstErr}`;
        break;
      }
    }
    const serializedLen = JSON.stringify(input.questions).length;
    if (serializedLen > 30000) {
      errors.questions = 'Total questions payload exceeds the 30,000-character storage limit.';
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function filterExaminationsForQueue(params: {
  examinations: Examination[];
  role: UserRole;
  statusFilter?: 'all' | Examination['status'];
  courseId?: string;
}): Examination[] {
  const isStaff = canManageCourses(params.role);
  return params.examinations.filter((exam) => {
    if (!isStaff && exam.status !== 'published') {
      return false;
    }
    if (params.courseId && params.courseId !== 'all' && exam.courseId !== params.courseId) {
      return false;
    }
    if (params.statusFilter && params.statusFilter !== 'all' && exam.status !== params.statusFilter) {
      return false;
    }
    return true;
  });
}

export function canManageInstitutions(role: UserRole): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function canManageCourses(role: UserRole): boolean {
  return role === 'teacher' || role === 'admin' || role === 'super_admin';
}

export function canManageRoles(role: UserRole): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function canViewAuditLogs(role: UserRole): boolean {
  return role === 'super_admin';
}

export function formatEnrollmentId(studentUid: string, courseId: string): string {
  const safeUid = studentUid.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeCourse = courseId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeUid}_${safeCourse}`;
}

export function filterDepartments(params: {
  departments: Department[];
  universityId?: string;
  college?: string;
  search?: string;
}): Department[] {
  const q = (params.search || '').trim().toLowerCase();
  return params.departments.filter((dept) => {
    if (params.universityId && params.universityId !== 'all' && dept.universityId !== params.universityId) {
      return false;
    }
    if (params.college && params.college !== 'all' && (dept.college || '') !== params.college) {
      return false;
    }
    if (!q) return true;
    return (
      dept.name.toLowerCase().includes(q) ||
      (dept.nameAm || '').toLowerCase().includes(q) ||
      dept.code.toLowerCase().includes(q) ||
      (dept.college || '').toLowerCase().includes(q) ||
      (dept.collegeAm || '').toLowerCase().includes(q) ||
      (dept.headName || '').toLowerCase().includes(q)
    );
  });
}

export function filterCourses(params: {
  courses: Course[];
  universityId?: string;
  departmentId?: string;
  college?: string;
  departmentCollegeMap?: Map<string, string>;
  search?: string;
}): Course[] {
  const q = (params.search || '').trim().toLowerCase();
  return params.courses.filter((course) => {
    if (params.universityId && params.universityId !== 'all' && course.universityId !== params.universityId) {
      return false;
    }
    if (params.departmentId && params.departmentId !== 'all' && course.departmentId !== params.departmentId) {
      return false;
    }
    if (params.college && params.college !== 'all' && params.departmentCollegeMap) {
      const deptCollege = params.departmentCollegeMap.get(course.departmentId) || '';
      if (deptCollege !== params.college) {
        return false;
      }
    }
    if (!q) return true;
    return (
      course.code.toLowerCase().includes(q) ||
      course.title.toLowerCase().includes(q) ||
      (course.titleAm || '').toLowerCase().includes(q) ||
      (course.description || '').toLowerCase().includes(q) ||
      course.instructorName.toLowerCase().includes(q)
    );
  });
}

export function retrieveRelevantMaterials(params: {
  query: string;
  materials: LearningMaterial[];
  courseId: string;
  limit?: number;
}): LearningMaterial[] {
  // Enforce strict course-level ACL isolation before ranking
  const scoped = params.materials.filter((m) => m.courseId === params.courseId);
  const tokens = params.query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) {
    return scoped.slice(0, params.limit ?? 3);
  }

  const scored = scoped.map((mat) => {
    const haystack = `${mat.title} ${mat.titleAm || ''} ${mat.contentText}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) {
        score += 2;
      }
    }
    return { mat, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, params.limit ?? 3).map((item) => item.mat);
}

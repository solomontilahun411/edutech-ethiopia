export type UserRole = 'student' | 'teacher' | 'admin' | 'super_admin';

export type LanguageCode = 'en' | 'am' | 'om' | 'ti';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  requestedRole?: 'student' | 'teacher' | 'admin';
  universityId?: string;
  departmentId?: string;
  preferredLanguage: LanguageCode;
  status: 'active' | 'pending' | 'suspended';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface University {
  id: string;
  name: string;
  nameAm?: string;
  code: string;
  region: string;
  city: string;
  website?: string;
  status: 'active' | 'pilot' | 'archived';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Department {
  id: string;
  universityId: string;
  college?: string;
  collegeAm?: string;
  name: string;
  nameAm?: string;
  code: string;
  headName?: string;
  status: 'active' | 'archived';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Course {
  id: string;
  universityId: string;
  departmentId: string;
  code: string;
  title: string;
  titleAm?: string;
  description?: string;
  descriptionAm?: string;
  credits: number;
  semester: string;
  instructorUid: string;
  instructorName: string;
  status: 'published' | 'draft' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Enrollment {
  id: string;
  studentUid: string;
  studentEmail: string;
  studentName: string;
  courseId: string;
  universityId: string;
  status: 'active' | 'completed' | 'dropped';
  progressPercent: number;
  enrolledAt?: unknown;
  updatedAt?: unknown;
}

export interface LearningMaterial {
  id: string;
  courseId: string;
  universityId: string;
  title: string;
  titleAm?: string;
  type: 'lecture_note' | 'syllabus' | 'lab_guide' | 'reading';
  contentText: string;
  pageCount: number;
  authorUid: string;
  createdAt?: unknown;
}

export interface TutorMessage {
  id: string;
  sender: 'user' | 'assistant';
  agentUsed?: string;
  content: string;
  citations?: string[];
  evaluationStatus?: 'verified' | 'revised' | 'needs_review' | 'pending_review';
  followUpPrompts?: string[];
  createdAt?: string;
}

export interface ExamQuestion {
  id: string;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface Examination {
  id: string;
  courseId: string;
  universityId: string;
  title: string;
  difficulty: 'introductory' | 'intermediate' | 'advanced';
  language: 'en' | 'am';
  status: 'draft' | 'approved' | 'published';
  createdByUid: string;
  questions: ExamQuestion[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

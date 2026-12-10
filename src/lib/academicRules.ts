import type { Course, Department, LearningMaterial, UserRole } from '../types/academic';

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

import { DEFAULT_API_BASE_URL } from '../config';
import type {
  Assignment,
  Course,
  Enrollment,
  ExamGradeReport,
  ExamGradeRequest,
  ExamRequest,
  ExamResponse,
  HealthResponse,
  TutorRequest,
  TutorResponse,
  University,
} from '../types/academic';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class EduTechApiError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, status: number, retryable = false) {
    super(message);
    this.name = 'EduTechApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl || DEFAULT_API_BASE_URL).trim();
  if (!trimmed) return DEFAULT_API_BASE_URL;
  return trimmed.replace(/\/+$/, '');
}

export interface EduTechApiClientOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  getIdToken: () => Promise<string | null>;
}

export function createEduTechApiClient(options: EduTechApiClientOptions) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchFn: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init));

  async function requestJson<T>(
    path: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; requireAuth?: boolean } = {},
  ): Promise<T> {
    const requireAuth = init.requireAuth ?? true;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (requireAuth) {
      const token = await options.getIdToken();
      if (!token) {
        throw new EduTechApiError('Sign in to access EduTech Ethiopia cloud services.', 401, false);
      }
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetchFn(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const errorObj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
      const message =
        typeof errorObj.error === 'string' && errorObj.error.trim()
          ? errorObj.error
          : `Request failed with status ${response.status}`;
      const retryable = Boolean(errorObj.retryable) || response.status === 429 || response.status >= 500;
      throw new EduTechApiError(message, response.status, retryable);
    }

    return payload as T;
  }

  return {
    baseUrl,

    getHealth(): Promise<HealthResponse> {
      return requestJson<HealthResponse>('/api/health', { requireAuth: false });
    },

    async listUniversities(): Promise<University[]> {
      const data = await requestJson<{ universities: University[] }>('/api/catalog/universities');
      return Array.isArray(data.universities) ? data.universities : [];
    },

    async listCourses(filters?: { universityId?: string; departmentId?: string }): Promise<Course[]> {
      const params = new URLSearchParams();
      if (filters?.universityId) params.set('universityId', filters.universityId);
      if (filters?.departmentId) params.set('departmentId', filters.departmentId);
      const qs = params.toString();
      const data = await requestJson<{ courses: Course[] }>(`/api/catalog/courses${qs ? `?${qs}` : ''}`);
      return Array.isArray(data.courses) ? data.courses : [];
    },

    async listMyEnrollments(): Promise<Enrollment[]> {
      const data = await requestJson<{ enrollments: Enrollment[] }>('/api/catalog/enrollments/me');
      return Array.isArray(data.enrollments) ? data.enrollments : [];
    },

    enrollInCourse(courseId: string, studentName?: string): Promise<{ id: string; courseId: string; status: string }> {
      return requestJson('/api/catalog/enrollments', {
        method: 'POST',
        body: { courseId, ...(studentName ? { studentName } : {}) },
      });
    },

    async listCourseAssignments(courseId: string): Promise<Assignment[]> {
      const data = await requestJson<{ assignments: Assignment[] }>(
        `/api/courses/${encodeURIComponent(courseId)}/assignments`,
      );
      return Array.isArray(data.assignments) ? data.assignments : [];
    },

    askTutor(payload: TutorRequest): Promise<TutorResponse> {
      return requestJson<TutorResponse>('/api/ai/tutor', {
        method: 'POST',
        body: payload,
      });
    },

    generateExam(payload: ExamRequest): Promise<ExamResponse> {
      return requestJson<ExamResponse>('/api/ai/exam', {
        method: 'POST',
        body: payload,
      });
    },

    gradeExam(payload: ExamGradeRequest): Promise<ExamGradeReport> {
      return requestJson<ExamGradeReport>('/api/ai/grade-exam', {
        method: 'POST',
        body: payload,
      });
    },
  };
}

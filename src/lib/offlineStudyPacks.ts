import type {
  Assignment,
  Course,
  Examination,
  LanguageCode,
  LearningMaterial,
  UserRole,
} from '../types/academic';
import { filterExaminationsForQueue } from './academicRules';

export interface OfflineStudyPack {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  courseTitleAm?: string;
  universityName: string;
  departmentName?: string;
  instructorName: string;
  credits: number;
  semester: string;
  savedAt: string;
  materials: LearningMaterial[];
  assignments: Assignment[];
  examinations: Examination[];
  estimatedBytes: number;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const OFFLINE_PACKS_STORAGE_KEY = 'edutech_ethiopia_offline_packs_v1';

function resolveStorage(storage?: KeyValueStorage | null): KeyValueStorage | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function buildOfflineStudyPack(params: {
  course: Course;
  universityName: string;
  departmentName?: string;
  materials: LearningMaterial[];
  assignments: Assignment[];
  examinations: Examination[];
  role: UserRole;
  savedAt?: string;
}): OfflineStudyPack {
  const canManage =
    params.role === 'teacher' || params.role === 'admin' || params.role === 'super_admin';

  const scopedMaterials = params.materials.filter((m) => m.courseId === params.course.id);
  const scopedAssignments = params.assignments.filter(
    (a) => a.courseId === params.course.id && (canManage || a.status === 'published'),
  );
  // Enforce student published-only examination isolation in offline storage
  const scopedExams = filterExaminationsForQueue({
    examinations: params.examinations,
    role: params.role,
    courseId: params.course.id,
  });

  const basePack: Omit<OfflineStudyPack, 'estimatedBytes'> = {
    courseId: params.course.id,
    courseCode: params.course.code,
    courseTitle: params.course.title,
    ...(params.course.titleAm ? { courseTitleAm: params.course.titleAm } : {}),
    universityName: params.universityName,
    ...(params.departmentName ? { departmentName: params.departmentName } : {}),
    instructorName: params.course.instructorName,
    credits: params.course.credits,
    semester: params.course.semester,
    savedAt: params.savedAt || new Date().toISOString(),
    materials: scopedMaterials,
    assignments: scopedAssignments,
    examinations: scopedExams,
  };

  const json = JSON.stringify(basePack);
  return {
    ...basePack,
    estimatedBytes: new TextEncoder().encode(json).length,
  };
}

export function loadOfflineStudyPacks(storage?: KeyValueStorage | null): OfflineStudyPack[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(OFFLINE_PACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is OfflineStudyPack => Boolean(item && typeof item === 'object' && 'courseId' in item))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export function saveOfflineStudyPack(
  pack: OfflineStudyPack,
  storage?: KeyValueStorage | null,
): OfflineStudyPack[] {
  const store = resolveStorage(storage);
  const existing = loadOfflineStudyPacks(store).filter((p) => p.courseId !== pack.courseId);
  const next = [pack, ...existing].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  if (store) {
    store.setItem(OFFLINE_PACKS_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function removeOfflineStudyPack(
  courseId: string,
  storage?: KeyValueStorage | null,
): OfflineStudyPack[] {
  const store = resolveStorage(storage);
  const next = loadOfflineStudyPacks(store).filter((p) => p.courseId !== courseId);
  if (store) {
    store.setItem(OFFLINE_PACKS_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function getOfflineStudyPack(
  courseId: string,
  storage?: KeyValueStorage | null,
): OfflineStudyPack | null {
  return loadOfflineStudyPacks(storage).find((p) => p.courseId === courseId) ?? null;
}

export function formatPackSizeKb(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function exportStudyPackMarkdown(pack: OfflineStudyPack, language: LanguageCode): string {
  const title = language === 'am' && pack.courseTitleAm ? pack.courseTitleAm : pack.courseTitle;
  const lines: string[] = [
    `# ${pack.courseCode} — ${title}`,
    `**${pack.universityName}** · ${pack.instructorName} · ${pack.credits} Credits (${pack.semester})`,
    `Saved for Offline Study: ${pack.savedAt}`,
    '',
    `## Course Materials (${pack.materials.length})`,
    '',
  ];

  for (const mat of pack.materials) {
    const matTitle = language === 'am' && mat.titleAm ? mat.titleAm : mat.title;
    lines.push(`### ${matTitle} (${mat.type.replace('_', ' ')}, ${mat.pageCount}p)`);
    lines.push(mat.contentText);
    lines.push('');
  }

  if (pack.assignments.length > 0) {
    lines.push(`## Published Assignments (${pack.assignments.length})`, '');
    for (const assign of pack.assignments) {
      lines.push(`- **${assign.title}** (Due: ${assign.dueDateIso}, Max: ${assign.maxPoints} pts)`);
      lines.push(`  ${assign.instructions}`);
    }
    lines.push('');
  }

  if (pack.examinations.length > 0) {
    lines.push(`## Practice Examinations (${pack.examinations.length})`, '');
    for (const exam of pack.examinations) {
      lines.push(`### ${exam.title} (${exam.difficulty})`);
      exam.questions.forEach((q, idx) => {
        lines.push(`${idx + 1}. ${q.prompt}`);
        q.options.forEach((opt) => lines.push(`   - ${opt}`));
        lines.push(`   *Answer:* ${q.correctAnswer}`);
        if (q.explanation) lines.push(`   *Explanation:* ${q.explanation}`);
      });
      lines.push('');
    }
  }

  return lines.join('\n');
}

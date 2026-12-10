import type { Conversation, LanguageCode, TutorMessage } from '../types/academic';
import { getLocaleTag, pickLocalized } from './i18n';
import type { KeyValueStorage } from './offlineStudyPacks';

export interface LocalConversationThread {
  id: string;
  courseId: string;
  universityId: string;
  agentType: Conversation['agentType'];
  language: LanguageCode;
  title: string;
  messages: TutorMessage[];
  createdAt: string;
  updatedAt: string;
}

const LOCAL_THREAD_STORAGE_PREFIX = 'edutech_et_tutor_threads_v1';
const MAX_LOCAL_THREADS_PER_COURSE = 15;
const MAX_LOCAL_MESSAGES_PER_THREAD = 60;

function getDefaultStorage(): KeyValueStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

export function extractTimestampMs(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (raw instanceof Date) {
    return raw.getTime();
  }
  if (typeof raw === 'object') {
    const obj = raw as { seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export function deriveConversationTitle(
  firstPrompt: string,
  courseCode: string,
  language: LanguageCode,
): string {
  const cleaned = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return pickLocalized(language, {
      en: `${courseCode} Study Session`,
      am: `${courseCode} የጥናት ክፍለ ጊዜ`,
      om: `Qorannoo ${courseCode}`,
      ti: `መጽናዕቲ ${courseCode}`,
    });
  }
  if (cleaned.length <= 68) {
    return cleaned;
  }
  return `${cleaned.slice(0, 65).trimEnd()}...`;
}

export function isGenericConversationTitle(title: string, courseCode: string): boolean {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === 'course ai tutor' || normalized === 'new study session') return true;
  if (normalized === 'አዲስ የጥናት ክፍለ ጊዜ' || normalized === 'ሓድሽ ዕላል' || normalized === 'haasa’a haaraa') return true;
  if (
    normalized.startsWith(`${courseCode.toLowerCase()}:`) ||
    normalized.startsWith(`${courseCode.toLowerCase()} study session`) ||
    normalized.startsWith(`qorannoo ${courseCode.toLowerCase()}`) ||
    normalized.startsWith(`መጽናዕቲ ${courseCode.toLowerCase()}`)
  ) {
    return true;
  }
  if (normalized.startsWith(`${courseCode.toLowerCase()} የጥናት`)) {
    return true;
  }
  return false;
}

export function sortConversationsNewestFirst<
  T extends Pick<Conversation, 'id' | 'updatedAt' | 'createdAt'>,
>(threads: T[]): T[] {
  return [...threads].sort((a, b) => {
    const aMs = extractTimestampMs(a.updatedAt) || extractTimestampMs(a.createdAt);
    const bMs = extractTimestampMs(b.updatedAt) || extractTimestampMs(b.createdAt);
    if (bMs !== aMs) return bMs - aMs;
    return b.id.localeCompare(a.id);
  });
}

export function formatConversationTimestamp(raw: unknown, language: LanguageCode): string {
  const ms = extractTimestampMs(raw);
  if (!ms) {
    return pickLocalized(language, {
      en: 'Just now',
      am: 'አሁን',
      om: 'Amma',
      ti: 'ሕጂ',
    });
  }
  try {
    return new Date(ms).toLocaleDateString(getLocaleTag(language), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function exportConversationMarkdown(params: {
  courseCode: string;
  courseTitle: string;
  conversationTitle: string;
  messages: TutorMessage[];
  language: LanguageCode;
}): string {
  const lines: string[] = [
    `# ${params.courseCode}: ${params.courseTitle}`,
    `**Session:** ${params.conversationTitle}`,
    `**Exported:** ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ];

  const nonWelcome = params.messages.filter((m) => m.id !== 'welcome');
  const targetMessages = nonWelcome.length > 0 ? nonWelcome : params.messages;

  for (const msg of targetMessages) {
    const speaker =
      msg.sender === 'user'
        ? pickLocalized(params.language, {
            en: 'Student',
            am: 'ተማሪ',
            om: 'Barataa',
            ti: 'ተምሃራይ',
          })
        : msg.agentUsed || 'AI Tutor Agent';
    lines.push(`### ${speaker}`);
    if (msg.evaluationStatus && msg.sender === 'assistant') {
      lines.push(`*Evaluation: ${msg.evaluationStatus}*`);
    }
    lines.push('');
    lines.push(msg.content);
    if (msg.citations && msg.citations.length > 0) {
      lines.push('');
      lines.push(`> Sources: ${msg.citations.join(' · ')}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function threadStorageKey(uid: string, courseId: string): string {
  return `${LOCAL_THREAD_STORAGE_PREFIX}_${uid}_${courseId}`;
}

export function loadLocalConversationThreads(
  uid: string,
  courseId: string,
  storage: KeyValueStorage | null = getDefaultStorage(),
): LocalConversationThread[] {
  if (!storage || !uid || !courseId) return [];
  try {
    const raw = storage.getItem(threadStorageKey(uid, courseId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is LocalConversationThread =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        Array.isArray(item.messages),
    );
    return sortConversationsNewestFirst(valid);
  } catch {
    return [];
  }
}

export function saveLocalConversationThread(
  uid: string,
  thread: LocalConversationThread,
  storage: KeyValueStorage | null = getDefaultStorage(),
): LocalConversationThread[] {
  const sanitized: LocalConversationThread = {
    ...thread,
    title: thread.title.trim().slice(0, 160) || 'Study Session',
    messages: thread.messages.slice(-MAX_LOCAL_MESSAGES_PER_THREAD),
    updatedAt: thread.updatedAt || new Date().toISOString(),
  };
  const existing = loadLocalConversationThreads(uid, thread.courseId, storage).filter(
    (t) => t.id !== sanitized.id,
  );
  const next = sortConversationsNewestFirst([sanitized, ...existing]).slice(
    0,
    MAX_LOCAL_THREADS_PER_COURSE,
  );
  if (storage) {
    try {
      storage.setItem(threadStorageKey(uid, thread.courseId), JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function deleteLocalConversationThread(
  uid: string,
  courseId: string,
  threadId: string,
  storage: KeyValueStorage | null = getDefaultStorage(),
): LocalConversationThread[] {
  const next = loadLocalConversationThreads(uid, courseId, storage).filter(
    (t) => t.id !== threadId,
  );
  if (storage) {
    try {
      storage.setItem(threadStorageKey(uid, courseId), JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

import type { LanguageCode, TutorMessage } from '../types/academic';
import { pickLocalized } from './i18n';
import type { KeyValueStorage } from './offlineStudyPacks';

export type StudyGraphNode = 'diagnose' | 'explain' | 'practice' | 'review';

export const STUDY_GRAPH_NODES: StudyGraphNode[] = ['diagnose', 'explain', 'practice', 'review'];

export interface AgentCheckpointState {
  threadId: string;
  courseId: string;
  currentStep: StudyGraphNode;
  activeAgent: string;
  coveredConcepts: string[];
  nextStudyAction: string;
  rollingSummary: string;
  turnCount: number;
  updatedAt: string;
}

const CHECKPOINT_STORAGE_PREFIX = 'edutech_agent_checkpoint_v1';

function checkpointStorageKey(uid: string, courseId: string): string {
  const safeUid = (uid || 'preview_guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeCourse = (courseId || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${CHECKPOINT_STORAGE_PREFIX}_${safeUid}_${safeCourse}`;
}

function resolveStorage(storage?: KeyValueStorage | null): KeyValueStorage | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function cleanSnippet(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function createInitialCheckpoint(
  uid: string,
  courseId: string,
  language: LanguageCode = 'en',
): AgentCheckpointState {
  return {
    threadId: `${uid || 'preview_guest'}_${courseId}`,
    courseId,
    currentStep: 'diagnose',
    activeAgent: 'AI Tutor Agent',
    coveredConcepts: [],
    nextStudyAction: pickLocalized(language, {
      en: 'Ask a foundational concept question to diagnose your baseline understanding',
      am: 'መሠረታዊ ጽንሰ-ሀሳብ ይጠይቁ ወይም የመረዳት ደረጃዎን ያረጋግጡ',
      om: 'Hubannoo bu’uuraa kee mirkaneessuuf gaaffii yaad-rimee gaafadhu',
      ti: 'መሰረታዊ ርድኢትካ ንምፍታሽ ናይ መጀመርታ ሕቶ ሕተት',
    }),
    rollingSummary: '',
    turnCount: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function sanitizeCheckpointState(
  raw: unknown,
  fallbackCourseId: string,
  fallbackUid = 'student',
): AgentCheckpointState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawStep = obj.currentStep;
  const currentStep: StudyGraphNode =
    rawStep === 'diagnose' || rawStep === 'explain' || rawStep === 'practice' || rawStep === 'review'
      ? rawStep
      : 'diagnose';

  const concepts = Array.isArray(obj.coveredConcepts)
    ? Array.from(
        new Set(
          obj.coveredConcepts
            .map((c) => cleanSnippet(c, 64))
            .filter((c) => c.length >= 2),
        ),
      ).slice(0, 8)
    : [];

  const turnCountRaw = Number(obj.turnCount);
  const turnCount = Number.isFinite(turnCountRaw) ? Math.max(0, Math.min(500, Math.round(turnCountRaw))) : 0;

  return {
    threadId: cleanSnippet(obj.threadId, 160) || `${fallbackUid}_${fallbackCourseId}`,
    courseId: cleanSnippet(obj.courseId, 128) || fallbackCourseId,
    currentStep,
    activeAgent: cleanSnippet(obj.activeAgent, 80) || 'AI Tutor Agent',
    coveredConcepts: concepts,
    nextStudyAction: cleanSnippet(obj.nextStudyAction, 180),
    rollingSummary: cleanSnippet(obj.rollingSummary, 360),
    turnCount,
    updatedAt: cleanSnippet(obj.updatedAt, 40) || new Date().toISOString(),
  };
}

function determineNextStep(params: {
  prevStep: StudyGraphNode;
  turnCount: number;
  userQuery: string;
  requestedStep?: StudyGraphNode;
}): StudyGraphNode {
  if (params.requestedStep) return params.requestedStep;
  const q = params.userQuery.toLowerCase();
  if (/quiz|practice|exercise|example|solve|test me|ምሳሌ|ልምምድ|ፈተና|shaakala|fakkeenya|qormaata|ኣብነት/.test(q)) {
    return 'practice';
  }
  if (/review|summarize|recap|exam prep|ከልስ|ማጠቃለያ|ክለሳ|cuunfaa|irra deeb|ክልሰ|ማጠቃለሊ/.test(q)) {
    return 'review';
  }
  if (/explain|what is|how does|why|አብራራ|ምንድን|ibsi|maali|ኣብርህ|እንታይ/.test(q) && params.prevStep === 'diagnose') {
    return 'explain';
  }

  if (params.turnCount <= 1) return 'explain';
  if (params.turnCount === 2) return 'practice';
  if (params.turnCount >= 3) return 'review';
  return params.prevStep;
}

export function extractConceptsFromTurn(params: {
  userQuery: string;
  citations?: string[];
  existingConcepts: string[];
}): string[] {
  const collected = [...params.existingConcepts];
  for (const cite of params.citations || []) {
    const cleaned = cleanSnippet(cite.replace(/\[Page \d+\]/i, ''), 48);
    if (cleaned.length >= 3 && !collected.includes(cleaned)) {
      collected.push(cleaned);
    }
  }
  const cleanQuery = cleanSnippet(params.userQuery, 60);
  if (cleanQuery.length >= 6 && collected.length < 8) {
    const conciseTopic = cleanQuery
      .replace(/^(what is|explain|how does|walk me through|tell me about)\s+/i, '')
      .replace(/[?.!]+$/, '')
      .trim()
      .slice(0, 44);
    if (conciseTopic.length >= 4 && !collected.some((c) => c.toLowerCase() === conciseTopic.toLowerCase())) {
      collected.push(conciseTopic);
    }
  }
  return collected.slice(-8);
}

export function advanceAgentCheckpoint(
  prev: AgentCheckpointState,
  params: {
    userQuery: string;
    assistantAnswer: string;
    agentUsed?: string;
    citations?: string[];
    followUpPrompts?: string[];
    requestedStep?: StudyGraphNode;
    language?: LanguageCode;
  },
): AgentCheckpointState {
  const nextTurn = prev.turnCount + 1;
  const currentStep = determineNextStep({
    prevStep: prev.currentStep,
    turnCount: nextTurn,
    userQuery: params.userQuery,
    requestedStep: params.requestedStep,
  });

  const coveredConcepts = extractConceptsFromTurn({
    userQuery: params.userQuery,
    citations: params.citations,
    existingConcepts: prev.coveredConcepts,
  });

  const turnSnippet = cleanSnippet(params.userQuery, 90);
  const answerSnippet = cleanSnippet(params.assistantAnswer, 140);
  const combinedSummary = [prev.rollingSummary, `T${nextTurn}: ${turnSnippet} -> ${answerSnippet}`]
    .filter(Boolean)
    .join(' | ');
  const rollingSummary =
    combinedSummary.length > 360 ? combinedSummary.slice(combinedSummary.length - 360) : combinedSummary;

  const lang = params.language ?? 'en';
  const defaultNextByStep: Record<StudyGraphNode, string> = {
    diagnose: pickLocalized(lang, {
      en: 'Verify foundational terminology before deep dive',
      am: 'መሠረታዊ ጽንሰ-ሀሳቡን በአጭሩ ያረጋግጡ',
      om: 'Gadi fageenyaan dura jechoota bu’uuraa mirkaneessi',
      ti: 'ቅድሚ ዓሚቕ ምጽናዕ መሰረታዊ ቃላት ኣረጋግጽ',
    }),
    explain: pickLocalized(lang, {
      en: 'Apply this concept with a worked university example',
      am: 'በምሳሌ ወይም በልምምድ ጥያቄ ይሞክሩ',
      om: 'Yaad-rimee kana fakkeenya yuunivarsiitiin shaakali',
      ti: 'ነዚ ሓሳብ ብኣብነት ወይ ብልምምድ ሕቶ ፈትኖ',
    }),
    practice: pickLocalized(lang, {
      en: 'Consolidate into an exam readiness review',
      am: 'የተማሩትን ለፈተና ክለሳ ያጠቃልሉ',
      om: 'Kan baratte qophii qormaataatiif cuunfi',
      ti: 'ዝተማሃርካዮ ንምድላው ፈተና ኣጠቓልል',
    }),
    review: pickLocalized(lang, {
      en: 'Attempt the Practice Exam tab to verify mastery',
      am: 'በልምምድ ፈተና ብቃትዎን ይፈትሹ',
      om: 'Dandeettii kee mirkaneessuuf qormaata shaakalaa fudhadhu',
      ti: 'ብቕዓትካ ንምርግጋጽ ናይ ልምምድ ፈተና ፈትን',
    }),
  };

  const nextStudyAction =
    cleanSnippet(params.followUpPrompts?.[0], 140) || defaultNextByStep[currentStep];

  return {
    threadId: prev.threadId,
    courseId: prev.courseId,
    currentStep,
    activeAgent: cleanSnippet(params.agentUsed, 80) || prev.activeAgent || 'AI Tutor Agent',
    coveredConcepts,
    nextStudyAction,
    rollingSummary,
    turnCount: nextTurn,
    updatedAt: new Date().toISOString(),
  };
}

export function buildCheckpointPromptContext(checkpoint: AgentCheckpointState | null | undefined): string {
  if (!checkpoint || checkpoint.turnCount === 0) return '';
  return [
    `CHECKPOINT_THREAD: ${checkpoint.threadId}`,
    `CURRENT_STUDY_NODE: ${checkpoint.currentStep}`,
    `COMPLETED_TURNS: ${checkpoint.turnCount}`,
    checkpoint.coveredConcepts.length > 0
      ? `COVERED_CONCEPTS: ${checkpoint.coveredConcepts.join(', ')}`
      : '',
    checkpoint.rollingSummary ? `PRIOR_SESSION_SUMMARY: ${checkpoint.rollingSummary}` : '',
    checkpoint.nextStudyAction ? `PLANNED_NEXT_STEP: ${checkpoint.nextStudyAction}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function reconstructCheckpointFromMessages(
  uid: string,
  courseId: string,
  messages: TutorMessage[],
  language: LanguageCode = 'en',
): AgentCheckpointState {
  let state = createInitialCheckpoint(uid, courseId, language);
  let lastUser = '';
  for (const msg of messages) {
    if (msg.id === 'welcome') continue;
    if (msg.sender === 'user') {
      lastUser = msg.content;
    } else if (msg.sender === 'assistant' && lastUser) {
      state = advanceAgentCheckpoint(state, {
        userQuery: lastUser,
        assistantAnswer: msg.content,
        agentUsed: msg.agentUsed,
        citations: msg.citations,
        followUpPrompts: msg.followUpPrompts,
        language,
      });
      lastUser = '';
    }
  }
  return state;
}

export function loadAgentCheckpoint(
  uid: string,
  courseId: string,
  language: LanguageCode = 'en',
  storage?: KeyValueStorage | null,
): AgentCheckpointState {
  const store = resolveStorage(storage);
  if (!store) return createInitialCheckpoint(uid, courseId, language);
  try {
    const raw = store.getItem(checkpointStorageKey(uid, courseId));
    if (!raw) return createInitialCheckpoint(uid, courseId, language);
    const parsed = sanitizeCheckpointState(JSON.parse(raw), courseId, uid);
    return parsed ?? createInitialCheckpoint(uid, courseId, language);
  } catch {
    return createInitialCheckpoint(uid, courseId, language);
  }
}

export function saveAgentCheckpoint(
  uid: string,
  state: AgentCheckpointState,
  storage?: KeyValueStorage | null,
): AgentCheckpointState {
  const store = resolveStorage(storage);
  if (store) {
    store.setItem(checkpointStorageKey(uid, state.courseId), JSON.stringify(state));
  }
  return state;
}

export function resetAgentCheckpoint(
  uid: string,
  courseId: string,
  language: LanguageCode = 'en',
  storage?: KeyValueStorage | null,
): AgentCheckpointState {
  const store = resolveStorage(storage);
  const fresh = createInitialCheckpoint(uid, courseId, language);
  if (store) {
    store.removeItem(checkpointStorageKey(uid, courseId));
  }
  return fresh;
}

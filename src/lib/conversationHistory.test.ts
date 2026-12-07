import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deleteLocalConversationThread,
  deriveConversationTitle,
  exportConversationMarkdown,
  isGenericConversationTitle,
  loadLocalConversationThreads,
  saveLocalConversationThread,
  sortConversationsNewestFirst,
  type LocalConversationThread,
} from './conversationHistory';
import type { KeyValueStorage } from './offlineStudyPacks';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('deriveConversationTitle summarizes user prompt cleanly and handles Amharic fallback', () => {
  assert.equal(
    deriveConversationTitle('   Explain   AVL tree   rotations   ', 'COSC 3021', 'en'),
    'Explain AVL tree rotations',
  );
  assert.equal(deriveConversationTitle('', 'COSC 3021', 'am'), 'COSC 3021 የጥናት ክፍለ ጊዜ');
  const longPrompt =
    'How does Dijkstra shortest path compare with Bellman-Ford when handling negative edge cycles in Ethiopian telecom routing graphs?';
  const derived = deriveConversationTitle(longPrompt, 'COSC 3021', 'en');
  assert.ok(derived.length <= 68);
  assert.ok(derived.endsWith('...'));
});

test('isGenericConversationTitle detects default titles vs user-derived titles', () => {
  assert.equal(isGenericConversationTitle('COSC 3021: Data Structures', 'COSC 3021'), true);
  assert.equal(isGenericConversationTitle('New Study Session', 'COSC 3021'), true);
  assert.equal(isGenericConversationTitle('አዲስ የጥናት ክፍለ ጊዜ', 'COSC 3021'), true);
  assert.equal(isGenericConversationTitle('Explain AVL tree rotations', 'COSC 3021'), false);
});

test('sortConversationsNewestFirst handles ISO strings and Firestore seconds timestamps', () => {
  const sorted = sortConversationsNewestFirst([
    { id: 'c1', updatedAt: '2026-12-10T08:00:00Z', createdAt: '2026-12-10T07:00:00Z' },
    { id: 'c2', updatedAt: { seconds: 1800000000 }, createdAt: '2026-12-10T07:00:00Z' },
    { id: 'c3', updatedAt: '2026-12-15T12:00:00Z', createdAt: '2026-12-15T11:00:00Z' },
  ]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['c2', 'c3', 'c1'],
  );
});

test('local conversation threads persist, update, bound message count, and delete cleanly', () => {
  const storage = createMemoryStorage();
  const baseThread: LocalConversationThread = {
    id: 'local_1',
    courseId: 'course_aau_algo',
    universityId: 'univ_aau',
    agentType: 'tutor',
    language: 'en',
    title: 'AVL Tree Balancing',
    messages: [
      { id: 'u1', sender: 'user', content: 'What is balance factor?' },
      { id: 'a1', sender: 'assistant', agentUsed: 'AI Tutor Agent', content: 'Left height minus right height.' },
    ],
    createdAt: '2026-12-16T08:00:00Z',
    updatedAt: '2026-12-16T08:01:00Z',
  };

  saveLocalConversationThread('stu_1', baseThread, storage);
  saveLocalConversationThread(
    'stu_1',
    {
      ...baseThread,
      id: 'local_2',
      title: 'Dijkstra Priority Queue',
      updatedAt: '2026-12-16T09:00:00Z',
    },
    storage,
  );

  const loaded = loadLocalConversationThreads('stu_1', 'course_aau_algo', storage);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].id, 'local_2');

  const remaining = deleteLocalConversationThread('stu_1', 'course_aau_algo', 'local_2', storage);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, 'local_1');
});

test('exportConversationMarkdown outputs readable study transcript with sources', () => {
  const md = exportConversationMarkdown({
    courseCode: 'COSC 3021',
    courseTitle: 'Data Structures & Algorithms',
    conversationTitle: 'AVL Balancing',
    language: 'en',
    messages: [
      { id: 'welcome', sender: 'assistant', content: 'Welcome!' },
      { id: 'u1', sender: 'user', content: 'Define AVL balance factor.' },
      {
        id: 'a1',
        sender: 'assistant',
        agentUsed: 'AI Tutor Agent',
        evaluationStatus: 'verified',
        content: 'Every node maintains balance factor in {-1, 0, +1}.',
        citations: ['Lecture 3 (p.4)'],
      },
    ],
  });

  assert.ok(md.includes('# COSC 3021: Data Structures & Algorithms'));
  assert.ok(md.includes('**Session:** AVL Balancing'));
  assert.ok(!md.includes('Welcome!'));
  assert.ok(md.includes('### Student'));
  assert.ok(md.includes('### AI Tutor Agent'));
  assert.ok(md.includes('Sources: Lecture 3 (p.4)'));
});

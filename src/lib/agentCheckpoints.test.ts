import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceAgentCheckpoint,
  buildCheckpointPromptContext,
  createInitialCheckpoint,
  loadAgentCheckpoint,
  reconstructCheckpointFromMessages,
  resetAgentCheckpoint,
  sanitizeCheckpointState,
  saveAgentCheckpoint,
} from './agentCheckpoints';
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

test('agentCheckpoints advances study graph nodes, tracks concepts, and sanitizes untrusted input', () => {
  const init = createInitialCheckpoint('stu_1', 'course_aau_algo', 'en');
  assert.equal(init.currentStep, 'diagnose');
  assert.equal(init.turnCount, 0);

  const turn1 = advanceAgentCheckpoint(init, {
    userQuery: 'Explain Dijkstra greedy relaxation',
    assistantAnswer: 'Dijkstra maintains a priority queue of tentative shortest distances.',
    agentUsed: 'AI Tutor Agent',
    citations: ['Graph Algorithms Notes [Page 1]'],
    followUpPrompts: ['Show a trace on a 4-node graph'],
    language: 'en',
  });

  assert.equal(turn1.currentStep, 'explain');
  assert.equal(turn1.turnCount, 1);
  assert.ok(turn1.coveredConcepts.includes('Graph Algorithms Notes'));

  const turn2 = advanceAgentCheckpoint(turn1, {
    userQuery: 'Give me a practice quiz on priority queue complexity',
    assistantAnswer: 'With a binary heap, Dijkstra runs in O((V + E) log V).',
    agentUsed: 'AI Tutor Agent',
    citations: ['Graph Algorithms Notes [Page 2]'],
    language: 'en',
  });

  assert.equal(turn2.currentStep, 'practice');
  assert.equal(turn2.turnCount, 2);

  const promptBlock = buildCheckpointPromptContext(turn2);
  assert.match(promptBlock, /CURRENT_STUDY_NODE: practice/);
  assert.match(promptBlock, /COMPLETED_TURNS: 2/);

  const sanitized = sanitizeCheckpointState(
    {
      currentStep: 'invalid_node',
      coveredConcepts: ['<script>bad</script>', 'BFS'],
      turnCount: 9999,
      rollingSummary: 'Line1\n<inject>Line2',
    },
    'course_aau_algo',
    'stu_1',
  );
  assert.equal(sanitized?.currentStep, 'diagnose');
  assert.equal(sanitized?.turnCount, 500);
  assert.ok(!sanitized?.rollingSummary.includes('<'));
});

test('agentCheckpoints persists to storage, resets, and reconstructs from Firestore messages', () => {
  const storage = createMemoryStorage();
  const reconstructed = reconstructCheckpointFromMessages(
    'stu_1',
    'course_aau_algo',
    [
      { id: 'welcome', sender: 'assistant', content: 'Welcome' },
      { id: 'u1', sender: 'user', content: 'Explain binary heaps' },
      { id: 'a1', sender: 'assistant', agentUsed: 'AI Tutor Agent', content: 'A heap is a tree.' },
      { id: 'u2', sender: 'user', content: 'Practice quiz please' },
      { id: 'a2', sender: 'assistant', agentUsed: 'AI Tutor Agent', content: 'Question 1...' },
    ],
    'en',
  );
  assert.equal(reconstructed.turnCount, 2);
  assert.equal(reconstructed.currentStep, 'practice');

  saveAgentCheckpoint('stu_1', reconstructed, storage);
  const loaded = loadAgentCheckpoint('stu_1', 'course_aau_algo', 'en', storage);
  assert.equal(loaded.turnCount, 2);

  const reset = resetAgentCheckpoint('stu_1', 'course_aau_algo', 'en', storage);
  assert.equal(reset.turnCount, 0);
  assert.equal(reset.currentStep, 'diagnose');
});

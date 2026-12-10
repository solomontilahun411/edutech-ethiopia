import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosineSimilarity,
  extractBilingualKeywords,
  hybridRankMaterialChunks,
  rankMaterialChunks,
  splitMaterialIntoChunks,
} from './chunking';
import type { MaterialChunk } from '../types/academic';

test('extractBilingualKeywords captures English and Amharic tokens capped at 20', () => {
  const text = 'Dijkstra shortest path graph algorithm ዲይክስትራ አልጎሪዝም ግራፍ graph graph';
  const keywords = extractBilingualKeywords(text, 20);
  assert.ok(keywords.includes('graph'));
  assert.ok(keywords.includes('dijkstra'));
  assert.ok(keywords.includes('ዲይክስትራ'));
  assert.ok(keywords.length <= 20);
});

test('splitMaterialIntoChunks generates deterministic page-mapped chunks within Firestore limits', () => {
  const longText = Array.from({ length: 40 }, (_, i) =>
    `Section ${i + 1}: Dynamic programming and optimal substructure in Ethiopian university computer science courses.`,
  ).join('\n');

  const chunks = splitMaterialIntoChunks(
    {
      id: 'mat_algo_1',
      courseId: 'course_aau_algo',
      universityId: 'univ_aau',
      contentText: longText,
      pageCount: 10,
      authorUid: 'tea_1',
    },
    { chunkSize: 500, overlap: 80 },
  );

  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0].id, 'mat_algo_1_chunk_0');
  assert.equal(chunks[0].chunkIndex, 0);
  assert.equal(chunks[0].pageNumber, 1);
  assert.ok(chunks[chunks.length - 1].pageNumber <= 10);

  for (const chunk of chunks) {
    assert.ok(chunk.content.length >= 1 && chunk.content.length <= 2500);
    assert.ok(chunk.keywords.length <= 20);
  }
});

test('rankMaterialChunks enforces strict courseId isolation', () => {
  const chunks: MaterialChunk[] = [
    {
      id: 'c1_chunk_0',
      materialId: 'm1',
      courseId: 'course_1',
      universityId: 'univ_aau',
      chunkIndex: 0,
      pageNumber: 2,
      content: 'AVL trees perform rotations to stay balanced.',
      keywords: ['avl', 'trees', 'balanced'],
      authorUid: 't1',
    },
    {
      id: 'c2_chunk_0',
      materialId: 'm2',
      courseId: 'course_2',
      universityId: 'univ_ju',
      chunkIndex: 0,
      pageNumber: 1,
      content: 'AVL trees secret exam key.',
      keywords: ['avl', 'trees', 'secret', 'exam'],
      authorUid: 't2',
    },
  ];

  const ranked = rankMaterialChunks({
    query: 'AVL trees exam',
    chunks,
    courseId: 'course_1',
  });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].courseId, 'course_1');
  assert.equal(ranked[0].id, 'c1_chunk_0');
});

test('cosineSimilarity and hybridRankMaterialChunks prioritize semantically matching chunks within course', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 100), 100);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 0], [1, 0, 1]), 0);

  const chunks: MaterialChunk[] = [
    {
      id: 'chunk_a',
      materialId: 'm1',
      courseId: 'course_aau',
      universityId: 'univ_aau',
      chunkIndex: 0,
      pageNumber: 1,
      content: 'Asymptotic notation bounds upper runtime complexity.',
      keywords: ['asymptotic', 'notation', 'complexity'],
      authorUid: 't1',
    },
    {
      id: 'chunk_b',
      materialId: 'm1',
      courseId: 'course_aau',
      universityId: 'univ_aau',
      chunkIndex: 1,
      pageNumber: 4,
      content: 'Graph pathfinding with non-negative edge weights uses priority queues.',
      keywords: ['graph', 'priority', 'queues'],
      authorUid: 't1',
    },
    {
      id: 'chunk_other_course',
      materialId: 'm2',
      courseId: 'course_ju',
      universityId: 'univ_ju',
      chunkIndex: 0,
      pageNumber: 1,
      content: 'Shortest route optimization in networks.',
      keywords: ['shortest', 'route'],
      authorUid: 't2',
    },
  ];

  const embeddings = new Map<string, number[]>([
    ['chunk_a', [0.1, 0.9]],
    ['chunk_b', [0.98, 0.05]],
    ['chunk_other_course', [1, 0]],
  ]);

  // Query has zero exact lexical overlap with chunk_b ("shortest route optimization"),
  // so semantic vector similarity must surface chunk_b first while excluding course_ju.
  const ranked = hybridRankMaterialChunks({
    query: 'shortest route optimization',
    queryEmbedding: [0.99, 0.02],
    chunks,
    chunkEmbeddings: embeddings,
    courseId: 'course_aau',
    limit: 2,
  });

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].chunk.id, 'chunk_b');
  assert.ok(ranked[0].semanticScore > 0.95);
  assert.ok(ranked.every((r) => r.chunk.courseId === 'course_aau'));
});

test('splitMaterialIntoChunks resolves explicit [Slide N] and [Page N] markers accurately', () => {
  const slide1 = `[Slide 1]\n${'Introduction to relational algebra and schema design. '.repeat(8)}`;
  const slide3 = `[Slide 3]\n${'Boyce-Codd Normal Form decomposition and lossless join properties. '.repeat(8)}`;
  const chunks = splitMaterialIntoChunks(
    {
      id: 'mat_slides_1',
      courseId: 'course_db',
      universityId: 'univ_aau',
      contentText: `${slide1}\n\n${slide3}`,
      pageCount: 5,
      authorUid: 'tea_1',
    },
    { chunkSize: 380, overlap: 40 },
  );

  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].pageNumber, 1);
  const bcnfChunk = chunks.find((c) => c.content.includes('Boyce-Codd'));
  assert.ok(bcnfChunk);
  assert.equal(bcnfChunk.pageNumber, 3);
});

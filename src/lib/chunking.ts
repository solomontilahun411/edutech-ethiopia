import type { LearningMaterial, MaterialChunk } from '../types/academic';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'into', 'your', 'have', 'has', 'had', 'will', 'can', 'not', 'but', 'all',
  'use', 'using', 'used', 'about', 'which', 'when', 'where', 'what', 'how',
]);

export function extractBilingualKeywords(text: string, maxKeywords = 20): string[] {
  const rawTokens = text
    .toLowerCase()
    .split(/[^a-z0-9\u1200-\u137f_-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const counts = new Map<string, number>();
  for (const token of rawTokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, Math.min(20, maxKeywords)))
    .map(([token]) => token.slice(0, 48));
}

export function splitMaterialIntoChunks(
  material: Pick<LearningMaterial, 'id' | 'courseId' | 'universityId' | 'contentText' | 'pageCount' | 'authorUid'>,
  options?: { chunkSize?: number; overlap?: number },
): Omit<MaterialChunk, 'createdAt'>[] {
  const chunkSize = Math.max(200, Math.min(2000, options?.chunkSize ?? 900));
  const overlap = Math.max(0, Math.min(Math.floor(chunkSize / 3), options?.overlap ?? 120));
  const cleanText = material.contentText.replace(/\u0000/g, '').trim();
  if (!cleanText) return [];

  const totalPages = Math.max(1, Math.min(500, Math.round(material.pageCount || 1)));
  const totalLen = cleanText.length;
  const chunks: Omit<MaterialChunk, 'createdAt'>[] = [];

  let cursor = 0;
  let chunkIndex = 0;
  while (cursor < totalLen && chunkIndex < 50) {
    let end = Math.min(totalLen, cursor + chunkSize);
    if (end < totalLen) {
      const nextBreak = cleanText.lastIndexOf('\n', end);
      const nextSpace = cleanText.lastIndexOf(' ', end);
      const breakPoint = Math.max(nextBreak, nextSpace);
      if (breakPoint > cursor + Math.floor(chunkSize * 0.6)) {
        end = breakPoint;
      }
    }

    const slice = cleanText.slice(cursor, end).trim().slice(0, 2500);
    if (slice.length > 0) {
      const progressRatio = cursor / Math.max(1, totalLen);
      const pageNumber = Math.max(1, Math.min(totalPages, Math.floor(progressRatio * totalPages) + 1));
      chunks.push({
        id: `${material.id}_chunk_${chunkIndex}`,
        materialId: material.id,
        courseId: material.courseId,
        universityId: material.universityId,
        chunkIndex,
        pageNumber,
        content: slice,
        keywords: extractBilingualKeywords(slice, 20),
        authorUid: material.authorUid,
      });
      chunkIndex++;
    }

    if (end >= totalLen) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }

  return chunks;
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-12) return 0;
  const sim = dot / denom;
  return Math.max(-1, Math.min(1, sim));
}

export interface ScoredMaterialChunk {
  chunk: MaterialChunk;
  score: number;
  semanticScore: number;
  lexicalScore: number;
}

export function hybridRankMaterialChunks(params: {
  query: string;
  queryEmbedding?: number[];
  chunks: MaterialChunk[];
  chunkEmbeddings?: Map<string, number[]>;
  courseId: string;
  limit?: number;
}): ScoredMaterialChunk[] {
  const scoped = params.chunks.filter((c) => c.courseId === params.courseId);
  const queryTokens = extractBilingualKeywords(params.query, 15);
  const maxLexicalDenominator = Math.max(1, queryTokens.length * 5);
  const hasQueryEmbedding = Array.isArray(params.queryEmbedding) && params.queryEmbedding.length > 0;

  const scored: ScoredMaterialChunk[] = scoped.map((chunk) => {
    const contentLower = chunk.content.toLowerCase();
    const keywordSet = new Set(chunk.keywords.map((k) => k.toLowerCase()));
    let rawLexical = 0;
    for (const token of queryTokens) {
      if (keywordSet.has(token)) rawLexical += 3;
      if (contentLower.includes(token)) rawLexical += 2;
    }
    const lexicalScore = queryTokens.length > 0 ? Math.min(1, rawLexical / maxLexicalDenominator) : 0;

    const chunkVec = hasQueryEmbedding ? params.chunkEmbeddings?.get(chunk.id) : undefined;
    const hasSemantic = Boolean(hasQueryEmbedding && chunkVec && chunkVec.length === params.queryEmbedding!.length);
    const semanticScore = hasSemantic
      ? Math.max(0, Math.min(1, cosineSimilarity(params.queryEmbedding!, chunkVec!)))
      : 0;

    const score = hasSemantic
      ? Number((0.7 * semanticScore + 0.3 * lexicalScore).toFixed(4))
      : Number(lexicalScore.toFixed(4));

    return {
      chunk,
      score,
      semanticScore: Number(semanticScore.toFixed(4)),
      lexicalScore: Number(lexicalScore.toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score || a.chunk.chunkIndex - b.chunk.chunkIndex);
  return scored.slice(0, params.limit ?? 5);
}

export function rankMaterialChunks(params: {
  query: string;
  chunks: MaterialChunk[];
  courseId: string;
  limit?: number;
}): MaterialChunk[] {
  return hybridRankMaterialChunks(params).map((item) => item.chunk);
}

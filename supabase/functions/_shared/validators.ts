/**
 * Lazy Notes — YouTube URL Validator, Timestamp Formatter & AI Schema Validator
 */

import type {
  ConceptItem,
  DefinitionItem,
  GroundedTimestamp,
  RawGeminiNotesOutput,
  StructuredStudyNotes,
  TopicNote,
  TranscriptSegment,
  UrlValidationResult
} from './types.ts';

export const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com'
]);

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const MAX_URL_LENGTH = 512;

/**
 * Validates a YouTube URL against strict domain allowlists and extracts the 11-char videoId.
 */
export function validateYouTubeUrl(rawInput: unknown): UrlValidationResult {
  if (typeof rawInput !== 'string') {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Please provide a YouTube video URL as a string.'
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Please paste a YouTube video URL before generating notes.'
    };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'The provided URL is too long. Please paste a standard YouTube video link.'
    };
  }

  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'That does not look like a valid URL. Try pasting a full YouTube video link.'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Only HTTP(S) YouTube links are supported.'
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Only YouTube links are supported (youtube.com or youtu.be).'
    };
  }

  let videoId = '';
  const pathSegments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = pathSegments[0] || '';
  } else if (parsed.searchParams.has('v')) {
    videoId = parsed.searchParams.get('v') || '';
  } else if (
    pathSegments.length >= 2 &&
    ['shorts', 'embed', 'live', 'v'].includes(pathSegments[0])
  ) {
    videoId = pathSegments[1];
  }

  if (!VIDEO_ID_REGEX.test(videoId)) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Could not find a valid 11-character YouTube video ID in that link.'
    };
  }

  return {
    valid: true,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`
  };
}

/**
 * Formats seconds into MM:SS or HH:MM:SS.
 */
export function formatTimestamp(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

function cleanString(value: unknown, maxLength = 2000): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanStringArray(value: unknown, maxItems = 12, maxLength = 500): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanString(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

/**
 * Validates Gemini's raw JSON response against the Lazy Notes schema and grounds
 * every timestamp strictly to real transcript segments so timestamps are never fabricated.
 */
export function validateAndGroundNotesPayload(
  raw: unknown,
  segments: TranscriptSegment[],
  videoId: string
): { valid: true; notes: StructuredStudyNotes } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'AI returned a non-object JSON payload.' };
  }

  const data = raw as Partial<RawGeminiNotesOutput>;

  const overview = cleanString(data.overview, 1000);
  const summary = cleanString(data.summary, 2500);
  if (!overview || !summary) {
    return { valid: false, error: 'AI response is missing required overview or summary.' };
  }

  if (!Array.isArray(data.topics) || data.topics.length === 0) {
    return { valid: false, error: 'AI response is missing structured topic notes.' };
  }

  const topics: TopicNote[] = data.topics
    .map((item): TopicNote | null => {
      if (!item || typeof item !== 'object') return null;
      const heading = cleanString((item as TopicNote).heading, 200);
      const topicSummary = cleanString((item as TopicNote).summary, 800);
      const bullets = cleanStringArray((item as TopicNote).bullets, 10, 450);
      if (!heading || bullets.length === 0) return null;

      const examples = cleanStringArray((item as TopicNote).examples, 5, 400);
      const formulas = cleanStringArray((item as TopicNote).formulas, 5, 300);
      const callout = cleanString((item as TopicNote).callout, 400);

      const topic: TopicNote = {
        heading,
        summary: topicSummary || bullets[0],
        bullets
      };
      if (examples.length > 0) topic.examples = examples;
      if (formulas.length > 0) topic.formulas = formulas;
      if (callout) topic.callout = callout;
      return topic;
    })
    .filter((t): t is TopicNote => t !== null)
    .slice(0, 12);

  if (topics.length === 0) {
    return { valid: false, error: 'AI response did not contain any valid topic entries.' };
  }

  const definitions: DefinitionItem[] = Array.isArray(data.definitions)
    ? data.definitions
        .map((item): DefinitionItem | null => {
          if (!item || typeof item !== 'object') return null;
          const term = cleanString((item as DefinitionItem).term, 140);
          const definition = cleanString((item as DefinitionItem).definition, 500);
          return term && definition ? { term, definition } : null;
        })
        .filter((d): d is DefinitionItem => d !== null)
        .slice(0, 10)
    : [];

  const coreConcepts: ConceptItem[] = Array.isArray(data.coreConcepts)
    ? data.coreConcepts
        .map((item): ConceptItem | null => {
          if (!item || typeof item !== 'object') return null;
          const concept = cleanString((item as ConceptItem).concept, 160);
          const explanation = cleanString((item as ConceptItem).explanation, 500);
          return concept && explanation ? { concept, explanation } : null;
        })
        .filter((c): c is ConceptItem => c !== null)
        .slice(0, 10)
    : [];

  const keyTakeaways = cleanStringArray(data.keyTakeaways, 10, 400);
  const quickRevisionPoints = cleanStringArray(data.quickRevisionPoints, 10, 350);

  // Ground timestamps strictly against the real transcript segments
  const segmentByIndex = new Map<number, TranscriptSegment>();
  segments.forEach((seg) => segmentByIndex.set(seg.index, seg));

  const maxSegmentSecond =
    segments.length > 0
      ? Math.ceil(segments[segments.length - 1].startSeconds + segments[segments.length - 1].durationSeconds)
      : 0;

  const seenSeconds = new Set<number>();
  const groundedTimestamps: GroundedTimestamp[] = [];

  if (Array.isArray(data.importantTimestamps)) {
    for (const item of data.importantTimestamps) {
      if (!item || typeof item !== 'object') continue;

      const topic = cleanString(item.topic, 160);
      const description = cleanString(item.description, 320);
      const importanceReason = cleanString(item.importanceReason, 320);
      if (!topic || !description) continue;

      let matchedSegment: TranscriptSegment | undefined;

      // Primary grounding: exact segmentIndex returned by Gemini
      if (typeof item.segmentIndex === 'number' && Number.isInteger(item.segmentIndex)) {
        matchedSegment = segmentByIndex.get(item.segmentIndex);
      }

      // Secondary grounding: snap to nearest real transcript segment within +/- 15s
      if (
        !matchedSegment &&
        typeof item.startSeconds === 'number' &&
        Number.isFinite(item.startSeconds) &&
        item.startSeconds >= 0 &&
        item.startSeconds <= maxSegmentSecond + 5
      ) {
        let bestSeg: TranscriptSegment | undefined;
        let bestDiff = Infinity;
        for (const seg of segments) {
          const diff = Math.abs(seg.startSeconds - item.startSeconds);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestSeg = seg;
          }
        }
        if (bestSeg && bestDiff <= 15) {
          matchedSegment = bestSeg;
        }
      }

      // Reject any timestamp that cannot be grounded to a real transcript segment
      if (!matchedSegment) continue;

      const startSeconds = Math.max(0, Math.floor(matchedSegment.startSeconds));
      // Deduplicate timestamps within 8 seconds of an already-added entry
      const isDuplicate = [...seenSeconds].some((s) => Math.abs(s - startSeconds) < 8);
      if (isDuplicate) continue;

      seenSeconds.add(startSeconds);
      groundedTimestamps.push({
        startSeconds,
        formattedTime: formatTimestamp(startSeconds),
        topic,
        description,
        importanceReason: importanceReason || 'Key visual or conceptual explanation in the video.',
        youtubeUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${startSeconds}s`
      });

      if (groundedTimestamps.length >= 10) break;
    }
  }

  groundedTimestamps.sort((a, b) => a.startSeconds - b.startSeconds);

  return {
    valid: true,
    notes: {
      overview,
      summary,
      topics,
      definitions,
      coreConcepts,
      keyTakeaways: keyTakeaways.length > 0 ? keyTakeaways : topics.slice(0, 4).map((t) => t.summary),
      quickRevisionPoints,
      importantTimestamps: groundedTimestamps
    }
  };
}

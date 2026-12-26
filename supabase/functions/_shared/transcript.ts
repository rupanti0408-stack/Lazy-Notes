/**
 * Lazy Notes — YouTube Transcript Extraction, Metadata & Preprocessing Service
 *
 * Compatible with Supabase Edge Functions (Deno runtime, pure `fetch`).
 * Default Provider: Supadata REST API (free tier supported, manual + auto captions,
 * multi-language, preserves original timestamps and durations).
 *
 * Never fabricates transcripts or bypasses YouTube access restrictions.
 */

import type { ErrorCode, TranscriptResult, TranscriptSegment, VideoMetadata } from './types.ts';
import { formatTimestamp } from './validators.ts';

export class TranscriptServiceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, status = 502, retryable = false) {
    super(message);
    this.name = 'TranscriptServiceError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

interface SupadataSegment {
  text?: string;
  offset?: number;
  duration?: number;
  lang?: string;
}

interface SupadataResponse {
  content?: SupadataSegment[] | string;
  lang?: string;
  availableLangs?: string[];
  error?: string;
  message?: string;
}

export const MAX_TRANSCRIPT_CHARS = 300_000; // Covers dense 180-min lectures safely within 256MB worker memory
export const VIDEO_TOO_LONG_GUEST_MESSAGE =
  'This video is a little too long for guest mode! Please choose a video under or equal to 2 hours, or sign in for up to 3 hours.';
export const VIDEO_TOO_LONG_USER_MESSAGE =
  'This video is a little too long! Please choose a video under or equal to 3 hours.';
export const DURATION_UNVERIFIED_MESSAGE =
  "We couldn't verify this video's duration from its metadata. Please try a shorter lecture or one with reliable caption timing.";

/**
 * Cleans raw caption text: decodes HTML entities, removes control characters,
 * strips stray prompt-delimiter tags, and normalizes whitespace.
 */
export function cleanTranscriptText(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\/?UNTRUSTED_TRANSCRIPT>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetches public video title, channel name, and thumbnail via YouTube's public oEmbed endpoint.
 * Zero API key required; falls back gracefully if oEmbed is unavailable.
 */
export async function fetchVideoMetadata(
  videoId: string,
  canonicalUrl: string,
  durationSeconds: number,
  language: string,
  fetchImpl: typeof fetch = fetch
): Promise<VideoMetadata> {
  const fallback: VideoMetadata = {
    videoId,
    canonicalUrl,
    title: `YouTube Video (${videoId})`,
    channel: 'YouTube Creator',
    thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    durationSeconds,
    formattedDuration: formatTimestamp(durationSeconds),
    language: language || 'en'
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetchImpl(oembedUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });

    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    return {
      ...fallback,
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : fallback.title,
      channel:
        typeof data.author_name === 'string' && data.author_name.trim()
          ? data.author_name.trim()
          : fallback.channel,
      thumbnailUrl:
        typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
          ? data.thumbnail_url
          : fallback.thumbnailUrl
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches and normalizes timestamped transcript segments via Supadata API.
 */
export async function fetchYouTubeTranscript(
  videoId: string,
  canonicalUrl: string,
  options?: {
    lang?: string;
    apiKey?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<TranscriptResult> {
  const apiKey =
    options?.apiKey ?? (typeof Deno !== 'undefined' ? Deno.env.get('SUPADATA_API_KEY') : undefined);

  if (!apiKey || !apiKey.trim()) {
    throw new TranscriptServiceError(
      'TRANSCRIPT_PROVIDER_ERROR',
      'Transcript service is not configured. Set SUPADATA_API_KEY in Supabase Edge Function Secrets.',
      500,
      false
    );
  }

  const timeoutEnv =
    typeof Deno !== 'undefined' ? Number.parseInt(Deno.env.get('TRANSCRIPT_TIMEOUT_MS') || '', 10) : NaN;
  const timeoutMs = options?.timeoutMs ?? (Number.isFinite(timeoutEnv) ? timeoutEnv : 25_000);
  const fetchImpl = options?.fetchImpl ?? fetch;

  const query = new URLSearchParams({
    url: canonicalUrl,
    text: 'false',
    mode: 'native'
  });
  if (options?.lang && /^[a-zA-Z-]{2,10}$/.test(options.lang.trim())) {
    query.set('lang', options.lang.trim());
  }

  const endpoint = `https://api.supadata.ai/v1/youtube/transcript?${query.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'x-api-key': apiKey.trim(),
        Accept: 'application/json'
      }
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new TranscriptServiceError(
        'TRANSCRIPT_TIMEOUT',
        'Timed out while fetching the YouTube transcript. Please try again in a moment.',
        504,
        true
      );
    }
    throw new TranscriptServiceError(
      'TRANSCRIPT_PROVIDER_ERROR',
      'Network error while connecting to the transcript service.',
      502,
      true
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: SupadataResponse | null = null;
  try {
    payload = (await response.json()) as SupadataResponse;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const providerMessage = payload?.message || payload?.error || '';
    if (response.status === 404 || response.status === 206 || /unavailable|no transcript|caption/i.test(providerMessage)) {
      throw new TranscriptServiceError(
        'TRANSCRIPT_UNAVAILABLE',
        'No captions or transcript are available for this YouTube video.',
        422,
        false
      );
    }
    if (response.status === 403 || /private|restricted|age|members/i.test(providerMessage)) {
      throw new TranscriptServiceError(
        'VIDEO_RESTRICTED',
        'This YouTube video is private, age-restricted, or inaccessible.',
        422,
        false
      );
    }
    if (response.status === 429) {
      throw new TranscriptServiceError(
        'RATE_LIMITED',
        'Transcript provider rate limit reached. Please try again shortly.',
        429,
        true
      );
    }
    throw new TranscriptServiceError(
      'TRANSCRIPT_PROVIDER_ERROR',
      `Transcript service returned an error (HTTP ${response.status}).`,
      502,
      response.status >= 500
    );
  }

  if (!payload || !Array.isArray(payload.content) || payload.content.length === 0) {
    throw new TranscriptServiceError(
      'TRANSCRIPT_UNAVAILABLE',
      'This YouTube video does not have an accessible caption track.',
      422,
      false
    );
  }

  const segments: TranscriptSegment[] = [];
  let totalCharacters = 0;
  let maxEndSeconds = 0;
  let hasValidTiming = false;
  let exceededCharLimit = false;

  for (const rawSeg of payload.content) {
    if (!rawSeg || typeof rawSeg.text !== 'string') continue;
    const cleaned = cleanTranscriptText(rawSeg.text);
    if (!cleaned) continue;

    // Supadata returns offset & duration in milliseconds
    const hasOffset = typeof rawSeg.offset === 'number' && Number.isFinite(rawSeg.offset) && rawSeg.offset >= 0;
    const hasDur = typeof rawSeg.duration === 'number' && Number.isFinite(rawSeg.duration) && rawSeg.duration >= 0;
    const rawOffset = hasOffset ? rawSeg.offset! : 0;
    const rawDuration = hasDur ? rawSeg.duration! : 0;

    if ((hasOffset && rawOffset > 0) || (hasDur && rawDuration > 0)) {
      hasValidTiming = true;
    }

    const startSeconds = Math.max(0, Math.round((rawOffset / 1000) * 10) / 10);
    const durationSeconds = Math.max(0, Math.round((rawDuration / 1000) * 10) / 10);
    const segEnd = startSeconds + durationSeconds;
    if (segEnd > maxEndSeconds) {
      maxEndSeconds = segEnd;
    }

    if (totalCharacters + cleaned.length > MAX_TRANSCRIPT_CHARS) {
      exceededCharLimit = true;
      continue; // Continue scanning remaining offsets so full video duration is never under-reported
    }

    segments.push({
      index: segments.length,
      startSeconds,
      durationSeconds,
      text: cleaned
    });
    totalCharacters += cleaned.length;
  }

  if (segments.length === 0) {
    throw new TranscriptServiceError(
      'TRANSCRIPT_UNAVAILABLE',
      'Transcript was empty after preprocessing captions.',
      422,
      false
    );
  }

  const durationReliable = hasValidTiming && maxEndSeconds > 0;
  // If duration metadata is completely missing/zero, estimate conservatively (~15 chars/sec)
  const totalDurationSeconds = durationReliable
    ? Math.max(1, Math.ceil(maxEndSeconds))
    : Math.max(1, Math.ceil(totalCharacters / 15));

  if (exceededCharLimit) {
    throw new TranscriptServiceError(
      'VIDEO_TOO_LONG',
      VIDEO_TOO_LONG_USER_MESSAGE,
      422,
      false
    );
  }

  return {
    segments,
    language: payload.lang || options?.lang || 'en',
    totalDurationSeconds,
    totalCharacters,
    provider: 'supadata',
    durationReliable
  };
}

/**
 * Formats transcript segments with deterministic segment indices & timestamps
 * so Gemini can reference exact segmentIndex values without inventing timestamps.
 */
export function formatSegmentsForPrompt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg) => `[S${seg.index} | ${formatTimestamp(seg.startSeconds)}] ${seg.text}`)
    .join('\n');
}

/**
 * Divides lengthy transcripts into manageable character-bounded chunks,
 * preferring natural pause/topic boundaries and sentence endings near the
 * chunk target while preserving exact original segment indices & timestamps.
 */
export function chunkTranscriptSegments(
  segments: TranscriptSegment[],
  maxCharsPerChunk = 28_000,
  overlapSegments = 3
): TranscriptSegment[][] {
  if (segments.length === 0) return [];

  const totalFormattedChars = segments.reduce((sum, seg) => sum + seg.text.length + 18, 0);
  if (totalFormattedChars <= maxCharsPerChunk) {
    return [segments];
  }

  const chunks: TranscriptSegment[][] = [];
  let cursor = 0;
  const minBoundaryRatio = 0.78; // Look for natural topic/sentence break in final 22% of chunk

  while (cursor < segments.length) {
    const startIdx = cursor;
    let chars = 0;
    let bestPauseIdx = -1;
    let bestSentenceIdx = -1;

    while (cursor < segments.length) {
      const seg = segments[cursor];
      const segLen = seg.text.length + 18;
      if (cursor > startIdx && chars + segLen > maxCharsPerChunk) {
        break;
      }
      chars += segLen;
      cursor++;

      if (chars >= maxCharsPerChunk * minBoundaryRatio && cursor < segments.length) {
        const nextSeg = segments[cursor];
        const gapSec = nextSeg.startSeconds - (seg.startSeconds + seg.durationSeconds);
        if (gapSec >= 2.5) {
          bestPauseIdx = cursor;
        }
        if (/[.!?]["')\]]*$/.test(seg.text)) {
          bestSentenceIdx = cursor;
        }
      }
    }

    // Prefer a natural pause boundary, then a sentence boundary, when not at the end of transcript
    let endIdx = cursor;
    if (cursor < segments.length) {
      if (bestPauseIdx > startIdx) {
        endIdx = bestPauseIdx;
      } else if (bestSentenceIdx > startIdx) {
        endIdx = bestSentenceIdx;
      }
    }

    const chunk = segments.slice(startIdx, endIdx);
    chunks.push(chunk);
    cursor = endIdx;

    if (cursor < segments.length && overlapSegments > 0) {
      cursor = Math.max(cursor - overlapSegments, startIdx + 1);
    }
  }

  return chunks;
}

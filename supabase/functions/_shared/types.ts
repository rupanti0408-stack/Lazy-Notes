/**
 * Lazy Notes — Shared Backend Types (Supabase Edge Functions / Deno)
 */

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'INVALID_URL'
  | 'RATE_LIMITED'
  | 'GUEST_LIMIT_REACHED'
  | 'CONCURRENT_REQUEST'
  | 'VIDEO_TOO_LONG'
  | 'VIDEO_DURATION_UNAVAILABLE'
  | 'SERVICE_UNAVAILABLE'
  | 'TRANSCRIPT_UNAVAILABLE'
  | 'VIDEO_RESTRICTED'
  | 'TRANSCRIPT_PROVIDER_ERROR'
  | 'TRANSCRIPT_TIMEOUT'
  | 'AI_CONFIGURATION_ERROR'
  | 'AI_HIGH_DEMAND'
  | 'AI_RATE_LIMITED'
  | 'AI_QUOTA_EXHAUSTED'
  | 'AI_GENERATION_FAILED'
  | 'AI_INVALID_RESPONSE'
  | 'AI_TIMEOUT'
  | 'ENCRYPTION_ERROR'
  | 'KEY_MANAGEMENT_ERROR'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR';

export interface UrlValidationResult {
  valid: boolean;
  videoId?: string;
  canonicalUrl?: string;
  code?: ErrorCode;
  error?: string;
}

export interface VideoMetadata {
  videoId: string;
  canonicalUrl: string;
  title: string;
  channel: string;
  thumbnailUrl: string;
  durationSeconds: number;
  formattedDuration: string;
  language: string;
}

export interface TranscriptSegment {
  index: number;
  startSeconds: number;
  durationSeconds: number;
  text: string;
}

export interface TranscriptResult {
  segments: TranscriptSegment[];
  language: string;
  totalDurationSeconds: number;
  totalCharacters: number;
  provider: string;
  durationReliable?: boolean;
}

export interface TopicNote {
  heading: string;
  summary: string;
  bullets: string[];
  examples?: string[];
  formulas?: string[];
  callout?: string;
}

export interface DefinitionItem {
  term: string;
  definition: string;
}

export interface ConceptItem {
  concept: string;
  explanation: string;
}

export interface GroundedTimestamp {
  startSeconds: number;
  formattedTime: string;
  topic: string;
  description: string;
  importanceReason: string;
  youtubeUrl: string;
}

export interface StructuredStudyNotes {
  overview: string;
  summary: string;
  topics: TopicNote[];
  definitions: DefinitionItem[];
  coreConcepts: ConceptItem[];
  keyTakeaways: string[];
  quickRevisionPoints: string[];
  importantTimestamps: GroundedTimestamp[];
}

export interface QuotaSnapshot {
  hourlyLimit: number;
  hourlyRemaining: number;
  hourlyResetAt?: string;
  dailyLimit: number;
  dailyRemaining: number;
  dailyResetAt?: string;
}

export interface GenerateNotesResponse {
  success: true;
  meta: VideoMetadata & {
    readingTime: string;
    timeSaved: string;
    chunkCount: number;
    modelUsed?: string;
    fallbackUsed?: boolean;
    generatedAt: string;
  };
  quota?: QuotaSnapshot;
  notes: StructuredStudyNotes;
}

export interface ErrorResponseBody {
  success: false;
  code: ErrorCode;
  error: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  quota?: Partial<QuotaSnapshot>;
}

/**
 * Raw shape returned by Gemini before timestamp grounding & URL construction.
 */
export interface RawGeminiNotesOutput {
  overview: string;
  summary: string;
  topics: TopicNote[];
  definitions: DefinitionItem[];
  coreConcepts: ConceptItem[];
  keyTakeaways: string[];
  quickRevisionPoints: string[];
  importantTimestamps: Array<{
    segmentIndex: number;
    startSeconds?: number;
    topic: string;
    description: string;
    importanceReason: string;
  }>;
}

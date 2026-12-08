/**
 * Structured AI meeting analysis — the contract between the Python worker
 * (which writes it to meeting_analyses) and the web app (which reads it).
 * Mirrored by apps/ai-worker/speaklyt_worker/analysis/schema.py.
 *
 * Rules encoded here:
 * - Anything presented as a fact (decision, action item, objection) carries
 *   `evidence`: a verbatim transcript quote. The worker drops items whose
 *   evidence cannot be found in the transcript.
 * - Follow-up suggestions are AI suggestions, never facts.
 * - Missing information is null / [] — never invented.
 * - `timestamp` is the start (seconds) of the supporting transcript segment.
 */
import { z } from "zod";

const evidence = z.string().min(1);
const timestamp = z.number().nonnegative().nullable();

export const detailedSummarySectionSchema = z.object({
  heading: z.string(),
  content: z.string(),
});

export const keyPointSchema = z.object({
  point: z.string(),
  evidence: evidence.nullable(),
  timestamp,
});

export const decisionSchema = z.object({
  decision: z.string(),
  context: z.string().nullable(),
  evidence,
  timestamp,
});

export const extractedActionItemSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  /** Only when the transcript names the owner explicitly. */
  assignee: z.string().nullable(),
  /** Deadline phrase as spoken, e.g. "next Friday". */
  dueDateText: z.string().nullable(),
  /** ISO date (YYYY-MM-DD) only when an absolute date was stated. */
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  evidence,
  timestamp,
});

export const SENTIMENT_LEVELS = ["positive", "neutral", "negative", "mixed"] as const;

export const sentimentSchema = z.object({
  overall: z.enum(SENTIMENT_LEVELS),
  /** -1 (very negative) .. 1 (very positive). */
  score: z.number().min(-1).max(1).nullable(),
  summary: z.string(),
  shifts: z.array(z.object({ description: z.string(), timestamp })),
});

export const objectionSchema = z.object({
  objection: z.string(),
  /** How it was answered in the meeting, if it was. */
  response: z.string().nullable(),
  resolved: z.boolean().nullable(),
  evidence,
  timestamp,
});

export const PURCHASE_INTENT_LEVELS = ["low", "medium", "high", "unclear"] as const;

export const salesInsightsSchema = z.object({
  purchaseIntent: z
    .object({
      level: z.enum(PURCHASE_INTENT_LEVELS),
      evidence: evidence.nullable(),
    })
    .nullable(),
  objections: z.array(objectionSchema),
  pricingConcerns: z.array(z.object({ concern: z.string(), evidence, timestamp })),
  unansweredQuestions: z.array(z.object({ question: z.string(), evidence, timestamp })),
  followUpOpportunities: z.array(z.object({ opportunity: z.string(), rationale: z.string().nullable() })),
});

export const followUpSuggestionSchema = z.object({
  suggestion: z.string(),
  rationale: z.string().nullable(),
});

/** Full analysis document as produced by the worker. */
export const meetingAnalysisSchema = z.object({
  outputLanguage: z.string(),
  executiveSummary: z.string().nullable(),
  detailedSummary: z.array(detailedSummarySectionSchema),
  keyPoints: z.array(keyPointSchema),
  decisions: z.array(decisionSchema),
  actionItems: z.array(extractedActionItemSchema),
  sentiment: sentimentSchema.nullable(),
  objections: z.array(objectionSchema),
  /** null when the conversation is not sales-related. */
  salesInsights: salesInsightsSchema.nullable(),
  followUpSuggestions: z.array(followUpSuggestionSchema),
});

export type DetailedSummarySection = z.infer<typeof detailedSummarySectionSchema>;
export type KeyPoint = z.infer<typeof keyPointSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type ExtractedActionItem = z.infer<typeof extractedActionItemSchema>;
export type Sentiment = z.infer<typeof sentimentSchema>;
export type Objection = z.infer<typeof objectionSchema>;
export type SalesInsights = z.infer<typeof salesInsightsSchema>;
export type FollowUpSuggestion = z.infer<typeof followUpSuggestionSchema>;
export type MeetingAnalysisData = z.infer<typeof meetingAnalysisSchema>;

/** One transcript segment as stored in transcripts.segments. */
export const transcriptSegmentSchema = z.object({
  id: z.number().int(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  text: z.string(),
  /** null unless a diarization model is configured. */
  speaker: z.string().nullable(),
  avgLogprob: z.number().optional(),
  noSpeechProb: z.number().optional(),
});
export const transcriptSegmentsSchema = z.array(transcriptSegmentSchema);
export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;

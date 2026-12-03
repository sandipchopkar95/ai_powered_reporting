/**
 * Provider abstraction. The analysis engine only talks to this interface, so providers can be
 * swapped or added without touching collectors, reports or integrations.
 */

export interface AIImageInput {
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  /** Base64 data, no data: prefix. */
  base64: string;
  /** Label shown to the model, e.g. "attachment:screenshot". */
  label: string;
}

export interface AIAnalysisRequest {
  system: string;
  prompt: string;
  images: AIImageInput[];
  /** JSON Schema the response must satisfy. */
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface AIAnalysisResponse {
  /** Parsed JSON object returned by the model (validated later by the analyzer). */
  json: unknown;
  usage?: { inputTokens?: number; outputTokens?: number };
  model?: string;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  analyze(request: AIAnalysisRequest): Promise<AIAnalysisResponse>;
}

export interface ProviderConfig {
  model: string;
  apiKey?: string;
  baseURL?: string;
  maxRetries: number;
  timeoutMs: number;
  effort?: 'low' | 'medium' | 'high';
}

export type ProviderFactory = (config: ProviderConfig) => AIProvider | Promise<AIProvider>;

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

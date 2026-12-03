import Anthropic from '@anthropic-ai/sdk';
import type { AIAnalysisRequest, AIAnalysisResponse, AIProvider, ProviderConfig } from './AIProvider';
import { ProviderError } from './AIProvider';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/;

/**
 * Anthropic Claude provider (official @anthropic-ai/sdk).
 * - API key comes only from the configured env var (read by the reporter, never from config files).
 * - Structured JSON output via output_config.format (json_schema).
 * - SDK handles retries (429/5xx/connection) with backoff; we map errors to ProviderError.
 * - For models that support it, a server-side refusal fallback is enabled so a safety decline
 *   still yields an answer from a fallback model instead of failing the analysis.
 */
export class AnthropicProvider implements AIProvider {
  readonly name = 'anthropic';
  readonly model: string;
  private readonly client: Anthropic;
  private readonly effort?: 'low' | 'medium' | 'high';

  constructor(config: ProviderConfig) {
    if (!config.apiKey) throw new ProviderError('Anthropic API key is missing', false);
    this.model = config.model;
    this.effort = config.effort;
    this.client = new Anthropic({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      maxRetries: config.maxRetries,
      timeout: config.timeoutMs,
    });
  }

  async analyze(req: AIAnalysisRequest): Promise<AIAnalysisResponse> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const img of req.images) {
      content.push({ type: 'text', text: `Image (${img.label}):` });
      content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.base64 } });
    }
    content.push({ type: 'text', text: req.prompt });

    const useFallback = FALLBACK_MODELS.test(this.model);
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create(
        {
          model: this.model,
          max_tokens: req.maxOutputTokens,
          system: req.system,
          messages: [{ role: 'user', content }],
          output_config: {
            format: { type: 'json_schema', schema: req.jsonSchema },
            ...(this.effort ? { effort: this.effort } : {}),
          },
          ...(useFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        },
        { timeout: req.timeoutMs, signal: req.signal },
      );
    } catch (error) {
      throw mapAnthropicError(error);
    }

    if (response.stop_reason === 'refusal') {
      throw new ProviderError(`Model declined the request (refusal${response.stop_details?.category ? `: ${response.stop_details.category}` : ''})`, false);
    }
    if (response.stop_reason === 'max_tokens') {
      throw new ProviderError('Model output hit max_tokens before completing the analysis; increase maxOutputTokens', false);
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map(b => b.text)
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ProviderError('Model returned non-JSON output', false);
    }
    return {
      json,
      model: response.model,
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }
}

function mapAnthropicError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  if (error instanceof Anthropic.AuthenticationError) return new ProviderError('Anthropic authentication failed (check the API key env var)', false, 401);
  if (error instanceof Anthropic.PermissionDeniedError) return new ProviderError('Anthropic permission denied for this model/key', false, 403);
  if (error instanceof Anthropic.NotFoundError) return new ProviderError('Anthropic model not found (check the "model" option)', false, 404);
  if (error instanceof Anthropic.BadRequestError) return new ProviderError(`Anthropic rejected the request: ${error.message}`, false, 400);
  if (error instanceof Anthropic.RateLimitError) {
    const ra = Number(error.headers?.get?.('retry-after'));
    return new ProviderError('Anthropic rate limit reached', true, 429, Number.isFinite(ra) ? ra * 1000 : undefined);
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError('Anthropic request timed out', true);
  if (error instanceof Anthropic.APIConnectionError) return new ProviderError('Could not connect to Anthropic API', true);
  if (error instanceof Anthropic.APIError) return new ProviderError(`Anthropic API error ${error.status ?? ''}`.trim(), (error.status ?? 500) >= 500, error.status);
  if (error instanceof Error && error.name === 'AbortError') return new ProviderError('Request aborted', false);
  return new ProviderError(`Unexpected Anthropic error: ${error instanceof Error ? error.message : String(error)}`, false);
}

import OpenAI from 'openai';
import type { AIAnalysisRequest, AIAnalysisResponse, AIProvider, ProviderConfig } from './AIProvider';
import { ProviderError } from './AIProvider';

/**
 * OpenAI provider (official `openai` SDK, Responses API) with strict JSON-schema output.
 * Set the model explicitly with the `model` option — the default is only a placeholder.
 */
export class OpenAIProvider implements AIProvider {
  readonly name = 'openai';
  readonly model: string;
  private readonly client: OpenAI;
  private readonly effort?: 'low' | 'medium' | 'high';

  constructor(config: ProviderConfig) {
    if (!config.apiKey) throw new ProviderError('OpenAI API key is missing', false);
    this.model = config.model;
    this.effort = config.effort;
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      maxRetries: config.maxRetries,
      timeout: config.timeoutMs,
    });
  }

  async analyze(req: AIAnalysisRequest): Promise<AIAnalysisResponse> {
    const content: OpenAI.Responses.ResponseInputContent[] = [];
    for (const img of req.images) {
      content.push({ type: 'input_text', text: `Image (${img.label}):` });
      content.push({ type: 'input_image', detail: 'auto', image_url: `data:${img.mediaType};base64,${img.base64}` });
    }
    content.push({ type: 'input_text', text: req.prompt });

    let response: OpenAI.Responses.Response;
    try {
      response = await this.client.responses.create(
        {
          model: this.model,
          instructions: req.system,
          input: [{ role: 'user', content }],
          max_output_tokens: req.maxOutputTokens,
          text: { format: { type: 'json_schema', name: req.schemaName, schema: req.jsonSchema, strict: true } },
          ...(this.effort ? { reasoning: { effort: this.effort } } : {}),
        },
        { timeout: req.timeoutMs, signal: req.signal },
      );
    } catch (error) {
      throw mapOpenAIError(error);
    }
    if (response.status === 'incomplete') {
      throw new ProviderError(`OpenAI response incomplete (${response.incomplete_details?.reason ?? 'unknown'})`, false);
    }
    const text = response.output_text;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ProviderError('Model returned non-JSON output', false);
    }
    return {
      json,
      model: response.model,
      usage: { inputTokens: response.usage?.input_tokens, outputTokens: response.usage?.output_tokens },
    };
  }
}

function mapOpenAIError(error: unknown): ProviderError {
  if (error instanceof OpenAI.AuthenticationError) return new ProviderError('OpenAI authentication failed (check the API key env var)', false, 401);
  if (error instanceof OpenAI.PermissionDeniedError) return new ProviderError('OpenAI permission denied for this model/key', false, 403);
  if (error instanceof OpenAI.NotFoundError) return new ProviderError('OpenAI model not found (check the "model" option)', false, 404);
  if (error instanceof OpenAI.BadRequestError) return new ProviderError(`OpenAI rejected the request: ${error.message}`, false, 400);
  if (error instanceof OpenAI.RateLimitError) {
    const ra = Number(error.headers?.get?.('retry-after'));
    return new ProviderError('OpenAI rate limit reached', true, 429, Number.isFinite(ra) ? ra * 1000 : undefined);
  }
  if (error instanceof OpenAI.APIConnectionTimeoutError) return new ProviderError('OpenAI request timed out', true);
  if (error instanceof OpenAI.APIConnectionError) return new ProviderError('Could not connect to OpenAI API', true);
  if (error instanceof OpenAI.APIError) return new ProviderError(`OpenAI API error ${error.status ?? ''}`.trim(), (error.status ?? 500) >= 500, error.status);
  return new ProviderError(`Unexpected OpenAI error: ${error instanceof Error ? error.message : String(error)}`, false);
}

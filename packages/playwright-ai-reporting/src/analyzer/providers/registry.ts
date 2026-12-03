import type { AIProvider, ProviderConfig, ProviderFactory } from './AIProvider';
import { MockProvider } from './MockProvider';

const factories = new Map<string, ProviderFactory>();

/** Register an additional AI provider, e.g. registerProvider('azure-openai', cfg => new MyProvider(cfg)). */
export function registerProvider(name: string, factory: ProviderFactory): void {
  factories.set(name.toLowerCase(), factory);
}

export function hasProvider(name: string): boolean {
  return factories.has(name.toLowerCase());
}

export async function createProvider(name: string, config: ProviderConfig): Promise<AIProvider> {
  const factory = factories.get(name.toLowerCase());
  if (!factory) {
    throw new Error(`Unknown AI provider "${name}". Built-in: ${[...factories.keys()].join(', ')}. Use registerProvider() to add one.`);
  }
  return factory(config);
}

// Built-ins. SDK-backed providers are imported lazily so that loading the package
// (e.g. for addFailureContext inside workers) never loads the SDKs.
registerProvider('mock', cfg => new MockProvider({ model: cfg.model }));
registerProvider('anthropic', async cfg => {
  const { AnthropicProvider } = await import('./AnthropicProvider');
  return new AnthropicProvider(cfg);
});
registerProvider('openai', async cfg => {
  const { OpenAIProvider } = await import('./OpenAIProvider');
  return new OpenAIProvider(cfg);
});

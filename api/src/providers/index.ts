import { AnthropicProvider } from './anthropic.js';
import { GeminiProvider } from './gemini.js';
import { MockProvider } from './mock.js';
import { OpenAIProvider } from './openai.js';
import type { ProviderId, VisionProvider } from './types.js';

const registry = new Map<ProviderId, VisionProvider>([
  ['anthropic', new AnthropicProvider()],
  ['openai', new OpenAIProvider()],
  ['gemini', new GeminiProvider()],
  ['mock', new MockProvider()],
]);

export const PROVIDERS = [...registry.values()];

export function getProvider(id: string): VisionProvider {
  const p = registry.get(id as ProviderId);
  if (!p) throw new Error(`Unknown provider: ${id}`);
  return p;
}

export const DEFAULT_PROVIDER: ProviderId =
  (['anthropic', 'openai', 'gemini'] as const).find((id) => registry.get(id)!.isConfigured())
  ?? 'mock';

export type { ProviderId, VisionProvider } from './types.js';

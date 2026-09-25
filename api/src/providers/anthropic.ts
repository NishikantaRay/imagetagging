import Anthropic from '@anthropic-ai/sdk';
import { normalize, type ImageExtraction } from '../extractor.js';
import { buildSchema, claudeSchema } from '../schema.js';
import { USER_PROMPT, parseJson, systemPrompt } from './prompt.js';
import type { ExtractRequest, ProviderInfo, VisionProvider } from './types.js';

export class AnthropicProvider implements VisionProvider {
  readonly info: ProviderInfo = {
    id: 'anthropic',
    label: 'Anthropic Claude',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPrefix: 'sk-ant-',
    models: [
      { id: 'claude-opus-5', label: 'Claude Opus 5' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
    ],
    defaultModel: 'claude-opus-5',
  };

  isConfigured(): boolean {
    return Boolean(process.env.ANTHROPIC_API_KEY);
  }

  async extract({ buffer, mediaType, model, apiKey, fields, prompt }: ExtractRequest): Promise<ImageExtraction> {
    const client = new Anthropic(apiKey ? { apiKey } : {});
    const response = await client.messages.create({
      model: model ?? this.info.defaultModel,
      // Room for adaptive thinking as well as the JSON, so output isn't cut off.
      max_tokens: 16000,
      system: [
        // Stable across a user's requests — cache it rather than re-billing.
        { type: 'text', text: systemPrompt(fields, prompt), cache_control: { type: 'ephemeral' } },
      ],
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType as 'image/png', data: buffer.toString('base64') } },
          { type: 'text', text: USER_PROMPT },
        ],
      }],
      output_config: { format: { type: 'json_schema', schema: claudeSchema(buildSchema(fields)) } },
    });

    if (response.stop_reason === 'refusal') throw new Error('Claude declined to process this image');
    if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of output tokens before finishing');
    const block = response.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') throw new Error('Claude returned no text block');

    return {
      ...normalize(fields, parseJson(block.text)),
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }
}

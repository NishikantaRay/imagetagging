import OpenAI from 'openai';
import { normalize, type ImageExtraction } from '../extractor.js';
import { buildSchema } from '../schema.js';
import { USER_PROMPT, parseJson, systemPrompt } from './prompt.js';
import type { ExtractRequest, ProviderInfo, VisionProvider } from './types.js';

export class OpenAIProvider implements VisionProvider {
  readonly info: ProviderInfo = {
    id: 'openai',
    label: 'OpenAI GPT',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: 'sk-',
    models: [
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
    ],
    defaultModel: 'gpt-4o',
  };

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async extract({ buffer, mediaType, model, apiKey, fields, prompt }: ExtractRequest): Promise<ImageExtraction> {
    const client = new OpenAI(apiKey ? { apiKey } : {});
    const response = await client.chat.completions.create({
      model: model ?? this.info.defaultModel,
      max_completion_tokens: 8000,
      messages: [
        { role: 'system', content: systemPrompt(fields, prompt) },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mediaType};base64,${buffer.toString('base64')}` } },
            { type: 'text', text: USER_PROMPT },
          ],
        },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'catalog_extraction', strict: false, schema: buildSchema(fields) as Record<string, unknown> },
      },
    });

    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error('OpenAI returned no content');

    return {
      ...normalize(fields, parseJson(text)),
      usage: {
        inputTokens: response.usage?.prompt_tokens ?? 0,
        outputTokens: response.usage?.completion_tokens ?? 0,
      },
    };
  }
}

import { GoogleGenAI } from '@google/genai';
import { normalize, type ImageExtraction } from '../extractor.js';
import { buildSchema } from '../schema.js';
import { USER_PROMPT, parseJson, systemPrompt } from './prompt.js';
import type { ExtractRequest, ProviderInfo, VisionProvider } from './types.js';

export class GeminiProvider implements VisionProvider {
  readonly info: ProviderInfo = {
    id: 'gemini',
    label: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPrefix: 'AIza',
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    ],
    defaultModel: 'gemini-2.5-flash',
  };

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  }

  async extract({ buffer, mediaType, model, apiKey, fields, prompt }: ExtractRequest): Promise<ImageExtraction> {
    // `||`, not `??`: an empty GEMINI_API_KEY= line must fall through to GOOGLE_API_KEY.
    const key = apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const client = new GoogleGenAI({ apiKey: key });

    const response = await client.models.generateContent({
      model: model ?? this.info.defaultModel,
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: mediaType, data: buffer.toString('base64') } },
          { text: USER_PROMPT },
        ],
      }],
      config: {
        systemInstruction: systemPrompt(fields, prompt),
        responseMimeType: 'application/json',
        responseJsonSchema: buildSchema(fields),
        maxOutputTokens: 8000,
      },
    });

    const text = response.text;
    if (!text) throw new Error('Gemini returned no content');

    return {
      ...normalize(fields, parseJson(text)),
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      },
    };
  }
}

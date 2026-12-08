import { GoogleGenAI, Modality } from '@google/genai';
import type { EphemeralTokenResult, GeminiTokenService } from '../types';

export class DefaultGeminiTokenService implements GeminiTokenService {
  async createEphemeralToken(params: {
    apiKey: string;
    model: string;
  }): Promise<EphemeralTokenResult> {
    const now = Date.now();
    const newSessionExpireTime = new Date(now + 90 * 1000).toISOString();
    const expireTime = new Date(now + 5 * 60 * 1000).toISOString();

    const ai = new GoogleGenAI({
      apiKey: params.apiKey,
      httpOptions: { apiVersion: 'v1alpha' },
    });

    const authToken = await ai.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime,
        expireTime,
        liveConnectConstraints: {
          model: params.model,
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {},
          },
        },
        lockAdditionalFields: [],
      },
    });

    if (!authToken.name) {
      throw new Error('Gemini authTokens.create returned an empty token');
    }

    return {
      token: authToken.name,
      model: params.model,
      expiresAt: expireTime,
    };
  }
}

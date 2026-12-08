import { afterEach, describe, expect, it, vi } from 'vitest';
import { DefaultGeminiTokenService } from '../../worker/services/gemini-token-service';

describe('DefaultGeminiTokenService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates an ephemeral token without unsupported languageCodes parameter and keeps API key server-side', async () => {
    let capturedUrl = '';
    let capturedHeaders: Headers | undefined;
    let capturedBody: Record<string, unknown> | undefined;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedHeaders = new Headers(init?.headers);
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          name: 'auth_tokens/ephemeral-test-token',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const service = new DefaultGeminiTokenService();
    const result = await service.createEphemeralToken({
      apiKey: 'secret-server-api-key',
      model: 'gemini-3.5-transcribe-live',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedUrl).toContain('/v1alpha/auth_tokens');
    expect(capturedHeaders?.get('x-goog-api-key')).toBe('secret-server-api-key');

    const serialized = JSON.stringify(capturedBody);
    expect(serialized).not.toContain('languageCodes');

    const setup = capturedBody?.bidiGenerateContentSetup as Record<string, unknown>;
    expect(setup).toBeDefined();
    expect(setup.inputAudioTranscription).toEqual({});
    expect(setup.generationConfig).toEqual({ responseModalities: ['TEXT'] });

    expect(result.token).toBe('auth_tokens/ephemeral-test-token');
    expect(result.token).not.toContain('secret-server-api-key');
    expect(result.model).toBe('gemini-3.5-transcribe-live');
  });
});

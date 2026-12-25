import { afterEach, describe, expect, mock, test } from 'bun:test';
import { createAIClient } from './digest';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
function completion(content: string): Response { return Response.json({ choices: [{ message: { content } }] }); }

describe('AI provider chain', () => {
  test('switches from dl after 429 and keeps using official DeepSeek', async () => {
    const calls: string[] = [];
    globalThis.fetch = mock(async (input: RequestInfo | URL) => { const url = String(input); calls.push(url); return url.startsWith('https://dl.test') ? new Response('rate limited', { status: 429 }) : completion('ok'); }) as typeof fetch;
    const client = createAIClient({ dlApiKey: 'dl-secret', dlApiBase: 'https://dl.test/v1', openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1', providerOrder: 'dl,openai' });
    expect(await client.call('first')).toBe('ok'); expect(await client.call('second')).toBe('ok');
    expect(calls).toEqual(['https://dl.test/v1/chat/completions', 'https://api.deepseek.com/v1/chat/completions', 'https://api.deepseek.com/v1/chat/completions']);
  });
  test('falls back after network errors', async () => {
    let calls = 0;
    globalThis.fetch = mock(async () => { calls++; if (calls === 1) throw new TypeError('network down'); return completion('fallback'); }) as typeof fetch;
    const client = createAIClient({ dlApiKey: 'dl-secret', openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1', providerOrder: 'dl,openai' });
    expect(await client.call('prompt')).toBe('fallback'); expect(calls).toBe(2);
  });
  test('falls back after timeout errors', async () => {
    let calls = 0;
    globalThis.fetch = mock(async () => { calls++; if (calls === 1) throw new DOMException('timed out', 'TimeoutError'); return completion('fallback'); }) as typeof fetch;
    const client = createAIClient({ dlApiKey: 'dl-secret', openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1', providerOrder: 'dl,openai' });
    expect(await client.call('prompt')).toBe('fallback'); expect(calls).toBe(2);
  });
  test('respects an explicit openai-only order', async () => {
    const calls: string[] = [];
    globalThis.fetch = mock(async (input: RequestInfo | URL) => { calls.push(String(input)); return completion('official'); }) as typeof fetch;
    const client = createAIClient({ dlApiKey: 'dl-secret', dlApiBase: 'https://dl.test/v1', openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1', providerOrder: 'openai' });
    expect(await client.call('prompt')).toBe('official'); expect(calls).toEqual(['https://api.deepseek.com/v1/chat/completions']);
  });
  test('continues with official DeepSeek when dl has no key', async () => {
    const calls: string[] = [];
    globalThis.fetch = mock(async (input: RequestInfo | URL) => { calls.push(String(input)); return completion('official'); }) as typeof fetch;
    const client = createAIClient({ openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1' });
    expect(await client.call('prompt')).toBe('official'); expect(calls).toEqual(['https://api.deepseek.com/v1/chat/completions']);
  });
  test('reports all provider failures', async () => {
    globalThis.fetch = mock(async (input: RequestInfo | URL) => new Response('unavailable', { status: String(input).startsWith('https://dl.test') ? 429 : 503 })) as typeof fetch;
    const client = createAIClient({ dlApiKey: 'dl-secret', dlApiBase: 'https://dl.test/v1', openaiApiKey: 'official-secret', openaiApiBase: 'https://api.deepseek.com/v1', providerOrder: 'dl,openai' });
    await expect(client.call('prompt')).rejects.toThrow(/dl:.*429.*openai:.*503/);
  });
});

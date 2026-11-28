import { afterEach, describe, expect, it, vi } from 'vitest';
import { postMpesaStkPush } from './spinxClient.ts';

describe('spinxClient apiRequest defensive validation', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws cleanly on HTTP 200 non-JSON responses instead of returning malformed data', async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response('<html>Unexpected Proxy Page</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as typeof fetch;

    await expect(postMpesaStkPush(100, '0708374149')).rejects.toThrow(
      'Unexpected non-JSON response from server.'
    );
  });

  it('throws cleanly on HTTP 200 JSON responses with ok: false or error fields', async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, error: 'Daraja OAuth failed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await expect(postMpesaStkPush(100, '0708374149')).rejects.toThrow('Daraja OAuth failed');
  });
});

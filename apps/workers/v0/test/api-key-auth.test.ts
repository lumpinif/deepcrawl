import { describe, expect, it, vi } from 'vitest';
import {
  callWorker,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  readLogs,
} from './helpers';

const getPath = `/read?url=${encodeURIComponent(PAGE_URL)}`;
const GET_SESSION_PATH = '/api/auth/get-session';

const session = (expiresAt = new Date(Date.now() + 60_000).toISOString()) => ({
  user: { id: 'user_1', email: 'user@example.com' },
  session: { id: 'session_1', userId: 'user_1', expiresAt },
});

/** Stand-in for the auth worker service binding. */
function authWorker(options: {
  rpc: (apiKey: string) => Promise<unknown>;
  http?: (request: Request) => Response;
}) {
  return {
    getSessionWithAPIKey: vi.fn(options.rpc),
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      (options.http ?? (() => Response.json(null)))(new Request(input, init)),
    ),
  };
}

/** Only the page itself is public. Anything else answers like the auth API. */
function mockPageFetch() {
  const pageRequests: string[] = [];
  mockFetch((request) => {
    if (request.url === PAGE_URL) {
      pageRequests.push(request.url);
      return htmlResponse();
    }
    return Response.json(null);
  });
  return pageRequests;
}

describe('API key auth', () => {
  it.each([
    ['x-api-key', { 'x-api-key': 'valid-key' }],
    ['a Bearer token', { authorization: 'bearer valid-key' }],
  ])('accepts a valid key from %s over RPC', async (_name, headers) => {
    mockPageFetch();
    const AUTH_WORKER = authWorker({ rpc: async () => session() });

    const response = await callWorker(getPath, { headers }, { AUTH_WORKER });

    expect(response.status).toBe(200);
    expect(AUTH_WORKER.getSessionWithAPIKey).toHaveBeenCalledWith('valid-key');
    expect(AUTH_WORKER.fetch).not.toHaveBeenCalled();
    expect(await readLogs()).toMatchObject([{ userId: 'user_1' }]);
  });

  // undefined and null are both valid answers for an unknown key.
  it.each([
    ['undefined', async () => undefined],
    ['null', async () => null],
    ['an error', () => Promise.reject(new Error('Invalid API key'))],
  ])('rejects a key when RPC gives %s', async (_name, rpc) => {
    const pageRequests = mockPageFetch();
    const AUTH_WORKER = authWorker({ rpc });

    const response = await callWorker(
      getPath,
      { headers: { 'x-api-key': 'bad-key' } },
      { AUTH_WORKER },
    );

    expect(response.status).toBe(401);
    expect(pageRequests).toEqual([]);
    expect(await readLogs()).toEqual([]);
  });

  it('falls back to HTTP on the service binding when RPC fails', async () => {
    mockPageFetch();
    const AUTH_WORKER = authWorker({
      rpc: () => Promise.reject(new Error('RPC unavailable')),
      http: (request) =>
        new URL(request.url).pathname === GET_SESSION_PATH &&
        request.headers.get('x-api-key') === 'valid-key'
          ? Response.json(session())
          : new Response(null, { status: 401 }),
    });

    const response = await callWorker(
      getPath,
      { headers: { 'x-api-key': 'valid-key' } },
      { AUTH_WORKER },
    );

    expect(response.status).toBe(200);
    expect(AUTH_WORKER.fetch).toHaveBeenCalledTimes(1);
  });

  it('uses BETTER_AUTH_URL when there is no service binding', async () => {
    const authRequests: Request[] = [];
    mockFetch((request) => {
      if (request.url === PAGE_URL) {
        return htmlResponse();
      }
      authRequests.push(request);
      return Response.json(session());
    });

    const response = await callWorker(
      getPath,
      { headers: { 'x-api-key': 'valid-key' } },
      {},
    );

    expect(response.status).toBe(200);
    expect(authRequests).toHaveLength(1);
    expect(authRequests[0].url).toBe(`https://auth.test${GET_SESSION_PATH}`);
    expect(authRequests[0].headers.get('authorization')).toBe(
      'Bearer valid-key',
    );
  });

  it('rejects an expired session', async () => {
    const pageRequests = mockPageFetch();
    const AUTH_WORKER = authWorker({
      rpc: async () => session('2020-01-01T00:00:00.000Z'),
    });

    const response = await callWorker(
      getPath,
      { headers: { 'x-api-key': 'expired' } },
      { AUTH_WORKER },
    );

    expect(response.status).toBe(401);
    expect(pageRequests).toEqual([]);
  });

  it('rejects a request without credentials', async () => {
    const pageRequests = mockPageFetch();
    const AUTH_WORKER = authWorker({ rpc: async () => session() });

    const response = await callWorker(getPath, {}, { AUTH_WORKER });

    expect(response.status).toBe(401);
    expect(AUTH_WORKER.getSessionWithAPIKey).not.toHaveBeenCalled();
    expect(pageRequests).toEqual([]);
  });
});
